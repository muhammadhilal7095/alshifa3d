import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PASSWORD, start } from './setup';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start('security'); });
after(() => s.stop());

test('every route needs a session, and none leaks past the guard', async () => {
  for (const u of ['/patients', '/invoices', '/reports/dashboard', '/users', '/settings/business', '/audit-logs', '/payroll/periods', '/auth/me'])
    assert.equal((await s.client().send('GET', u)).status, 401, u);
  assert.equal((await s.client('alshifa_session=forged').send('GET', '/patients')).status, 401);
});

test('cookie is HTTP-only and strict, and a temporary password must be changed first', async () => {
  const role = (await s.admin.get('/roles')).find((r: any) => r.name === 'Viewer');
  await s.admin.post('/users', { full_name: 'New', username: 'newbie', password: 'Temporary-pass-1', role_ids: [role.id] });
  const r = await s.client().send('POST', '/auth/login', { username: 'NEWBIE', password: 'Temporary-pass-1' });
  assert.match(r.headers.get('set-cookie')!, /HttpOnly/); assert.match(r.headers.get('set-cookie')!, /SameSite=Strict/);
  const c = s.client(r.headers.get('set-cookie')!.split(';')[0]);
  assert.equal((await c.fail('GET', '/patients')).status, 403);
  await c.post('/auth/change-password', { current_password: 'Temporary-pass-1', new_password: PASSWORD });
  assert.equal((await c.send('GET', '/patients')).status, 200);
});

test('roles limit what each person can do', async () => {
  const lab = await s.makeUser('Laboratory Staff', 'lab');
  assert.equal((await lab.send('GET', '/cases')).status, 200);
  for (const [m, u] of [['GET', '/invoices'], ['GET', '/payments'], ['GET', '/employees'], ['GET', '/expenses'], ['GET', '/users'], ['GET', '/reports/revenue'], ['GET', '/reports/export?report=revenue'], ['POST', '/payments']])
    assert.equal((await lab.fail(m, u, m === 'POST' ? {} : undefined)).status, 403, u);
  const dash = await lab.get('/reports/dashboard');
  assert.equal(dash.financial, null); assert.deepEqual(dash.recent.payments, []); assert.deepEqual(dash.charts.revenue, []);
  assert.equal(dash.salary, null); assert.deepEqual(dash.recent.owing, []); assert.ok(dash.recent.activity.every((a: any) => ['CASE', 'PATIENT', 'DOCTOR'].includes(a.kind)));
  const desk = await s.makeUser('Receptionist', 'reception');
  assert.equal((await desk.fail('POST', '/payments/00000000-0000-4000-8000-000000000000/refund', {})).status, 403);
});

test('permission changes apply to the very next request', async () => {
  const v = await s.makeUser('Viewer', 'viewer');
  const role = (await s.admin.get('/roles')).find((r: any) => r.name === 'Viewer');
  assert.equal((await v.send('GET', '/invoices')).status, 403);
  await s.admin.put(`/roles/${role.id}/permissions`, { permissions: [...role.permissions, 'invoices.view'] });
  assert.equal((await v.send('GET', '/invoices')).status, 200);
  await s.admin.put(`/roles/${role.id}/permissions`, { permissions: role.permissions });
  assert.equal((await v.send('GET', '/invoices')).status, 403);
});

test('a user administrator cannot promote anyone above their own access', async () => {
  const roles = await s.admin.get('/roles'), id = (n: string) => roles.find((r: any) => r.name === n).id;
  const r = await s.admin.post('/roles', { name: 'IT' });
  await s.admin.put(`/roles/${r.id}/permissions`, { permissions: ['users.manage', 'roles.manage'] });
  const it = await s.makeUser('IT', 'it.admin');
  const root = (await s.admin.get('/users?search=admin'))[0];
  assert.equal((await it.fail('POST', '/users', { full_name: 'x', username: 'evil', password: 'Temporary-pass-1', role_ids: [id('Super Admin')] })).status, 403);
  assert.equal((await it.fail('PATCH', `/users/${it.id}`, { role_ids: [id('Super Admin')] })).status, 403);
  assert.equal((await it.fail('PATCH', `/users/${root.id}`, { password: 'Taken-over-pass-1' })).status, 403);
  assert.equal((await it.fail('PUT', `/roles/${r.id}/permissions`, { permissions: ['users.manage', 'roles.manage', 'payments.refund'] })).status, 403);
  assert.equal((await s.admin.fail('PATCH', `/users/${root.id}`, { role_ids: [id('Viewer')] })).status, 422);
});

test('deactivation and password change end sessions', async () => {
  const u = await s.makeUser('Viewer', 'leaver');
  const second = await s.login('leaver', PASSWORD);
  await u.post('/auth/change-password', { current_password: PASSWORD, new_password: 'Another-pass-22' });
  assert.equal((await second.send('GET', '/patients')).status, 401); assert.equal((await u.send('GET', '/patients')).status, 200);
  await s.admin.patch(`/users/${u.id}/status`, { is_active: false });
  assert.equal((await u.send('GET', '/patients')).status, 401);
  await assert.rejects(s.login('leaver', 'Another-pass-22'));
});

test('five wrong passwords lock the account', async () => {
  await s.makeUser('Viewer', 'target');
  for (let i = 0; i < 5; i++) assert.equal((await s.client().send('POST', '/auth/login', { username: 'target', password: 'wrong' })).status, 401);
  assert.equal((await s.client().send('POST', '/auth/login', { username: 'target', password: PASSWORD })).status, 401);
});

test('cross-site writes are refused and the audit trail hides password hashes', async () => {
  assert.equal((await s.admin.send('POST', '/doctors', { full_name: 'x' }, { origin: 'https://evil.example' })).status, 403);
  const logs = await s.admin.get('/audit-logs?limit=100');
  assert.ok(logs.length > 5); assert.ok(!JSON.stringify(logs).includes('argon2'));
  assert.ok(!JSON.stringify(await s.admin.get('/users')).includes('password_hash'));
});

test('long answers are compressed and still correct', async () => {
  const r = await s.admin.send('GET', '/roles/permissions'); assert.equal(r.headers.get('content-encoding'), 'gzip'); assert.ok(r.data.length > 20);
  const plain = await s.admin.send('GET', '/roles/permissions', undefined, { 'accept-encoding': 'identity' }); assert.equal(plain.headers.get('content-encoding'), null); assert.deepEqual(plain.data, r.data);
});
