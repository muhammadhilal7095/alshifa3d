import fs from 'node:fs';
import path from 'node:path';
import type mysql from 'mysql2';
import { config, isMysql } from '../common/config';
import { pgPool } from './db';
import { connect, mysqlPool, send } from './mysql';

const files = (dir: string) => fs.readdirSync(dir).filter((f) => /^\d.*\.sql$/.test(f)).sort();

/** Brings the tables up to date. Safe to run on every start. */
export const migrate = (log = console.log) => (isMysql ? migrateMysql(log) : migratePg(log));

async function migratePg(log: (s: string) => void) {
  const pool = pgPool();
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const f of files(config.migrationsDir)) {
      if (done.has(f)) continue;
      await c.query('BEGIN');
      try {
        await c.query(fs.readFileSync(path.join(config.migrationsDir, f), 'utf8'));
        await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
      log(`Applied ${f}`);
    }
    await c.query('SELECT pg_advisory_unlock(727001)');
  } finally {
    c.release();
    await pool.end();
  }
}

const mysqlDir = path.join(config.migrationsDir, 'mysql');
/** One statement ends with ; at the end of a line. Lines that are only a comment are left out. */
export const statements = (sql: string) => sql.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n').split(/;[ \t]*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);

/** Runs fn alone on one connection. */
async function onMysql<T>(fn: (c: mysql.PoolConnection) => Promise<T>): Promise<T> {
  const pool = mysqlPool(config.databaseUrl);
  try {
    const c = await connect(pool), name = `alshifa-setup-${(await send(c, 'SELECT DATABASE() d'))[0].d}`.slice(0, 64);
    try { await send(c, 'SELECT GET_LOCK(?, 60)', [name]); return await fn(c); } finally { c.destroy(); }
  } finally { await new Promise<void>((done) => pool.end(() => done())); }
}

function migrateMysql(log: (s: string) => void) {
  return onMysql(async (c) => {
    const { v } = (await send(c, 'SELECT VERSION() v'))[0], [a, b, p] = v.split(/[.-]/).map(Number);
    if (/mariadb/i.test(v) ? a < 10 || (a === 10 && b < 6) : a < 8 || (a === 8 && !b && p < 23)) throw new Error(`DATABASE_URL must be MySQL 8.0.23, MariaDB 10.6 or newer. This server is ${v}`);
    const there = new Set((await send(c, 'SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()')).map((r: any) => r.t));
    const all = files(mysqlDir).map((f) => [f, statements(fs.readFileSync(path.join(mysqlDir, f), 'utf8'))] as const);
    const other = all.flatMap(([, xs]) => xs).map((s) => /^CREATE TABLE IF NOT EXISTS (\w+)/.exec(s)?.[1]).find((t) => t && there.has(t));
    if (other && !there.has('schema_migrations')) throw new Error(`DATABASE_URL must be an empty database. This one already has a table named ${other} from another program`);
    await send(c, 'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    const done = new Set((await send(c, 'SELECT name FROM schema_migrations')).map((r: any) => r.name));
    for (const [f, xs] of all) {
      if (done.has(f)) continue;
      for (const s of xs) await send(c, s).catch((e) => { if (e.errno === 1061) return; /* this index is there already */ throw new Error(`Migration ${f} failed: ${e.message}`); });
      await send(c, 'INSERT INTO schema_migrations(name) VALUES (?)', [f]);
      log(`Applied ${f}`);
    }
  });
}

/**
 * Adds the money guards that are missing: when the program starts, once there are users, and every night. Not together with the tables,
 * because a file with earlier records is loaded after those, and the guards would refuse its old invoices. A host may not allow them; the program's own checks still apply then.
 */
async function guard(c: mysql.PoolConnection, log: (s: string) => void) {
  const there = new Set((await send(c, 'SELECT TRIGGER_NAME n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()')).map((r: any) => r.n));
  for (const s of fs.readFileSync(path.join(mysqlDir, 'guards.sql'), 'utf8').split(/\n\s*\n/).map((x) => x.trim()).filter((x) => x.startsWith('CREATE TRIGGER'))) {
    if (there.has(/^CREATE TRIGGER (\w+)/.exec(s)![1])) continue;
    try { await send(c, s); } catch (e: any) {
      if (![1044, 1142, 1227, 1419].includes(e.errno)) throw new Error(`Guard failed: ${e.message}`);
      return log(`This host does not allow database guards (${e.errno}). The program's own checks still apply.`);
    }
  }
}
export const ensureGuards = async () => { if (isMysql) await onMysql((c) => guard(c, console.warn)); };

if (require.main === module) {
  migrate().then(() => console.log('Database is up to date.')).catch((e) => { console.error(e.message); process.exit(1); });
}
