// Writes everything in this computer's database to one file that phpMyAdmin can import into an empty MySQL or MariaDB database.
//   node backend/mysql-file.mjs [file]      with the system running. Nothing on this computer is changed.
// The file holds patients' details and password hashes: keep it private and never put it on GitHub.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

const dir = path.join(import.meta.dirname, 'migrations'), sqlFiles = (d) => readdirSync(d).filter((f) => /^\d.*\.sql$/.test(f)).sort();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const file = path.resolve(process.argv[2] ?? path.join(os.homedir(), 'Downloads', `alshifa-mysql-${today}.sql`));
const stop = (why) => { console.error(why); process.exit(1); };
if (existsSync(file)) stop(`There is already a file ${file}. Move it or give another name.`);
const parts = sqlFiles(path.join(dir, 'mysql')).map((f) => readFileSync(path.join(dir, 'mysql', f), 'utf8')), schema = parts.join('\n');
const tables = [...schema.matchAll(/^CREATE TABLE IF NOT EXISTS (\w+) \(/gm)].map((m) => m[1]); // parents come before children
const SKIP = ['sessions', 'password_reset_tokens', 'idempotency_keys']; // only useful for minutes
const text = (v) => `'${v.replace(/[\\']/g, (c) => c + c).replace(/\0/g, '').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}'`;
const db = new pg.Client({ connectionString: process.env.SOURCE_URL ?? 'postgres://alshifa:alshifa@127.0.0.1:5433/alshifa', options: '-c timezone=Asia/Karachi' });
try {
  await db.connect();
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); // one moment in time, also while people work
  const done = (await db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name);
  if (sqlFiles(dir).some((f) => !done.includes(f))) throw new Error('This database is older than the program. Start the system once, then try again.');
  const columns = (await db.query("SELECT table_name t, column_name c, data_type d FROM information_schema.columns WHERE table_schema='public' ORDER BY ordinal_position")).rows;
  const out = [`-- AL SHIFA, everything saved up to ${today}. For an empty MySQL or MariaDB database. PRIVATE: it holds patients' details.`,
    "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;", "SET time_zone='+05:00', sql_mode='STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION,PIPES_AS_CONCAT';",
    'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;', parts[0],
    '-- Stops with "Duplicate entry STOP" when the database is already in use, so nothing in it can be mixed up.',
    "INSERT INTO schema_migrations(name) SELECT 'STOP - this database already has records, nothing was changed' FROM (SELECT 1 x UNION ALL SELECT 2) two WHERE EXISTS (SELECT 1 FROM users);", ...parts.slice(1),
    'START TRANSACTION;'];
  const count = {};
  for (const t of tables) {
    if (SKIP.includes(t)) continue;
    const cols = columns.filter((c) => c.t === t);
    if (!cols.length) throw new Error(`The table ${t} is missing here`);
    const read = cols.map(({ c, d }) => (d === 'ARRAY' ? `to_jsonb("${c}")::text` : d === 'boolean' ? `"${c}"::int::text` : d.startsWith('timestamp') ? `to_char("${c}",'YYYY-MM-DD HH24:MI:SS.US')` : `"${c}"::text`) + ` "${c}"`);
    const rows = (await db.query(`SELECT ${read.join(',')} FROM ${t} ORDER BY ctid`)).rows;
    count[t] = rows.length;
    for (let i = 0; i < rows.length; i += 100)
      out.push(`INSERT INTO ${t} (${cols.map(({ c }) => `\`${c}\``).join(',')}) VALUES\n${rows.slice(i, i + 100).map((r) => `(${cols.map(({ c }) => (r[c] === null ? 'NULL' : text(r[c]))).join(',')})`).join(',\n')};`);
  }
  out.push(...sqlFiles(path.join(dir, 'mysql')).map((f) => `INSERT IGNORE INTO schema_migrations(name) VALUES ('${f}');`), 'COMMIT;');
  writeFileSync(file, out.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  console.log(`Written: ${file}\n${['doctors', 'patients', 'employees', 'cases', 'invoices', 'payments', 'expenses', 'salary_advances', 'users'].map((t) => `${t} ${count[t]}`).join(', ')}`);
  const files = path.join(import.meta.dirname, '../storage'); if (existsSync(files) && readdirSync(files).length) console.log('Note: uploaded pictures and PDFs in the storage folder are not in the file.');
} catch (e) { stop(`Not written. ${e.code === 'ECONNREFUSED' ? 'Start the system on this computer first.' : e.message}`); } finally { await db.end().catch(() => {}); }
