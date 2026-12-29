import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import mysql from 'mysql2';
import { start, today } from './setup';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start('backup'); });
after(() => s.stop());
const onMysql = (process.env.TEST_ADMIN_URL ?? '').startsWith('mysql:');
const ODD = "O'Neil \\ زین 😀\nline two; \"x\"";

test('a backup brings back every record in an empty database', async () => {
  const p = await s.make.patient({ full_name: "O'Neil \\ زین 😀", medical_notes: ODD }), d = await s.make.doctor(), sv = await s.make.service();
  await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, notes: ODD, items: [{ service_id: sv.id, units: 2, unit_price: 5000 }], account: { received: 2000, payment_method: 'CASH' } });
  const { id: user_id } = (await s.db.one('SELECT id FROM users LIMIT 1'))!;
  for (let i = 0; i < 120; i++) await s.db.insert('notifications', { user_id, title: `n${i}`, message: ODD, notification_type: 'TEST' });
  const r = await s.admin.send('GET', '/backups/now');
  assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition')!, new RegExp(`attachment; filename="alshifa-${today()}\\.sql\\.gz"`));
  const sql = gunzipSync(r.raw).toString(); assert.match(sql, /\n-- COMPLETE \d+\n$/); assert.ok(sql.includes('زین 😀')); assert.ok(!/INSERT INTO sessions/.test(sql));
  assert.ok((await s.admin.get('/backups')).last_download);
  assert.deepEqual(readdirSync(path.join(s.storage, 'backups')), [], 'the passing file is removed');
  if (!onMysql) return;

  const { statements } = await import('../src/database/migrate.js');
  const c = mysql.createConnection({ uri: process.env.TEST_ADMIN_URL, charset: 'utf8mb4_unicode_ci', typeCast: (f) => f.string('utf8') });
  const q = (x: string) => new Promise<any[]>((ok, no) => { c.query(x, (e, rows: any) => (e ? no(e) : ok(rows))); });
  const from = new URL(process.env.DATABASE_URL!).pathname.slice(1), to = `alshifa_test_restore_${Date.now()}`;
  try {
    await q(`CREATE DATABASE ${to}`); await q(`USE ${to}`);
    for (const x of statements(sql)) await q(x);
    const tables = (await q(`SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA='${from}' AND TABLE_TYPE='BASE TABLE' ORDER BY 1`)).map((x) => x.t);
    let rows = 0;
    for (const t of tables) {
      if (['sessions', 'password_reset_tokens', 'idempotency_keys', 'schema_migrations'].includes(t)) continue;
      // Taking the backup is itself noted, just after it was made.
      const read = async (db: string) => (await q(`SELECT * FROM ${db}.${t}${t === 'activity_logs' ? " WHERE module<>'backup'" : ''}`)).map((x) => JSON.stringify(x)).sort();
      const [a, b] = [await read(from), await read(to)]; assert.deepEqual(b, a, t); rows += a.length;
    }
    assert.ok(rows > 200);
    assert.deepEqual((await q(`SELECT name FROM ${to}.schema_migrations ORDER BY 1`)), await q(`SELECT name FROM ${from}.schema_migrations ORDER BY 1`));
    assert.equal(Number((await q(`SELECT sum(balance) b FROM ${to}.v_invoice_balances`))[0].b), 8000);
    const n = async () => (await q(`SELECT count(*) n FROM ${to}.patients`))[0].n, had = await n();
    await assert.rejects((async () => { for (const x of statements(sql)) await q(x); })(), /STOP/); assert.equal(await n(), had);
  } finally { c.destroy(); }
});

test('one backup is kept for each day, and old ones make room', async () => {
  const { Backups, expired } = await import('../src/modules/backup.module.js'), b = s.app.get(Backups);
  await Promise.all([b.daily(), b.daily()]); await b.daily();
  const list = await s.admin.get('/backups'); assert.deepEqual(list.saved.map((x: any) => x.date), [today()]); assert.ok(list.saved[0].size > 1000);
  const r = await s.admin.send('GET', `/backups/${today()}`); assert.match(gunzipSync(r.raw).toString().slice(-40), /-- COMPLETE \d+\n$/);
  assert.equal((await s.admin.fail('GET', '/backups/2001-01-01')).status, 404); assert.equal((await s.admin.fail('GET', '/backups/..%2F..%2Fetc')).status, 404);
  const names = Array.from({ length: 500 }, (_, i) => `alshifa-${new Date(Date.UTC(2026, 5, 15) - i * 86_400_000).toISOString().slice(0, 10)}.sql.gz`), gone = expired(names);
  assert.ok(!gone.includes(names[29])); assert.ok(gone.includes(names[30])); assert.ok(!gone.includes('alshifa-2025-12-01.sql.gz')); assert.ok(gone.includes('alshifa-2025-12-02.sql.gz')); assert.equal(expired(names.slice(0, 30)).length, 0);
});

test('uploaded files come in one zip', async () => {
  assert.equal((await s.admin.fail('GET', '/backups/files')).status, 404);
  mkdirSync(path.join(s.storage, '2026-01')); writeFileSync(path.join(s.storage, '2026-01/a.png'), 'picture'); writeFileSync(path.join(s.storage, '2026-01/b.pdf'), 'paper');
  const r = await s.admin.send('GET', '/backups/files'), z = r.raw; assert.equal(r.status, 200);
  assert.equal(z.subarray(0, 4).toString('latin1'), 'PK\x03\x04'); assert.equal(z.readUInt16LE(z.length - 12), 2); assert.ok(z.includes('2026-01/a.png')); assert.ok(!z.includes('backups/'));
  if (process.env.ZIP_OUT) writeFileSync(process.env.ZIP_OUT, z);
});

test('only the Super Admin gets backups, and is reminded to take one', async () => {
  const m = await s.makeUser('Manager', 'boss'); for (const u of ['', '/now', '/files', `/${today()}`]) assert.equal((await m.fail('GET', `/backups${u}`)).status, 403, u);
  const role = await s.admin.post('/roles', { name: 'Nearly all' }); await s.admin.put(`/roles/${role.id}/permissions`, { permissions: ['roles.manage', 'settings.manage'] });
  assert.equal((await (await s.makeUser('Nearly all', 'nearly')).fail('GET', '/backups/now')).status, 403);
  assert.equal((await s.client().send('GET', '/backups/now')).status, 401);
  const { Backups } = await import('../src/modules/backup.module.js'), b = s.app.get(Backups), told = async () => Number((await s.db.one("SELECT count(*) n FROM notifications WHERE notification_type='BACKUP' AND user_id=(SELECT id FROM users WHERE username='admin')"))!.n);
  await b.remind(); assert.equal(await told(), 0);
  b.lastDownload = async () => new Date(Date.now() - 8 * 86_400_000).toISOString();
  await b.remind(); await b.remind(); assert.equal(await told(), 1);
});
