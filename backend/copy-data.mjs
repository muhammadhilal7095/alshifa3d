// Copies everything from this computer's database to an empty online one.  Usage, with the local database running:
//   node backend/copy-data.mjs            reads the online link from neon-link.txt in the project folder
// Nothing on this computer is changed, and the link is never shown.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const root = path.resolve(import.meta.dirname, '..');
const stop = (why) => { console.error(why); process.exit(1); };
const file = path.join(root, 'neon-link.txt');
const link = process.env.TARGET_URL ?? (existsSync(file) ? readFileSync(file, 'utf8') : '').match(/postgres(?:ql)?:\/\/[^\s'"]+/)?.[0];
if (!link) stop('Paste the Neon link into neon-link.txt first. It starts with postgresql://');
const target = link.replace(/-pooler(?=[^/@]*\.neon\.tech)/, '');
process.env.DATABASE_URL = target;
const { migrate } = await import('./dist/src/database/migrate.js');
const options = '-c timezone=Asia/Karachi';
const from = new pg.Client({ connectionString: process.env.SOURCE_URL ?? 'postgres://alshifa:alshifa@127.0.0.1:5433/alshifa', options }), to = new pg.Client({ connectionString: target, options });
const q = (t) => `"${t}"`, SKIP = ['schema_migrations', 'user_sessions', 'sessions', 'password_resets', 'password_reset_tokens', 'idempotency_keys'];
try {
  await from.connect();
  await migrate(() => {});
  await to.connect();
  await from.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await to.query('BEGIN');
  const names = async (c) => (await c.query('SELECT name FROM schema_migrations ORDER BY 1')).rows.map((r) => r.name).join();
  if (await names(from) !== await names(to)) throw new Error('The two databases have different versions. Start the system on this computer once, then try again.');
  const all = (await from.query("SELECT table_name t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1")).rows.map((r) => r.t).filter((t) => t !== 'schema_migrations');
  for (const t of ['patients', 'doctors', 'employees', 'cases', 'invoices', 'payments', 'expenses'])
    if ((await to.query(`SELECT 1 FROM ${q(t)} LIMIT 1`)).rowCount) throw new Error(`The online database already has ${t}. Nothing was copied, so that nothing there is lost.`);
  // Parents before children, so every reference exists when a row arrives.
  const links = (await from.query("SELECT conrelid::regclass::text child, confrelid::regclass::text parent FROM pg_constraint WHERE contype='f' AND conrelid<>confrelid")).rows;
  const order = []; let left = [...all];
  while (left.length) { const ready = left.filter((t) => !links.some((l) => l.child === t && left.includes(l.parent))); if (!ready.length) throw new Error(`Tables refer to each other in a circle: ${left.join(', ')}`); order.push(...ready); left = left.filter((t) => !ready.includes(t)); }
  for (const t of all) await to.query(`ALTER TABLE ${q(t)} DISABLE TRIGGER USER`); // the rules already ran when each record was first saved
  await to.query(`TRUNCATE ${all.map(q).join(',')}`);
  const count = {};
  for (const t of order) {
    if (SKIP.includes(t)) continue;
    const cols = (await from.query("SELECT string_agg(quote_ident(column_name), ',' ORDER BY ordinal_position) c FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND is_generated='NEVER'", [t])).rows[0].c;
    for (let at = 0; ; at += 500) { // rows travel as text, so amounts and times arrive exactly as they are
      const part = (await from.query(`SELECT json_agg(x)::text j, count(*)::int n FROM (SELECT * FROM ${q(t)} ORDER BY ctid LIMIT 500 OFFSET ${at}) x`)).rows[0];
      if (part.n) await to.query(`INSERT INTO ${q(t)} (${cols}) OVERRIDING SYSTEM VALUE SELECT ${cols} FROM json_populate_recordset(NULL::${q(t)}, $1::json)`, [part.j]);
      if (part.n < 500) break;
    }
    const sum = `SELECT count(*)::int n, COALESCE(md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))), '-') m FROM ${q(t)} x`;
    const [a, b] = [(await from.query(sum)).rows[0], (await to.query(sum)).rows[0]];
    if (a.n !== b.n || a.m !== b.m) throw new Error(`${t} did not arrive complete`);
    count[t] = a.n;
  }
  const seqs = (await from.query("SELECT quote_ident(sequencename) s, last_value v FROM pg_sequences WHERE schemaname='public' AND last_value IS NOT NULL")).rows;
  for (const { s, v } of seqs) await to.query('SELECT setval($1::regclass, $2)', [s, v]);
  for (const t of all) await to.query(`ALTER TABLE ${q(t)} ENABLE TRIGGER USER`);
  await to.query('COMMIT');
  console.log('Copied and compared, every record is the same:', ['doctors', 'patients', 'employees', 'cases', 'invoices', 'payments', 'expenses', 'salary_advances', 'users'].map((t) => `${t} ${count[t]}`).join(', '));
  const files = path.join(root, 'storage'); if (existsSync(files) && readdirSync(files).length) console.log('Note: uploaded pictures and PDFs in the storage folder are not copied.');
} catch (e) {
  await to.query('ROLLBACK').catch(() => {});
  stop(`Not copied. ${['28P01', '28000'].includes(e.code) ? 'The password in the link was refused.' : e.code === 'ECONNREFUSED' && e.port === 5433 ? 'Start the system on this computer first.' : e.message || e.code}`);
} finally { await from.end().catch(() => {}); await to.end().catch(() => {}); }
