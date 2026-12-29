import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { nameTeeth, plainText, toothText } from '../src/common/teeth';
import { start, today } from './setup';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start('operations'); });
after(() => s.stop());

test('patients and doctors get unique codes; likely duplicates need confirmation', async () => {
  const ps = await Promise.all(Array.from({ length: 8 }, () => s.make.patient()));
  assert.equal(new Set(ps.map((p) => p.patient_code)).size, 8);
  const [a, b] = [await s.make.doctor(), await s.make.doctor()];
  assert.notEqual(a.doctor_code, b.doctor_code);
  await s.admin.post('/patients', { full_name: 'Muhammad Ali', phone: '0312-3456789' });
  const again = { full_name: 'muhammad ali', phone: '+92 312 3456789' };
  assert.equal((await s.admin.fail('POST', '/patients', again)).status, 409);
  await s.admin.post('/patients', { ...again, allow_duplicate: true });
});

test('validation errors name the field', async () => {
  const r = await s.admin.fail('POST', '/patients', { full_name: '', phone: 'abc' });
  assert.equal(r.status, 400); assert.equal(r.body.success, false);
  assert.deepEqual(r.body.errors.map((e: any) => e.field).sort(), ['full_name', 'phone']);
  assert.equal((await s.admin.fail('GET', '/patients/not-a-uuid')).status, 400);
  assert.equal((await s.admin.fail('GET', '/patients/00000000-0000-4000-8000-000000000000')).status, 404);
});

test('lists paginate, cap at 100, search and ignore unsafe sort columns', async () => {
  const r = await s.admin.send('GET', '/patients?limit=5000&page=1&sortBy=id;drop table patients&sortOrder=x');
  assert.equal(r.status, 200); assert.equal(r.body.meta.pagination.limit, 100);
  assert.equal((await s.admin.get('/patients?search=100%25')).length, 0);
  assert.ok((await s.admin.get('/patients?search=ALI')).length >= 2);
});

test('a dentist cannot be double-booked, even by simultaneous requests', async () => {
  const [p, d] = [await s.make.patient(), await s.make.doctor()];
  const book = (start_time: string, end_time: string, x = {}) => s.admin.send('POST', '/appointments', { patient_id: p.id, doctor_id: d.id, appointment_date: '2027-01-05', start_time, end_time, ...x });
  const rs = await Promise.all(Array.from({ length: 6 }, () => book('10:00', '10:30')));
  assert.equal(rs.filter((r) => r.status === 201).length, 1); assert.equal(rs.filter((r) => r.status === 409).length, 5);
  assert.equal((await book('10:15', '10:45')).status, 409);
  assert.equal((await book('10:30', '11:00')).status, 201);
  assert.equal((await book('11:00', '10:00')).status, 400);
  assert.equal((await book('10:00', '10:30', { override_conflict: true })).status, 201);
  const cal = await s.admin.get(`/appointments/calendar?from=2027-01-04&to=2027-01-10&doctor_id=${d.id}`);
  assert.equal(cal.length, 3);
  const slots = (await s.admin.get(`/appointments/availability?doctor_id=${d.id}&date=2027-01-05`)).slots.map((x: any) => x.start_time);
  assert.ok(slots.includes('09:30') && slots.includes('11:00') && !slots.includes('10:00') && !slots.includes('10:30'));
  const id = rs.find((r) => r.status === 201)!.data.id;
  assert.equal((await s.admin.send('DELETE', `/appointments/${id}`)).data.status, 'CANCELLED');
  assert.equal((await s.admin.fail('PATCH', `/appointments/${id}/status`, { status: 'CONFIRMED' })).status, 422);
});

test('front desk cannot override a clash', async () => {
  const [p, d, desk] = [await s.make.patient(), await s.make.doctor(), await s.makeUser('Receptionist', 'desk')];
  const b = { patient_id: p.id, doctor_id: d.id, appointment_date: '2027-01-06', start_time: '10:00', end_time: '10:30' };
  await desk.post('/appointments', b);
  assert.equal((await desk.fail('POST', '/appointments', { ...b, override_conflict: true })).status, 403);
});

test('laboratory case: numbering, server totals, billing, and cancelling as the only status', async () => {
  const [p, d, sv, clinicOnly] = [await s.make.patient(), await s.make.doctor(), await s.make.service({ service_name: 'Zirconia Crown' }), await s.make.service({ department: 'CLINIC' })];
  const base = { patient_id: p.id, doctor_id: d.id, received_date: today(), instructions: 'Shade A2' };
  assert.equal((await s.admin.fail('POST', '/cases', { ...base, items: [{ service_id: clinicOnly.id }] })).status, 422);
  const c = await s.admin.post('/cases', { ...base, items: [{ service_id: sv.id, units: 2, tooth_number: '11, 12' }] });
  assert.match(c.case_number, /^LAB-\d{5}$/); assert.equal(c.total, '16000.00');
  for (const status of ['IN_PROGRESS', 'READY', 'DELIVERED']) assert.equal((await s.admin.fail('PATCH', `/cases/${c.id}/status`, { status })).status, 400);
  const item = await s.admin.patch(`/cases/${c.id}/items/${c.items[0].id}`, { units: 3 });
  assert.equal(item.line_total, '24000.00');
  const inv = await s.admin.post('/invoices', { invoice_type: 'LAB', case_id: c.id });
  assert.equal(inv.total_amount, '24000.00'); assert.equal(inv.doctor_id, d.id); assert.equal(inv.items[0].description, 'Zirconia Crown (Upper right 2, 1)');
  assert.equal((await s.admin.fail('POST', '/invoices', { invoice_type: 'LAB', case_id: c.id })).status, 409);
  await s.admin.post(`/invoices/${inv.id}/issue`);
  const done = await s.admin.get(`/cases/${c.id}`);
  assert.equal(done.status, 'NEW'); assert.equal(done.history, undefined); assert.equal(done.next_statuses, undefined);
  assert.equal((await s.admin.get(`/invoices/${inv.id}`)).status, 'ISSUED');
  assert.equal((await s.admin.get(`/doctors/${d.id}/patients`)).length, 1);
  // cancelled only once its invoice is deleted, and then for good
  const orders = async () => (await s.admin.get(`/doctors/${d.id}/summary`)).total_cases; assert.equal(Number(await orders()), 1);
  assert.equal((await s.admin.fail('PATCH', `/cases/${c.id}/status`, { status: 'CANCELLED' })).status, 422);
  await s.admin.post(`/invoices/${inv.id}/void`, { reason: 'x' }); assert.equal((await s.admin.patch(`/cases/${c.id}/status`, { status: 'CANCELLED', remarks: 'Not needed' })).status, 'CANCELLED');
  assert.equal(Number(await orders()), 0); assert.equal((await s.admin.fail('PATCH', `/cases/${c.id}/status`, { status: 'CANCELLED' })).status, 422); assert.equal((await s.admin.fail('PATCH', `/cases/${c.id}/items/${c.items[0].id}`, { units: 1 })).status, 422);
});

test('treatments keep clinical notes and bill separately', async () => {
  const [p, d, sv] = [await s.make.patient(), await s.make.doctor(), await s.make.service({ department: 'CLINIC', service_name: 'Root canal', default_unit_price: 12000 })];
  const t = await s.admin.post('/treatments', { patient_id: p.id, doctor_id: d.id, treatment_name: 'RCT', tooth_number: '36', items: [{ service_id: sv.id }] });
  assert.equal(t.total, '12000.00');
  await s.admin.post(`/treatments/${t.id}/notes`, { note: 'Canal shaped' });
  const i = await s.admin.post('/invoices', { invoice_type: 'CLINIC', treatment_id: t.id });
  assert.equal(i.total_amount, '12000.00');
  assert.equal((await s.admin.fail('PATCH', `/treatments/${t.id}`, { items: [] })).status, 422);
  assert.equal((await s.admin.get(`/treatments/${t.id}`)).clinical_notes.length, 1);
  const kinds = (await s.admin.get(`/patients/${p.id}/history`)).map((h: any) => h.kind).sort();
  assert.deepEqual(kinds, ['INVOICE', 'TREATMENT']);
});

test('uploads are checked by content and come back intact', async () => {
  const [p, d, sv] = [await s.make.patient(), await s.make.doctor(), await s.make.service()];
  const c = await s.admin.post('/cases', { patient_id: p.id, doctor_id: d.id, items: [{ service_id: sv.id }] });
  const send = (body: Buffer, name: string) => { const f = new FormData(); f.append('file', new Blob([new Uint8Array(body)], { type: 'image/png' }), name); return s.admin.send('POST', `/cases/${c.id}/attachments`, f); };
  assert.equal((await send(Buffer.from('<script>alert(1)</script>'), 'x.png')).status, 400);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.from('data')]);
  const up = await send(png, '../../evil.png');
  assert.equal(up.status, 201); assert.equal(up.data.file_name, 'evil.png');
  const down = await s.admin.send('GET', `/cases/attachments/${up.data.id}`);
  assert.deepEqual(down.raw, png); assert.equal(down.headers.get('content-type'), 'image/png');
});

test('monthly doctor sheet lists teeth, discounts and payments, and agrees with the ledger', async () => {
  const [p, d, sv] = [await s.make.patient({ full_name: 'Sheet Patient' }), await s.make.doctor(), await s.make.service({ service_name: 'Zirconia' })];
  const month = today().slice(0, 7);
  const old = await s.admin.post('/invoices', { invoice_type: 'LAB', patient_id: p.id, doctor_id: d.id, invoice_date: '2026-01-15', items: [{ description: 'Old work', unit_price: 5000 }] });
  await s.admin.post(`/invoices/${old.id}/issue`);
  const c = await s.admin.post('/cases', { patient_id: p.id, doctor_id: d.id, items: [{ service_id: sv.id, units: 2, tooth_number: '11, 21' }] });
  const before = await s.admin.get(`/doctors/${d.id}/lab-sheet?month=${month}`);
  assert.deepEqual(before.unbilled.map((x: any) => x.id), [c.id]); assert.equal(before.rows.length, 0); assert.equal(before.opening_balance, '5000.00');
  const inv = await s.admin.post('/invoices', { invoice_type: 'LAB', case_id: c.id, discount_amount: 1000 });
  await s.admin.post(`/invoices/${inv.id}/issue`);
  const free = await s.admin.post('/invoices', { invoice_type: 'LAB', patient_id: p.id, doctor_id: d.id, items: [{ description: 'Remake', unit_price: 0 }] });
  await s.admin.post(`/invoices/${free.id}/issue`);
  const pay = await s.admin.post('/payments', { amount: 7000, payment_method: 'CASH', doctor_id: d.id, auto_allocate: true });
  await s.admin.post(`/payments/${pay.id}/refund`, { amount: 500, refund_method: 'CASH', reason: 'x' });
  const sh = await s.admin.get(`/doctors/${d.id}/lab-sheet?month=${month}`);
  assert.deepEqual(sh.rows.map((r: any) => [r.particulars.split(' ')[0], r.price ?? r.received, r.balance]), [
    ['Zirconia', '16000.00', '21000.00'], ['Discount', '-1000.00', '20000.00'], ['Remake', '0.00', '20000.00'], ['Payment', '7000.00', '13000.00'], ['Refund', '-500.00', '13500.00']]);
  assert.equal(sh.rows[0].teeth, '11, 21'); assert.equal(sh.rows[0].particulars, 'Zirconia'); assert.equal(sh.rows[0].case_number, c.case_number); assert.equal(sh.rows[0].units, '2');
  const typed = await s.admin.post('/invoices', { invoice_type: 'LAB', patient_id: p.id, doctor_id: d.id, items: [{ service_id: sv.id, quantity: 1, tooth_number: '36' }] });
  const [line] = (await s.admin.get(`/invoices/${typed.id}`)).items; assert.equal(line.tooth_number, '36'); assert.equal(line.description, 'Zirconia (Lower left 6)');
  assert.equal(sh.total_work, '15000.00'); assert.equal(sh.total_received, '6500.00'); assert.equal(sh.unbilled.length, 0);
  assert.equal(sh.closing_balance, (await s.admin.get(`/doctors/${d.id}/ledger`)).closing_balance);
  assert.equal((await s.admin.send('GET', `/doctors/${d.id}/lab-sheet/pdf?month=${month}`)).raw.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await s.admin.send('GET', '/lab-sheet/blank')).raw.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await s.admin.fail('GET', `/doctors/${d.id}/lab-sheet?month=2026-13`)).status, 400);
});

test('payments, cases and expenses print exactly what their filters show', async () => {
  const [p, d, sv] = [await s.make.patient(), await s.make.doctor(), await s.make.service()];
  const inv = await s.make.invoice('LAB', p.id, d.id, 500); await s.admin.post('/payments', { payment_method: 'CASH', amount: 500, allocations: [{ invoice_id: inv.id, amount: 500 }] });
  await s.admin.post('/cases', { patient_id: p.id, doctor_id: d.id, items: [{ service_id: sv.id, units: 1 }] });
  const cat = (await s.admin.get('/expense-categories'))[0]; await s.admin.post('/expenses', { description: 'Gloves', amount: 75, category_id: cat.id, payment_method: 'CASH' });
  for (const u of [`/payments/print?doctor_id=${d.id}`, `/cases/print?doctor_id=${d.id}`, `/expenses/print?category_id=${cat.id}&payment_method=CASH`]) {
    const r = await s.admin.send('GET', u); assert.equal(r.status, 200, u); assert.equal(r.raw.subarray(0, 4).toString(), '%PDF', u);
  }
  for (const u of [`/payments/print?doctor_id=${d.id}&payment_method=CARD`, `/cases/print?status=CANCELLED&doctor_id=${d.id}`, `/expenses/print?to=2001-01-01`]) assert.equal((await s.admin.fail('GET', u)).status, 422, u);
});

test('cases, treatments, patients and doctors are deleted only while nothing depends on them', async () => {
  const [p, d, sv] = [await s.make.patient(), await s.make.doctor(), await s.make.service()], gone = async (u: string) => assert.equal((await s.admin.fail('GET', u)).status, 404, u);
  const c = await s.admin.post('/cases', { patient_id: p.id, doctor_id: d.id, items: [{ service_id: sv.id, units: 1 }] });
  for (const u of [`/patients/${p.id}`, `/doctors/${d.id}`]) assert.equal((await s.admin.fail('DELETE', u)).status, 422, u);
  const i = await s.admin.post('/invoices', { invoice_type: 'LAB', case_id: c.id });
  assert.equal((await s.admin.fail('DELETE', `/cases/${c.id}`)).status, 422);
  await s.admin.post(`/invoices/${i.id}/void`, { reason: 'x' });
  assert.equal((await s.admin.fail('DELETE', `/cases/${c.id}`)).status, 422);
  assert.equal((await s.admin.get(`/invoices?doctor_id=${d.id}`)).length, 0); assert.equal((await s.admin.get(`/invoices?doctor_id=${d.id}&status=VOID`)).length, 1);
  const [p2, d2] = [await s.make.patient(), await s.make.doctor()];
  const c2 = await s.admin.post('/cases', { patient_id: p2.id, doctor_id: d2.id, items: [{ service_id: sv.id, units: 2 }] });
  const viewer = await s.makeUser('Viewer', 'looker'); assert.equal((await viewer.fail('DELETE', `/cases/${c2.id}`)).status, 403);
  await s.admin.send('DELETE', `/cases/${c2.id}`); await gone(`/cases/${c2.id}`);
  const t = () => s.admin.post('/treatments', { patient_id: p2.id, doctor_id: d2.id, treatment_name: 'Scaling' }), [t1, t2] = [await t(), await t()];
  await s.admin.post(`/treatments/${t2.id}/notes`, { note: 'Healing well' }); assert.equal((await s.admin.fail('DELETE', `/treatments/${t2.id}`)).status, 422);
  await s.admin.send('DELETE', `/treatments/${t1.id}`); await gone(`/treatments/${t1.id}`);
  const [p3, d3] = [await s.make.patient(), await s.make.doctor()]; await s.admin.post(`/patients/${p3.id}/doctors`, { doctor_id: d3.id });
  assert.equal((await s.admin.fail('DELETE', `/doctors/${d3.id}`)).status, 422);
  await s.admin.send('DELETE', `/patients/${p3.id}`); await gone(`/patients/${p3.id}`); await s.admin.send('DELETE', `/doctors/${d3.id}`); await gone(`/doctors/${d3.id}`);
});

test('an order can bring its own new patient and new work, saved together or not at all', async () => {
  const [a, b] = [await s.make.doctor(), await s.make.doctor()], count = async () => [(await s.admin.get('/patients?search=Order')).length, (await s.admin.get('/services?search=Emax')).length];
  const c = await s.admin.post('/cases', { doctor_id: a.id, new_patient: { full_name: 'Order Patient', phone: '0300 1112223' }, items: [{ new_service: 'Emax crown', tooth_number: '11, 12', units: 2, unit_price: 9000 }, { new_service: 'emax CROWN', tooth_number: '21', unit_price: 8500 }] });
  assert.equal(c.total, '26500.00'); assert.equal(c.patient_name, 'Order Patient'); assert.equal(c.items[0].service_id, c.items[1].service_id); assert.ok(c.teeth.includes('11, 12'));
  const work = (await s.admin.get('/services?search=Emax'))[0]; assert.equal(work.default_unit_price, '9000.00'); assert.match(work.service_code, /^W-\d{3}$/);
  assert.equal((await s.admin.get(`/doctors/${a.id}/patients`))[0].is_primary, true);
  // the second doctor's list stays its own
  await s.admin.post('/cases', { doctor_id: b.id, patient_id: c.patient_id, items: [{ service_id: work.id, tooth_number: '31' }] });
  assert.equal((await s.admin.get(`/cases?doctor_id=${a.id}`)).length, 1); assert.equal((await s.admin.get(`/cases?doctor_id=${b.id}`)).length, 1);
  // refusals leave nothing behind
  const before = await count(), base = { doctor_id: a.id, new_patient: { full_name: 'Order Two' } };
  assert.equal((await s.admin.fail('POST', '/cases', { ...base, items: [{ new_service: 'Emax onlay' }] })).status, 422);
  assert.equal((await s.admin.fail('POST', '/cases', { ...base, items: [{}] })).status, 422); // neither work nor price
  assert.equal((await s.admin.fail('POST', '/cases', { doctor_id: a.id, items: [{ service_id: work.id }] })).status, 400);
  assert.equal((await s.admin.fail('POST', '/cases', { ...base, patient_id: c.patient_id, items: [{ service_id: work.id }] })).status, 400);
  const again = { doctor_id: a.id, new_patient: { full_name: 'order patient', phone: '+92 300 1112223' }, items: [{ service_id: work.id }] };
  assert.equal((await s.admin.fail('POST', '/cases', again)).status, 409);
  assert.deepEqual(await count(), before);
  assert.equal((await s.admin.post('/cases', { ...again, allow_duplicate: true })).patient_name, 'order patient');
  // laboratory staff may add patients but not prices
  const lab = await s.makeUser('Laboratory Staff', 'labman');
  assert.equal((await lab.send('POST', '/cases', { ...base, items: [{ new_service: 'Emax onlay', unit_price: 5000 }] })).status, 403);
  assert.equal((await lab.send('POST', '/cases', { ...base, items: [{ service_id: work.id }] })).status, 201);
});

test('an order can go on the account at once, like a row of the paper sheet', async () => {
  const [d, p, sv] = [await s.make.doctor(), await s.make.patient(), await s.make.service()], day = today(), month = day.slice(0, 7);
  const order = { doctor_id: d.id, patient_id: p.id, received_date: day, items: [{ service_id: sv.id, tooth_number: '11, 12', units: 2, unit_price: 5000 }] }, owed = async () => Number((await s.admin.get(`/doctors/${d.id}/summary`)).balance);
  const a = await s.admin.post('/cases', { ...order, account: { received: '', payment_method: '' } });
  assert.match(a.bill.numbers, /\d/); assert.equal(a.bill.received, '0.00'); assert.equal(a.bill.balance, '10000.00'); assert.equal(a.invoiced, true); assert.equal(await owed(), 10000);
  // more than this order costs: the rest settles the older one, then waits as an advance
  const b = await s.admin.post('/cases', { ...order, account: { received: 15000, payment_method: 'CASH' } });
  assert.equal(b.bill.received, '10000.00'); assert.equal(b.bill.balance, '0.00'); assert.equal((await s.admin.get(`/cases/${a.id}`)).bill.balance, '5000.00'); assert.equal(await owed(), 5000);
  const c = await s.admin.post('/cases', { ...order, account: { received: 18000, payment_method: 'CASH' } }); assert.equal(c.bill.balance, '0.00'); assert.equal(await owed(), -3000);
  const sheet = await s.admin.get(`/doctors/${d.id}/lab-sheet?month=${month}`);
  assert.equal(sheet.rows.filter((r: any) => r.case_number).length, 3); assert.equal(sheet.unbilled.length, 0); assert.equal(sheet.total_work, '30000.00'); assert.equal(sheet.total_received, '33000.00'); assert.equal(sheet.closing_balance, '-3000.00');
  assert.equal((await s.admin.send('GET', `/cases/${b.id}/print`)).status, 200);
  // sent twice, saved once; a refusal leaves nothing behind
  const key = randomUUID(), twice = await Promise.all([1, 2].map(() => s.admin.post('/cases', { ...order, account: { received: 100, payment_method: 'CASH' } }, key))), count = async () => [(await s.admin.get(`/cases?doctor_id=${d.id}`)).length, (await s.admin.get(`/payments?doctor_id=${d.id}`)).length, await owed()];
  assert.equal(twice[0].id, twice[1].id); const before = await count(); assert.deepEqual(before, [4, 3, 6900]);
  assert.equal((await s.admin.fail('POST', '/cases', { ...order, account: { received: 50 } })).status, 422); assert.equal((await s.admin.fail('POST', '/cases', { ...order, account: { received: 50, payment_method: 'NOPE' } })).status, 422); assert.equal((await s.admin.fail('POST', '/cases', { ...order, account: { received: -5, payment_method: 'CASH' } })).status, 400);
  assert.deepEqual(await count(), before);
  const lab = await s.makeUser('Laboratory Staff', 'labacct'); assert.equal((await lab.send('POST', '/cases', { ...order, account: {} })).status, 403); assert.equal((await lab.send('POST', '/cases', order)).status, 201);
  // without an account it stays an order only
  const plain = await s.admin.post('/cases', order); assert.equal(plain.bill, null); assert.equal(plain.invoiced, false);
});

test('the work of an order may be left empty', async () => {
  const [d, p, sv] = [await s.make.doctor(), await s.make.patient(), await s.make.service()], count = (await s.admin.get('/services?limit=100')).length;
  const c = await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, received_date: today(), items: [{ service_id: '', tooth_number: '11, 12', units: 2, unit_price: 4000 }], account: { received: 3000, payment_method: 'CASH' } });
  assert.equal(c.items.length, 1); assert.equal(c.items[0].service_id, null); assert.equal(c.items_summary, 'Laboratory work'); assert.equal(c.total, '8000.00'); assert.equal(c.bill.balance, '5000.00');
  const row = (await s.admin.get(`/doctors/${d.id}/lab-sheet?month=${today().slice(0, 7)}`)).rows[0]; assert.equal(row.particulars, 'Laboratory work'); assert.equal(row.teeth, '11, 12'); assert.equal(row.price, '8000.00');
  assert.equal((await s.admin.send('GET', `/cases/${c.id}/print`)).status, 200); assert.equal((await s.admin.get('/services?limit=100')).length, count); // nothing added to the price list
  // named later, and emptied again; other edits leave the work alone
  const e = await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, items: [{ unit_price: 100 }] }), at = `/cases/${e.id}/items/${e.items[0].id}`, edit = async (b: object) => { const r = await s.admin.send('PATCH', at, b); assert.equal(r.status, 200, JSON.stringify(r.body)); return (await s.admin.get(`/cases/${e.id}`)).items[0]; };
  assert.equal((await edit({ service_id: sv.id, particulars: null })).particulars, sv.service_name); const kept = await edit({ units: 3 }); assert.equal(kept.service_id, sv.id); assert.equal(kept.line_total, '300.00');
  const none = await edit({ service_id: '', particulars: null }); assert.equal(none.service_id, null); assert.equal(none.particulars, 'Laboratory work');
});

test('an order prints as its own slip, also with a full denture, typed teeth and many works', async () => {
  const [d, p, sv] = [await s.make.doctor(), await s.make.patient(), await s.make.service()], item = { service_id: sv.id, unit_price: 100 };
  const small = await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, items: [{ ...item, tooth_number: '11, 44', units: 2 }] });
  const big = await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, priority: 'URGENT', instructions: 'Shade A2. '.repeat(200), items: [{ ...item, tooth_number: 'Full mouth' }, { ...item, tooth_number: 'six unit bridge' }, item, { ...item, tooth_number: '31, 32', units: 1 }, { ...item, tooth_number: '18', units: 3, discount: 5 }, { ...item, tooth_number: 'full upper' }] });
  assert.deepEqual(big.items.map((i: any) => i.tooth_number), ['Full mouth', 'six unit bridge', null, '31, 32', '18', 'full upper']); // as entered
  await s.admin.post(`/cases/${small.id}/items`, { ...item, tooth_number: '21' }); assert.equal((await s.admin.get(`/cases/${small.id}`)).teeth, '11, 44, 21');
  for (const c of [small, big]) { const r = await s.admin.send('GET', `/cases/${c.id}/print`); assert.equal(r.status, 200); assert.equal(r.raw.subarray(0, 5).toString(), '%PDF-'); }
  assert.equal((await s.client().send('GET', `/cases/${small.id}/print`)).status, 401);
});

test('teeth are named by side and 1 to 8', () => {
  assert.equal(toothText('11, 44, 42'), 'Upper right 1 · Lower right 4, 2'); assert.equal(toothText('Full upper'), 'Full upper'); assert.equal(toothText(null), '');
  assert.equal(toothText('21, 22, 23, 24, 25, 26, 27, 28'), 'Upper left 1 to 8'); assert.equal(toothText('Full upper, 36'), 'Full upper · Lower left 6');
  assert.equal(nameTeeth(nameTeeth('Crown', '11'), '11'), 'Crown (Upper right 1)'); assert.equal(nameTeeth('Crown (tooth 11)', '11'), 'Crown (Upper right 1)'); assert.equal(plainText('Crown (tooth 11)', '11'), 'Crown');
});

/** Colours painted by a PDF, as pdfkit writes them: "r g b scn" after inflating each page. */
function colours(pdf: Buffer): { all: number; notGrey: string[] } {
  let all = 0; const notGrey: string[] = [];
  for (let at = 0; (at = pdf.indexOf('stream\n', at)) >= 0; at += 7) {
    if (pdf.subarray(at - 3, at).toString() === 'end') continue;
    let page = ''; try { page = inflateSync(pdf.subarray(at + 7, pdf.indexOf('endstream', at))).toString('latin1'); } catch { continue; }
    for (const [text, r, g, b] of page.matchAll(/(?:^|\s)([\d.]+) ([\d.]+) ([\d.]+) (?:scn|SCN|rg|RG)\s/g)) { all++; if (r !== g || g !== b) notGrey.push(text.trim()); }
  }
  return { all, notGrey };
}
test('everything printed is black and white', async () => {
  const [d, p, sv] = [await s.make.doctor(), await s.make.patient(), await s.make.service()], day = today();
  const c = await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, priority: 'URGENT', items: [{ service_id: sv.id, tooth_number: '11, 44', units: 2 }] });
  const inv = await s.admin.post(`/invoices/${(await s.admin.post('/invoices', { invoice_type: 'LAB', case_id: c.id })).id}/issue`), paid = await s.make.invoice('CLINIC', p.id, null, 700), part = await s.make.invoice('CLINIC', p.id, null, 900);
  const pay = await s.admin.post('/payments', { patient_id: p.id, amount: 800, payment_method: 'CASH', allocations: [{ invoice_id: paid.id, amount: 700 }, { invoice_id: part.id, amount: 100 }] });
  await s.admin.post('/employees', { full_name: 'Print Person', joining_date: '2024-01-01', basic_salary: 30000 });
  const emp = (await s.admin.get('/employees?search=Print'))[0], adv = await s.admin.post('/salary-advances', { employee_id: emp.id, amount: 500, payment_method: 'CASH' }), month = (await s.admin.get('/payroll/month')).period;
  const cat = (await s.admin.get('/expense-categories'))[0]; await s.admin.post('/expenses', { category_id: cat.id, description: 'Tea', amount: 50, payment_method: 'CASH' });
  for (const u of [...[inv, paid, part].map((i) => `/invoices/${i.id}/pdf`), `/invoices/${inv.id}/print`, '/invoices/print?format=list', '/invoices/print?format=invoices', `/payments/${pay.id}/receipt`, `/payments/${pay.id}/receipt?layout=THERMAL`, '/payments/print', '/cases/print', `/cases/${c.id}/print`,
    ...['full', 'profit-loss', 'doctor-ledger', 'cash-flow'].flatMap((n) => [`from=${day}&to=${day}`, `from=${day.slice(0, 4)}-01-01&to=${day.slice(0, 4)}-12-31`].map((q) => `/reports/export?report=${n}&format=pdf&${q}`)), '/reports/export?report=full&format=pdf&from=2001-01-01&to=2001-01-01', '/reports/export?report=doctor-ledger&format=pdf&each=true', `/reports/export?report=doctor-ledger&format=pdf&doctor_id=${d.id}`,
    '/expenses/print', `/doctors/${d.id}/statement`, `/patients/${p.id}/statement`, `/doctors/${d.id}/lab-sheet/pdf?month=${day.slice(0, 7)}`, '/lab-sheet/blank', '/salary-advances/print', `/salary-advances/${adv.id}/print`, `/payroll/periods/${month.id}/print`, `/payroll/periods/${month.id}/slips`, `/payroll/${month.records[0].id}/slip`, '/reports/export?report=revenue&format=pdf']) {
    const r = await s.admin.send('GET', u); assert.equal(r.status, 200, `${u} ${JSON.stringify(r.body)}`);
    const found = colours(r.raw); assert.ok(found.all > 0, `${u}: no colours read`); assert.deepEqual(found.notGrey, [], u);
  }
});

test('the dashboard adds up', async () => {
  const before = await s.admin.get('/reports/dashboard'), [d, p] = [await s.make.doctor(), await s.make.patient()], sv = await s.make.service();
  const c = await s.admin.post('/cases', { doctor_id: d.id, patient_id: p.id, items: [{ service_id: sv.id, units: 1, unit_price: 90000000 }] });
  const inv = await s.admin.post(`/invoices/${(await s.admin.post('/invoices', { invoice_type: 'LAB', case_id: c.id })).id}/issue`);
  await s.admin.post('/payments', { doctor_id: d.id, amount: 300, payment_method: 'CASH', allocations: [{ invoice_id: inv.id, amount: 300 }] });
  const cat = (await s.admin.get('/expense-categories'))[0]; await s.admin.post('/expenses', { category_id: cat.id, description: 'Gloves', amount: 120, payment_method: 'CASH' });
  const after = await s.admin.get('/reports/dashboard'), f = after.financial, b = before.financial, up = (k: string) => Number(f[k]) - Number(b[k]);
  assert.equal(up('collected_month'), 300); assert.equal(up('billed_month'), 90000000); assert.equal(up('lab_owed'), 89999700); assert.equal(up('expenses_month'), 120);
  assert.equal(Number(f.net_cash_month), Number(f.collected_month) - Number(f.expenses_month) - Number(f.salaries_month));
  const day = (x: any) => x.charts.collections.at(-1); assert.equal(Number(day(after).amount) - Number(day(before).amount), 300); assert.equal(Number(day(after).spent) - Number(day(before).spent), 120);
  assert.equal(after.recent.owing[0].id, d.id); assert.equal(Number(after.recent.owing[0].balance), 89999700);
  assert.deepEqual(after.recent.activity.slice(0, 4).map((a: any) => a.kind), ['EXPENSE', 'PAYMENT', 'INVOICE', 'CASE']);
});
