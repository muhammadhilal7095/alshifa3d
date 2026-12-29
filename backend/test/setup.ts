import mysql from 'mysql2';
import { Client } from 'pg';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const PASSWORD = 'Test-password-1';
export interface Res { status: number; body: any; data: any; headers: Headers; raw: Buffer }
export type Client_ = Awaited<ReturnType<typeof start>>['admin'];

/** Each test file gets its own database and server, so files can run at the same time. */
export async function start(suite: string) {
  const adminUrl = process.env.TEST_ADMIN_URL ?? 'postgres://alshifa:alshifa@127.0.0.1:5433/postgres', isMysql = adminUrl.startsWith('mysql:');
  // On MySQL every run makes a new database and leaves the old ones alone.
  const name = `alshifa_test_${suite}${isMysql ? `_${Date.now()}` : ''}`;
  if (isMysql) {
    const c = mysql.createConnection({ uri: adminUrl });
    await new Promise<void>((ok, no) => { c.query(`CREATE DATABASE ${name}`, (e) => (e ? no(e) : ok())); });
    c.destroy();
  } else {
    const c = new Client({ connectionString: adminUrl });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await c.query(`CREATE DATABASE ${name}`);
    await c.end();
  }
  const url = new URL(adminUrl); url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  const storage = mkdtempSync(path.join(tmpdir(), 'alshifa-test-'));
  process.env.STORAGE_DIR = storage;
  const { migrate } = await import('../src/database/migrate.js');
  const { seed } = await import('../src/database/seed.js');
  const { createApp } = await import('../src/app.js');
  const { Db } = await import('../src/database/db.js');
  await migrate(() => {});
  await seed('Initial-password');
  const app = await createApp(['error']);
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;

  const client = (cookie = '') => {
    const send = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
      const form = body instanceof FormData;
      const r = await fetch(base + url, { method, headers: { cookie, ...(body && !form ? { 'content-type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) });
      const raw = Buffer.from(await r.arrayBuffer());
      const json = r.headers.get('content-type')?.includes('json') ? JSON.parse(raw.toString() || 'null') : null;
      return { status: r.status, body: json, data: json?.data, headers: r.headers, raw };
    };
    const ok = async (p: Promise<Res>) => { const r = await p; if (r.status >= 300) throw new Error(`HTTP ${r.status}: ${JSON.stringify(r.body)}`); return r.data; };
    return {
      send,
      get: (u: string) => ok(send('GET', u)),
      post: (u: string, b: unknown = {}, key: string = randomUUID()) => ok(send('POST', u, b, { 'idempotency-key': key })),
      patch: (u: string, b: unknown) => ok(send('PATCH', u, b)),
      put: (u: string, b: unknown) => ok(send('PUT', u, b)),
      /** Expects a failure and returns it. */
      fail: async (method: string, u: string, b?: unknown) => { const r = await send(method, u, b, { 'idempotency-key': randomUUID() }); if (r.status < 400) throw new Error(`Expected a failure from ${method} ${u}, got ${r.status}`); return r; },
    };
  };
  const login = async (username: string, password: string) => {
    const r = await client().send('POST', '/auth/login', { username, password });
    if (r.status !== 200) throw new Error(`Login failed: ${JSON.stringify(r.body)}`);
    return client(r.headers.get('set-cookie')!.split(';')[0]);
  };
  const first = await login('admin', 'Initial-password');
  await first.post('/auth/change-password', { current_password: 'Initial-password', new_password: PASSWORD });

  const admin = first;
  const makeUser = async (role: string, username: string) => {
    const r = (await admin.get('/roles')).find((x: any) => x.name === role);
    const u = await admin.post('/users', { full_name: username, username, password: 'Temporary-pass-1', role_ids: [r.id] });
    const c1 = await login(username, 'Temporary-pass-1');
    await c1.post('/auth/change-password', { current_password: 'Temporary-pass-1', new_password: PASSWORD });
    return Object.assign(c1, { id: u.id as string });
  };
  let n = 0;
  const make = {
    patient: (x = {}) => admin.post('/patients', { full_name: `Patient ${++n}`, phone: `0300${String(1000000 + n)}`, ...x }),
    doctor: (x = {}) => admin.post('/doctors', { full_name: `Dr. ${++n}`, city: 'Mardan', ...x }),
    service: (x = {}) => admin.post('/services', { service_code: `S${++n}`, service_name: `Service ${n}`, department: 'LAB', default_unit_price: 8000, ...x }),
    /** An issued invoice with one free-text line. */
    invoice: async (type: 'LAB' | 'CLINIC', patient_id: string, doctor_id: string | null, total: number | string) => {
      const i = await admin.post('/invoices', { invoice_type: type, patient_id, doctor_id, items: [{ description: 'Work', quantity: 1, unit_price: total }] });
      return admin.post(`/invoices/${i.id}/issue`);
    },
  };
  return { admin, client, login, makeUser, make, app, db: app.get(Db), storage, stop: async () => { await app.close(); rmSync(storage, { recursive: true, force: true }); } };
}
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
