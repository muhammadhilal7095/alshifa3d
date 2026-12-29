import mysql from 'mysql2';
import { toMysql } from './translate';

const JSON_COLUMNS = ['old_values', 'new_values', 'payment_methods'];
/** Pakistan time in every session, the same rules on every host, and each statement sees what others have just saved. */
const SESSION = [
  "SET SESSION time_zone='+05:00', group_concat_max_len=1000000, innodb_lock_wait_timeout=20, sql_mode='STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION,PIPES_AS_CONCAT'",
  'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED',
];

/** Accepts a password with special characters typed as they are, which a strict link would refuse. */
export function parseLink(link: string) {
  const m = /^mysql:\/\/([^:@/]+)(?::(.*))?@([^@/:?]+)(?::(\d+))?\/([^/?]+)/.exec(link);
  if (!m) throw new Error('DATABASE_URL must be written as mysql://user:password@127.0.0.1:3306/database');
  const plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  // "localhost" can mean an address the database does not listen on.
  return { user: plain(m[1]), password: plain(m[2] ?? ''), host: m[3] === 'localhost' ? '127.0.0.1' : m[3], port: Number(m[4] ?? 3306), database: plain(m[5]) };
}

export function mysqlPool(link: string): mysql.Pool {
  const pool = mysql.createPool({
    ...parseLink(link), charset: 'utf8mb4_unicode_ci', timezone: '+05:00', dateStrings: ['DATE'], connectionLimit: 10, maxIdle: 10, idleTimeout: 60_000, enableKeepAlive: true, connectTimeout: 15_000,
    // Amounts stay text, so money never passes through floating point. A whole number one digit wide is a yes or no.
    typeCast(field, next) {
      if (['TINY', 'LONG', 'LONGLONG'].includes(field.type) && field.length === 1) { const v = field.string(); return v === null ? null : v !== '0'; }
      if (JSON_COLUMNS.includes(field.name)) { const v = field.string('utf8'); return v === null ? null : JSON.parse(v); }
      return next();
    },
  });
  // Runs before anything else on a new connection. A connection that refused these rules is not used.
  pool.on('connection', (c) => { for (const s of SESSION) c.query(s, (e) => { if (e) { console.error('Database session set-up failed:', e.message); c.destroy(); } }); });
  return pool;
}

const LOST = ['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ER_CLIENT_INTERACTION_TIMEOUT'];
export const lost = (e: any) => LOST.includes(e?.code);

/** Gives an error the codes the rest of the program already knows. */
function known(e: any) {
  const m = String(e.sqlMessage ?? e.message);
  const as = (code: string, message = m, constraint?: string) => Object.assign(new Error(message), { code, constraint, severity: 'ERROR', cause: e });
  switch (e.errno) {
    case 1062: return as('23505', m, /for key '(?:[^'.]+\.)?([^']+)'/.exec(m)?.[1]);
    case 1451: case 1452: case 1216: case 1217: return as('23503');
    case 3819: case 4025: return as('23514', m, /(?:constraint|CONSTRAINT) [`']([^`']+)/.exec(m)?.[1] ?? 'check');
    case 1644: return as(e.sqlState, m, e.sqlState === '23P01' ? m : undefined);
    case 1213: case 1205: case 1020: case 3058: return as('40P01');
    case 1264: case 1265: case 1292: case 1366: case 1406: case 1411: return as('22007');
    default: return e;
  }
}

const value = (x: unknown) => (x === undefined ? null : x !== null && typeof x === 'object' && !(x instanceof Date) ? JSON.stringify(x) : x);
/** A list for IN (...). Yes and no arrive from the address bar as words. */
const listed = (xs: unknown[]) => (xs.length ? xs.map((x) => (x === 'true' ? '1' : x === 'false' ? '0' : value(x))) : mysql.raw('SELECT NULL FROM DUAL WHERE FALSE'));

/** Sends a query as it stands. */
export function send(c: mysql.Pool | mysql.PoolConnection, sql: string, values?: unknown[]): Promise<any> {
  return new Promise((ok, fail) => { c.query({ sql, values: values as any }, (e: any, rows: any) => (e ? fail(known(e)) : ok(rows))); });
}
export async function run(c: mysql.Pool | mysql.PoolConnection, source: string, params: unknown[]): Promise<any[]> {
  const { sql, order } = toMysql(source), values = order.map(({ n, list }) => (list ? listed(params[n] as unknown[]) : value(params[n])));
  let rows;
  try { rows = await send(c, sql, values); } catch (e) {
    // A host closes connections that were idle; reading again on a fresh one is always safe.
    if (!lost(e) || 'release' in c || !/^\s*\(?SELECT/i.test(sql)) throw e;
    rows = await send(c, sql, values);
  }
  return Array.isArray(rows) ? rows : [];
}
export const connect = (pool: mysql.Pool) => new Promise<mysql.PoolConnection>((ok, fail) => { pool.getConnection((e, c) => (e ? fail(e) : ok(c))); });
