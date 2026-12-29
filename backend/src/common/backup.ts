import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createGunzip, createGzip } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2';
import { pgPool } from '../database/db';
import { parseLink } from '../database/mysql';
import { config, isMysql } from './config';

export const backupDir = path.join(config.storageDir, 'backups');
const SKIP = ['sessions', 'password_reset_tokens', 'idempotency_keys']; // only useful for minutes
const END = '-- COMPLETE';
const sqlDir = path.join(config.migrationsDir, 'mysql');
const text = (v: string) => `'${v.replace(/[\\']/g, (c) => c + c).replace(/\0/g, '\\0').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}'`;

type Line = Record<string, string | null>;
interface Source { columns(table: string): Promise<string[]>; rows(table: string): AsyncIterable<Line>; close(): Promise<unknown> }

/** Everything is read as text and as it was at one moment, also while people keep working. */
async function fromMysql(): Promise<Source> {
  const c = mysql.createConnection({ ...parseLink(config.databaseUrl), charset: 'utf8mb4_unicode_ci', connectTimeout: 15_000, typeCast: (field) => field.string('utf8') });
  c.on('error', () => {}); // the query that was running reports it
  const send = (sql: string, values: unknown[] = []) => new Promise<any[]>((ok, no) => { c.query(sql, values as any, (e: any, rows: any) => (e ? no(e) : ok(rows))); });
  try {
    await send("SET SESSION time_zone='+05:00'");
    await send('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await send('START TRANSACTION WITH CONSISTENT SNAPSHOT');
  } catch (e) { c.destroy(); throw e; }
  return {
    columns: async (t) => (await send("SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND coalesce(GENERATION_EXPRESSION,'')='' ORDER BY ORDINAL_POSITION", [t])).map((r) => r.c),
    rows: (t) => c.query(`SELECT * FROM \`${t}\``).stream() as AsyncIterable<Line>,
    close: async () => c.destroy(),
  };
}
async function fromPg(): Promise<Source> {
  const pool = pgPool(), c = await pool.connect(), types = new Map<string, string>();
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  return {
    columns: async (t) => (await c.query("SELECT column_name c, data_type d FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [t])).rows.map((r) => { types.set(`${t}.${r.c}`, r.d); return r.c; }),
    async *rows(t) {
      const read = [...types].filter(([k]) => k.startsWith(`${t}.`)).map(([k, d]) => { const c = `"${k.slice(t.length + 1)}"`; return `${d === 'ARRAY' ? `to_jsonb(${c})::text` : d === 'boolean' ? `${c}::int::text` : d.startsWith('timestamp') ? `to_char(${c},'YYYY-MM-DD HH24:MI:SS.US')` : `${c}::text`} ${c}`; });
      yield* (await c.query(`SELECT ${read.join(',')} FROM ${t}`)).rows;
    },
    close: async () => { c.release(true); await pool.end(); },
  };
}

/** One SQL file that phpMyAdmin imports into an empty MySQL or MariaDB database. */
async function* dump(): AsyncGenerator<string> {
  const files = (await readdir(sqlDir)).filter((f) => /^\d.*\.sql$/.test(f)).sort();
  const parts = await Promise.all(files.map((f) => readFile(path.join(sqlDir, f), 'utf8'))), schema = parts.join('\n');
  const tables = [...schema.matchAll(/^CREATE TABLE IF NOT EXISTS (\w+) \(/gm)].map((m) => m[1]).filter((t) => !SKIP.includes(t));
  const db = await (isMysql ? fromMysql() : fromPg());
  try {
    yield [`-- AL SHIFA, all records. For an EMPTY MySQL or MariaDB database. PRIVATE: it holds patients' details.`,
      'SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;', "SET time_zone='+05:00', sql_mode='STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION,PIPES_AS_CONCAT', foreign_key_checks=0;",
      'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;', parts[0],
      '-- Stops with "Duplicate entry STOP" when the database is already in use, so nothing in it can be mixed up.',
      "INSERT INTO schema_migrations(name) SELECT 'STOP - this database already has records, nothing was changed' FROM (SELECT 1 x UNION ALL SELECT 2) two WHERE EXISTS (SELECT 1 FROM users);", ...parts.slice(1),
      'START TRANSACTION;', ''].join('\n');
    let total = 0;
    for (const t of tables) {
      const cols = await db.columns(t), head = `INSERT INTO ${t} (${cols.map((c) => `\`${c}\``).join(',')}) VALUES\n`;
      if (!cols.length) throw new Error(`The table ${t} is missing`);
      let part: string[] = [], size = 0;
      for await (const r of db.rows(t)) {
        const line = `(${cols.map((c) => (r[c] === null || r[c] === undefined ? 'NULL' : text(r[c]!))).join(',')})`;
        part.push(line); size += line.length; total++;
        if (part.length >= 100 || size > 400_000) { yield `${head}${part.join(',\n')};\n`; part = []; size = 0; }
      }
      if (part.length) yield `${head}${part.join(',\n')};\n`;
    }
    yield `${files.map((f) => `INSERT IGNORE INTO schema_migrations(name) VALUES ('${f}');`).join('\n')}\nCOMMIT;\nSET foreign_key_checks=1;\n${END} ${total}\n`;
  } finally { await db.close(); }
}

/** Reads the finished file again. A half-written or damaged one is never kept. */
async function complete(file: string) {
  let tail = '';
  for await (const x of createReadStream(file).pipe(createGunzip())) tail = (tail + x.toString('latin1')).slice(-200);
  if (!new RegExp(`\n${END} \\d+\n$`).test(tail)) throw new Error('The backup file is not complete');
}
/** Writes a checked backup and gives its place. Without a name it is a passing file, for the caller to remove. */
export async function writeBackup(name?: string): Promise<string> {
  await mkdir(backupDir, { recursive: true, mode: 0o700 });
  const part = path.join(backupDir, `${randomUUID()}.part`);
  try {
    await pipeline(Readable.from(dump()), createGzip(), createWriteStream(part, { flags: 'wx', mode: 0o600, flush: true }));
    await complete(part);
    if (!name) return part;
    const file = path.join(backupDir, name);
    await rename(part, file);
    return file;
  } catch (e) { await rm(part, { force: true }); throw e; }
}

/** Uploaded pictures and PDFs, without the backups themselves. */
export async function uploads() {
  const all = await readdir(config.storageDir, { recursive: true, withFileTypes: true }).catch(() => []), out: { name: string; full: string; size: number }[] = [];
  for (const x of all) {
    const full = path.join(x.parentPath, x.name), name = path.relative(config.storageDir, full).split(path.sep).join('/');
    if (x.isFile() && !name.startsWith('backups/')) out.push({ name, full, size: (await stat(full)).size });
  }
  return out;
}
/** A plain zip. The files are pictures and PDFs, which do not get smaller. */
export async function* zip(files: { name: string; full: string }[]): AsyncGenerator<Buffer> {
  const index: Buffer[] = []; let at = 0;
  for (const f of files) {
    const data = await readFile(f.full).catch(() => null); if (!data) continue; // deleted a moment ago
    const name = Buffer.from(f.name), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(14); c.writeUInt32LE(at, 10);
    index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, c, name]));
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, name]); at += local.length + data.length;
    yield local; yield data;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(index.length, 8); end.writeUInt16LE(index.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  yield dir; yield end;
}
