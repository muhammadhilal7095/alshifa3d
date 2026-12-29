import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { inWords } from '../src/common/money';
import { start, today } from './setup';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start('finance'); });
after(() => s.stop());
const pay = (b: any, key?: string) => s.admin.post('/payments', { payment_method: 'CASH', ...b }, key);
const balance = async (id: string) => (await s.admin.get(`/invoices/${id}`)).balance;

test('invoice totals are calculated by the server (blueprint example: 16,000 - 1,000 = 15,000)', async () => {
  const [p, d, sv] = [await s.make.patient(), await s.make.doctor(), await s.make.service()];
  const i = await s.admin.post('/invoices', { invoice_type: 'LAB', patient_id: p.id, doctor_id: d.id, items: [{ service_id: sv.id, quantity: 2, unit_price: 8000 }], discount_amount: 1000, total_amount: 1 });
  assert.equal(i.subtotal, '16000.00'); assert.equal(i.total_amount, '15000.00');
  assert.equal(i.status, 'DRAFT'); assert.equal(i.invoice_number, null); assert.equal(i.balance, '0.00');
  assert.equal((await s.admin.get(`/doctors/${d.id}/ledger`)).closing_balance, '0.00');
  const issued = await s.admin.post(`/invoices/${i.id}/issue`);
  assert.match(issued.invoice_number, /^INV-\d{5}$/); assert.equal(issued.balance, '15000.00');
  // Later price changes do not touch it.
  await s.admin.patch(`/services/${sv.id}`, { default_unit_price: 9999 });
  assert.equal((await s.admin.get(`/invoices/${i.id}`)).items[0].unit_price, '8000.00');
  assert.equal((await s.admin.fail('PATCH', `/invoices/${i.id}`, { notes: 'x' })).status, 409);
});

test('fractional quantities round to the paisa', async () => {
  const p = await s.make.patient();
  const i = await s.admin.post('/invoices', { invoice_type: 'CLINIC', patient_id: p.id, items: [{ description: 'a', quantity: '0.33', unit_price: '0.05' }, { description: 'b', quantity: '1.5', unit_price: '333.33' }] });
  assert.equal(i.items[0].line_total, '0.02'); assert.equal(i.items[1].line_total, '500.00'); assert.equal(i.total_amount, '500.02');
});

test('30,000 paid as 10,000 + 5,000 + 15,000 ends PAID with zero balance', async () => {
  const [p, d] = [await s.make.patient(), await s.make.doctor()];
  const i = await s.make.invoice('LAB', p.id, d.id, 30000);
  const steps: [number, string, string][] = [[10000, '20000.00', 'PARTIAL'], [5000, '15000.00', 'PARTIAL'], [15000, '0.00', 'PAID']];
  for (const [amount, left, status] of steps) {
    await pay({ amount, allocations: [{ invoice_id: i.id, amount }] });
    const now = await s.admin.get(`/invoices/${i.id}`);
    assert.equal(now.balance, left); assert.equal(now.status, status); assert.equal(now.total_amount, '30000.00');
  }
  const l = await s.admin.get(`/doctors/${d.id}/ledger`);
  assert.equal(l.total_debit, '30000.00'); assert.equal(l.total_credit, '30000.00'); assert.equal(l.closing_balance, '0.00');
  assert.deepEqual(l.entries.map((e: any) => e.balance), ['30000.00', '20000.00', '15000.00', '0.00']);
});

test('one payment settles two invoices; another payer\'s invoice is rejected', async () => {
  const [p, d, d2] = [await s.make.patient(), await s.make.doctor(), await s.make.doctor()];
  const [a, b, other] = [await s.make.invoice('LAB', p.id, d.id, 12000), await s.make.invoice('LAB', p.id, d.id, 8000), await s.make.invoice('LAB', p.id, d2.id, 500)];
  const r = await pay({ amount: 20000, allocations: [{ invoice_id: a.id, amount: 12000 }, { invoice_id: b.id, amount: 8000 }] });
  assert.equal(r.allocations.length, 2); assert.equal(r.unallocated_amount, '0.00');
  assert.equal(await balance(a.id), '0.00'); assert.equal(await balance(b.id), '0.00');
  assert.equal((await s.admin.fail('POST', '/payments', { amount: 500, payment_method: 'CASH', doctor_id: d.id, allocations: [{ invoice_id: other.id, amount: 500 }] })).status, 422);
});

test('over-allocation is refused and nothing is saved', async () => {
  const p = await s.make.patient(), i = await s.make.invoice('CLINIC', p.id, null, 1000);
  for (const b of [{ amount: 1500, allocations: [{ invoice_id: i.id, amount: 1500 }] }, { amount: 500, allocations: [{ invoice_id: i.id, amount: 600 }] }, { amount: 0, allocations: [] }, { amount: -5, allocations: [] }])
    assert.ok((await s.admin.fail('POST', '/payments', { payment_method: 'CASH', patient_id: p.id, ...b })).status < 500);
  assert.equal((await s.admin.get(`/patients/${p.id}/payments`)).length, 0); assert.equal(await balance(i.id), '1000.00');
});

test('double-clicks and retries create one payment; reusing a key for something else is refused', async () => {
  const p = await s.make.patient(), i = await s.make.invoice('CLINIC', p.id, null, 1000), key = randomUUID();
  const b = { amount: 400, allocations: [{ invoice_id: i.id, amount: 400 }] };
  const all = await Promise.all(Array.from({ length: 6 }, () => pay(b, key)));
  assert.equal(new Set(all.map((x) => x.id)).size, 1); assert.equal(await balance(i.id), '600.00');
  const r = await s.admin.send('POST', '/payments', { ...b, amount: 500, payment_method: 'CASH' }, { 'idempotency-key': key });
  assert.equal(r.status, 409);
  assert.equal((await s.admin.send('POST', '/payments', { ...b, payment_method: 'CASH' })).status, 400);
});

test('two cashiers paying the same invoice at once cannot over-collect', async () => {
  const p = await s.make.patient(), i = await s.make.invoice('CLINIC', p.id, null, 1000);
  const rs = await Promise.all(Array.from({ length: 8 }, () => s.admin.send('POST', '/payments', { amount: 300, payment_method: 'CASH', allocations: [{ invoice_id: i.id, amount: 300 }] }, { 'idempotency-key': randomUUID() })));
  assert.equal(rs.filter((r) => r.status === 201).length, 3); assert.ok(rs.every((r) => [201, 422].includes(r.status)));
  assert.equal(await balance(i.id), '100.00');
  assert.equal((await s.admin.get(`/patients/${p.id}/ledger`)).closing_balance, '100.00');
});

test('simultaneous issue gives one number each, with no duplicates or gaps', async () => {
  const p = await s.make.patient();
  const drafts = await Promise.all(Array.from({ length: 10 }, () => s.admin.post('/invoices', { invoice_type: 'CLINIC', patient_id: p.id, items: [{ description: 'x', unit_price: 10 }] })));
  const rs = await Promise.all(drafts.flatMap((d) => [s.admin.send('POST', `/invoices/${d.id}/issue`), s.admin.send('POST', `/invoices/${d.id}/issue`)]));
  const nums = rs.filter((r) => r.status === 200).map((r) => Number(r.data.invoice_number.slice(4))).sort((a, b) => a - b);
  assert.equal(nums.length, 10); assert.equal(nums[9] - nums[0], 9);
  assert.equal((await s.admin.get(`/patients/${p.id}/ledger`)).closing_balance, '100.00');
});

test('advance money: oldest invoices first, then allocate the rest later', async () => {
  const p = await s.make.patient();
  const a = await s.make.invoice('CLINIC', p.id, null, 700);
  const r = await pay({ amount: 1000, patient_id: p.id, auto_allocate: true });
  assert.equal(r.unallocated_amount, '300.00'); assert.equal(await balance(a.id), '0.00');
  assert.equal((await s.admin.get(`/patients/${p.id}/ledger`)).closing_balance, '-300.00');
  const b = await s.make.invoice('CLINIC', p.id, null, 500);
  assert.equal((await s.admin.fail('POST', `/payments/${r.id}/allocate`, { allocations: [{ invoice_id: b.id, amount: 400 }] })).status, 422);
  const after = await s.admin.post(`/payments/${r.id}/allocate`, { allocations: [{ invoice_id: b.id, amount: 300 }] });
  assert.equal(after.unallocated_amount, '0.00'); assert.equal(await balance(b.id), '200.00');
  assert.equal((await s.admin.get(`/patients/${p.id}/ledger`)).closing_balance, '200.00');
});

test('refund, credit note and void keep the invoice, payment and ledger in step', async () => {
  const p = await s.make.patient(), i = await s.make.invoice('CLINIC', p.id, null, 1000);
  const r = await pay({ amount: 1000, allocations: [{ invoice_id: i.id, amount: 1000 }] });
  assert.equal((await s.admin.fail('POST', `/invoices/${i.id}/void`, { reason: 'x' })).status, 422);
  assert.equal((await s.admin.fail('POST', `/invoices/${i.id}/credit-notes`, { amount: 100, reason: 'x' })).status, 422);
  assert.equal((await s.admin.fail('POST', `/payments/${r.id}/refund`, { amount: 1000.01, refund_method: 'CASH', reason: 'x' })).status, 422);
  let pm = await s.admin.post(`/payments/${r.id}/refund`, { amount: 400, refund_method: 'CASH', reason: 'Overcharged' });
  assert.equal(pm.status, 'PARTIALLY_REFUNDED'); assert.equal(pm.allocated_amount, '600.00');
  assert.equal(await balance(i.id), '400.00');
  const c = await s.admin.post(`/invoices/${i.id}/credit-notes`, { amount: 400, reason: 'Overcharged' });
  assert.equal(c.status, 'PAID'); assert.equal(c.balance, '0.00');
  assert.equal((await s.admin.get(`/patients/${p.id}/ledger`)).closing_balance, '0.00');
  pm = await s.admin.post(`/payments/${r.id}/refund`, { amount: 600, refund_method: 'CASH', reason: 'Cancelled' });
  assert.equal(pm.status, 'REFUNDED');
  const v = await s.admin.post(`/invoices/${i.id}/void`, { reason: 'Cancelled' });
  assert.equal(v.status, 'VOID'); assert.equal(v.balance, '0.00');
  assert.equal((await s.admin.get(`/patients/${p.id}/ledger`)).closing_balance, '0.00');
});

test('the database itself blocks tampering with posted records', async () => {
  const p = await s.make.patient(), i = await s.make.invoice('CLINIC', p.id, null, 100);
  const r = await pay({ amount: 50, allocations: [{ invoice_id: i.id, amount: 50 }] });
  for (const sql of [
    `UPDATE ledger_entries SET debit=1 WHERE reference_id='${i.id}'`, `DELETE FROM ledger_entries WHERE reference_id='${i.id}'`, `UPDATE invoices SET discount_amount=10,total_amount=90 WHERE id='${i.id}'`,
    `DELETE FROM invoices WHERE id='${i.id}'`, `UPDATE invoice_items SET unit_price=1,line_total=1 WHERE invoice_id='${i.id}'`, `UPDATE payments SET amount=1 WHERE id='${r.id}'`,
    `INSERT INTO payment_allocations(payment_id,invoice_id,allocated_amount) VALUES ('${r.id}','${i.id}',50)`, `INSERT INTO credit_notes(credit_note_number,invoice_id,amount,reason) VALUES ('X','${i.id}',51,'x')`, 'DELETE FROM activity_logs',
  ]) await assert.rejects(s.db.many(sql), Error, sql);
});

test('opening balance carries forward from the previous period', async () => {
  const [p, d] = [await s.make.patient(), await s.make.doctor()];
  const mk = async (date: string, amt: number) => { const i = await s.admin.post('/invoices', { invoice_type: 'LAB', patient_id: p.id, doctor_id: d.id, invoice_date: date, items: [{ description: 'w', unit_price: amt }] }); return s.admin.post(`/invoices/${i.id}/issue`); };
  const jan = await mk('2026-01-10', 5000); await mk('2026-02-10', 3000);
  await pay({ amount: 2000, payment_date: '2026-01-20', allocations: [{ invoice_id: jan.id, amount: 2000 }] });
  const l = await s.admin.get(`/doctors/${d.id}/ledger?from=2026-02-01&to=2026-02-28`);
  assert.equal(l.opening_balance, '3000.00'); assert.equal(l.closing_balance, '6000.00'); assert.equal(l.entries.length, 1);
});

test('the quick balances equal the full count, and only open invoices are owed', async () => {
  const { allocatedOf, balanceOf, creditedOn, isOpen, openBalance, paidOn, refundedOf, unallocatedOf } = await import('../src/common/balances.js');
  const inv = await s.db.many(`SELECT i.status, b.paid_amount a1, ${paidOn()} a2, b.credited_amount b1, ${creditedOn()} b2, b.balance c1, ${balanceOf()} c2, CASE WHEN ${isOpen()} THEN ${openBalance()} ELSE 0 END c3 FROM invoices i JOIN v_invoice_balances b ON b.invoice_id=i.id`);
  assert.ok(inv.length > 5); for (const x of inv) { assert.equal(x.a1, x.a2); assert.equal(x.b1, x.b2); assert.equal(x.c1, x.c2); assert.equal(Number(x.c1), Number(x.c3)); assert.equal(Number(x.c1) > 0, ['ISSUED', 'PARTIAL'].includes(x.status)); }
  const pay = await s.db.many(`SELECT b.allocated_amount a1, ${allocatedOf()} a2, b.refunded_amount b1, ${refundedOf()} b2, b.unallocated_amount c1, ${unallocatedOf()} c2 FROM payments p JOIN v_payment_balances b ON b.payment_id=p.id`);
  assert.ok(pay.length > 3); for (const x of pay) { assert.equal(x.a1, x.a2); assert.equal(x.b1, x.b2); assert.equal(x.c1, x.c2); }
  const held = (await s.db.one('SELECT COALESCE(sum(unallocated_amount),0) n FROM v_payment_balances'))!.n; assert.equal(Number((await s.admin.get('/reports/dashboard')).financial.advances_held), Number(held));
  const top = await s.admin.get('/invoices/outstanding?sortBy=balance&sortOrder=desc'); assert.ok(top.every((x: any, i: number) => !i || Number(top[i - 1].balance) >= Number(x.balance)));
});
test('every ledger agrees with its invoices and unapplied advances', async () => {
  const bad = await s.db.many(`
    SELECT x.id FROM (SELECT id,'DOCTOR' t FROM doctors UNION ALL SELECT id,'PATIENT' FROM patients) x
    WHERE (SELECT COALESCE(sum(debit-credit),0) FROM ledger_entries l WHERE CASE x.t WHEN 'DOCTOR' THEN l.doctor_id ELSE l.patient_id END = x.id)
      <> (SELECT COALESCE(sum(b.balance),0) FROM invoices i JOIN v_invoice_balances b ON b.invoice_id=i.id WHERE CASE x.t WHEN 'DOCTOR' THEN i.invoice_type='LAB' AND i.doctor_id=x.id ELSE i.invoice_type='CLINIC' AND i.patient_id=x.id END)
       - (SELECT COALESCE(sum(b.unallocated_amount),0) FROM payments p JOIN v_payment_balances b ON b.payment_id=p.id WHERE CASE x.t WHEN 'DOCTOR' THEN p.doctor_id ELSE p.patient_id END = x.id)`);
  assert.deepEqual(bad, []);
});

test('PDFs: invoice in both layouts, receipt and statement', async () => {
  const [p, d] = [await s.make.patient(), await s.make.doctor()];
  const i = await s.make.invoice('LAB', p.id, d.id, 1500), r = await pay({ amount: 500, allocations: [{ invoice_id: i.id, amount: 500 }] });
  for (const u of [`/invoices/${i.id}/pdf`, `/invoices/${i.id}/print?layout=THERMAL`, `/payments/${r.id}/receipt`, `/payments/${r.id}/receipt?layout=THERMAL`, `/doctors/${d.id}/statement`, `/patients/${p.id}/statement`]) {
    const f = await s.admin.send('GET', u);
    assert.equal(f.status, 200, u); assert.equal(f.raw.subarray(0, 5).toString(), '%PDF-', u);
  }
  assert.ok((await s.admin.get(`/documents/history?record_id=${i.id}`)).length === 2);
  assert.equal(r.payment_date, today());
});

test('printing by filter: one list, or every matching invoice in one file', async () => {
  const [p, d, d2] = [await s.make.patient(), await s.make.doctor(), await s.make.doctor()];
  const mine = [await s.make.invoice('LAB', p.id, d.id, 7000), await s.make.invoice('LAB', p.id, d.id, 3000)]; await s.make.invoice('LAB', p.id, d2.id, 999);
  await pay({ amount: 7000, allocations: [{ invoice_id: mine[0].id, amount: 7000 }] });
  const pages = async (u: string) => { const r = await s.admin.send('GET', u), b = r.raw; assert.equal(r.status, 200, u); assert.equal(b.subarray(0, 4).toString(), '%PDF'); return b.toString('latin1').match(/\/Type \/Page\b/g)!.length; };
  const t = today(), of = `doctor_id=${d.id}`;
  assert.equal(await pages(`/invoices/print?format=invoices&${of}`), 2);
  assert.equal(await pages(`/invoices/print?format=invoices&${of}&status=PAID`), 1);
  assert.equal(await pages(`/invoices/print?format=invoices&${of}&status=ISSUED,PARTIAL&from=${t}&to=${t}`), 1);
  assert.equal(await pages(`/invoices/print?format=invoices&${of}&view=outstanding`), 1);
  assert.equal(await pages(`/invoices/print?format=list&${of}`), 1);
  assert.equal((await s.admin.get(`/invoices/outstanding?${of}`)).length, 1);
  assert.equal((await s.admin.fail('GET', `/invoices/print?format=list&${of}&to=2001-01-01`)).status, 422);
});

test('amounts in words, as printed on invoices', () => {
  for (const [n, t] of [['0.00', 'zero'], ['19.00', 'nineteen'], ['45.00', 'forty-five'], ['7003.00', 'seven thousand three'], ['38703.00', 'thirty-eight thousand seven hundred and three'], ['1284000.00', 'twelve lakh eighty-four thousand'], ['25000000.00', 'two crore fifty lakh'], ['12.50', 'twelve and fifty paisa']]) assert.equal(inWords(n), `Rupees ${t} only`);
});

test('registering a patient can take money, saved together and only once', async () => {
  const body = { full_name: 'Desk Patient', phone: '0300 7654321', payment: { amount: 1500, payment_method: 'CASH' } }, count = async () => (await s.admin.get('/patients?search=Desk')).length;
  const p = await s.admin.post('/patients', body, 'desk-1'), again = await s.admin.post('/patients', body, 'desk-1');
  assert.equal(again.id, p.id); assert.equal(await count(), 1); assert.equal(p.payment.amount, '1500.00');
  const [pay] = await s.admin.get(`/payments?patient_id=${p.id}`); assert.equal(pay.unallocated_amount, '1500.00'); assert.equal(pay.payer_name, 'Desk Patient');
  assert.equal((await s.admin.send('GET', `/payments/${pay.id}/receipt`)).status, 200);
  const i = await s.make.invoice('CLINIC', p.id, null, 2000); await s.admin.post(`/payments/${pay.id}/allocate`, { allocations: [{ invoice_id: i.id, amount: 1500 }] }); assert.equal((await s.admin.get(`/invoices/${i.id}`)).balance, '500.00');
  // a refused payment registers nobody
  for (const [payment, status] of [[{ amount: 0, payment_method: 'CASH' }, 400], [{ amount: 5, payment_method: 'SHELLS' }, 422]] as const) assert.equal((await s.admin.fail('POST', '/patients', { full_name: 'Desk Two', payment })).status, status);
  assert.equal((await s.admin.send('POST', '/patients', { full_name: 'Desk Two', payment: { amount: 5, payment_method: 'CASH' } })).status, 400);
  assert.equal(await count(), 1);
  const lab = await s.makeUser('Laboratory Staff', 'labdesk'); assert.equal((await lab.fail('POST', '/patients', { full_name: 'Desk Two', payment: { amount: 5, payment_method: 'CASH' } })).status, 403);
  assert.equal((await lab.send('POST', '/patients', { full_name: 'Desk Three' })).status, 201);
});
