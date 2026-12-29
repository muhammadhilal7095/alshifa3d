import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { start, today } from './setup';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start('payroll'); });
after(() => s.stop());
const month = today().slice(0, 7), first = `${month}-01`;

test('payroll: advance recovered, net correct, part payments, frozen once paid', async () => {
  const e = await s.admin.post('/employees', { full_name: 'Bilal', designation: 'Technician', joining_date: '2026-01-01', basic_salary: 40000 });
  assert.equal(e.employee_code, 'AS0001');
  await s.admin.post(`/employees/${e.id}/salary`, { basic_salary: 50000, effective_from: first });
  await s.admin.post('/salary-advances', { employee_id: e.id, amount: 8000, payment_method: 'CASH', advance_date: first });
  // Adding the employee opened this month and put them in it; the new salary and the advance followed.
  const p = (await s.admin.get('/payroll/month')).period;
  assert.equal((await s.admin.fail('POST', '/payroll/periods', { period_name: 'Again', start_date: first, end_date: today() })).status, 409);
  const [r] = (await s.admin.post(`/payroll/periods/${p.id}/generate`)).records;
  assert.equal(r.basic_salary, '50000.00'); assert.equal(r.advance_deduction, '8000.00'); assert.equal(r.net_salary, '42000.00');
  const ed = await s.admin.patch(`/payroll/${r.id}`, { allowances: 3000, bonus: 2000, deductions: 1000, advance_deduction: 5000 });
  assert.equal(ed.net_salary, '49000.00');
  assert.equal((await s.admin.fail('PATCH', `/payroll/${r.id}`, { advance_deduction: 9000 })).status, 422);
  assert.equal((await s.admin.fail('POST', `/payroll/${p.id}/approve`)).status, 404);
  assert.equal((await s.admin.fail('POST', `/payroll/${r.id}/adjustments`, { amount: 5, reason: 'x' })).status, 422);
  assert.equal((await s.admin.get(`/employees/${e.id}`)).advance_balance, '8000.00');
  const key = randomUUID();
  await s.admin.post(`/payroll/${r.id}/payments`, { amount: 20000, payment_method: 'CASH' }, key);
  const emp = await s.admin.get(`/employees/${e.id}`);
  assert.equal(emp.advance_balance, '3000.00');
  assert.equal((await s.admin.fail('PATCH', `/payroll/${r.id}`, { bonus: 1 })).status, 409);
  await assert.rejects(s.db.many('UPDATE salary_records SET bonus=0 WHERE id=$1', [r.id]));
  let x = await s.admin.post(`/payroll/${r.id}/payments`, { amount: 20000, payment_method: 'CASH' }, key);
  assert.equal(x.payment_status, 'PARTIAL'); assert.equal(x.balance, '29000.00');
  await s.admin.post(`/payroll/${r.id}/adjustments`, { amount: -1000, reason: 'Late' });
  assert.equal((await s.admin.fail('POST', `/payroll/${r.id}/payments`, { amount: 29000, payment_method: 'CASH' })).status, 422);
  x = await s.admin.post(`/payroll/${r.id}/payments`, { amount: 28000, payment_method: 'BANK_TRANSFER' });
  assert.equal(x.payment_status, 'PAID'); assert.equal(x.payments.length, 2);
  assert.equal((await s.admin.send('GET', `/payroll/${r.id}/slip`)).raw.subarray(0, 5).toString(), '%PDF-');
});

test('expenses: count when saved, can be corrected, and voiding reverses them', async () => {
  const cat = (await s.admin.get('/expense-categories')).find((c: any) => c.name === 'Rent');
  const mk = (x = {}) => s.admin.post('/expenses', { category_id: cat.id, description: 'Rent', amount: 15000, payment_method: 'CASH', ...x });
  const total = async () => (await s.admin.get('/reports/expenses')).totals.amount;
  const a = await mk(), b = await mk({ amount: 500 });
  assert.equal(await total(), '15500.00');
  const fixed = await s.admin.patch(`/expenses/${b.id}`, { amount: 700 });
  assert.equal(fixed.amount, '700.00'); assert.equal(fixed.expense_number, b.expense_number); assert.equal(await total(), '15700.00');
  const log = (await s.admin.get('/audit-logs?module=expenses')).find((l: any) => l.action === 'UPDATE'); assert.equal(log.old_values.amount, '500.00');
  await s.admin.post(`/expenses/${b.id}/void`, { reason: 'Entered twice' });
  assert.equal((await s.admin.fail('PATCH', `/expenses/${b.id}`, { amount: 1 })).status, 409);
  assert.equal(await total(), '15000.00');
});

test('dashboard, reports and exports all give the same figures', async () => {
  const [p, d] = [await s.make.patient(), await s.make.doctor()];
  const lab = await s.make.invoice('LAB', p.id, d.id, 30000); await s.make.invoice('CLINIC', p.id, null, 5000);
  const draft = await s.admin.post('/invoices', { invoice_type: 'CLINIC', patient_id: p.id, items: [{ description: 'x', unit_price: 999 }] });
  assert.equal(draft.status, 'DRAFT');
  const pay = await s.admin.post('/payments', { amount: 10000, payment_method: 'CASH', allocations: [{ invoice_id: lab.id, amount: 10000 }] });
  await s.admin.post(`/payments/${pay.id}/refund`, { amount: 1000, refund_method: 'CASH', reason: 'x' });
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  const rep = (n: string, q = '') => s.admin.get(`/reports/${n}${q}`);
  const [dash, rev, labRev, col, out, cash, pl] = await Promise.all([rep('dashboard'), rep('revenue'), rep('revenue', '?department=LAB'), rep('collections'), rep('outstanding'), rep('cash-flow'), rep('profit-loss', `?from=${first}&to=${end}`)]);
  assert.equal(rev.totals.net, '35000.00'); assert.equal(labRev.totals.net, '30000.00');
  assert.equal(col.totals.received, '10000.00'); assert.equal(col.totals.refunded, '1000.00');
  assert.equal(dash.financial.collected_today, '9000.00'); assert.equal(dash.financial.collected_month, '9000.00');
  assert.equal(out.totals.balance, '26000.00'); assert.equal(dash.financial.outstanding, '26000.00');
  // 10,000 in - 1,000 refund - 15,000 expense - 48,000 salary - 8,000 advance
  assert.equal(cash.totals.net, '-62000.00'); assert.equal(dash.financial.net_cash_month, '-62000.00');
  // 35,000 revenue - 15,000 rent - payroll cost (50,000 + 3,000 + 2,000 - 1,000 - 1,000 adjustment)
  assert.equal(pl.totals.amount, '-33000.00');
  assert.equal(dash.charts.collections.length, 30); assert.equal(dash.charts.revenue.length, 12);
  assert.equal(Number(dash.charts.revenue[11].lab), 30000);
  assert.equal((await rep('doctor-ledger')).totals.closing, '21000.00'); assert.equal((await rep('patient-ledger')).totals.closing, '5000.00');

  const csv = (await s.admin.send('GET', '/reports/export?report=revenue&format=csv')).raw.toString();
  assert.match(csv, /Total,5000\.00,30000\.00,0\.00,35000\.00/);
  const names = ['revenue', 'collections', 'outstanding', 'doctor-ledger', 'patient-ledger', 'cases', 'treatments', 'appointments', 'payroll', 'expenses', 'cash-flow', 'profit-loss'];
  for (const n of names) for (const [f, magic] of [['xlsx', 'PK'], ['pdf', '%PDF']]) {
    const r = await s.admin.send('GET', `/reports/export?report=${n}&format=${f}`);
    assert.equal(r.status, 200, `${n} ${f}: ${JSON.stringify(r.body)}`); assert.ok(r.raw.toString('latin1').startsWith(magic), `${n} ${f}`);
  }
  assert.equal((await s.admin.fail('GET', '/reports/constructor')).status, 400);

  // The full report repeats the same figures, for a day, a month and a year.
  const year = month.slice(0, 4), item = (r: any, sec: string, i: string) => r.sections.find((x: any) => x.title === sec)?.rows.find((x: any) => x.item.startsWith(i))?.amount;
  const full = await rep('full', `?from=${first}&to=${end}`), whole = await rep('full', `?from=${year}-01-01&to=${year}-12-31`), one = await rep('full', `?from=${today()}&to=${today()}`);
  assert.deepEqual([one.title, full.title, whole.title, whole.period], ['Daily report', 'Monthly report', 'Yearly report', `Year ${year}`]);
  assert.equal(item(full, 'Summary', 'Work billed (2 invoices)'), '35000.00'); assert.equal(item(full, 'Summary', 'Money received'), '9000.00'); assert.equal(item(full, 'Summary', 'Money left'), cash.totals.net);
  assert.equal(item(full, 'Summary', 'Doctors still owe'), '21000.00'); assert.equal(item(full, 'Summary', 'Patients still owe'), '5000.00');
  assert.deepEqual(full.sections.find((x: any) => x.title === 'Profit and loss').totals, pl.totals);
  assert.equal(full.sections.find((x: any) => x.title === 'Doctors').totals.closing, '21000.00');
  assert.ok(full.sections.some((x: any) => x.title === 'Salaries')); assert.ok(!whole.sections.some((x: any) => x.title === 'Expenses'));
  const yearly = await rep('cash-flow', `?from=${year}-01-01&to=${year}-12-31`);
  assert.ok(yearly.rows.length <= 12); assert.match(yearly.rows.at(-1).date, new RegExp(`^[A-Z][a-z]+ ${year}$`));
  const acc = await rep('doctor-ledger', `?doctor_id=${d.id}`); assert.equal(acc.totals.balance, '21000.00'); assert.ok(acc.rows.some((x: any) => x.description.includes(p.full_name)));
  assert.equal((await s.admin.fail('GET', '/reports/export?report=full&format=xlsx')).status, 400);
  assert.equal((await s.admin.fail('GET', '/reports/export?report=doctor-ledger&format=pdf&each=true&from=2001-01-01&to=2001-01-31')).status, 400);
  // Someone without the salary permission gets the full report without each person's salary, whatever they ask for.
  const role = await s.admin.post('/roles', { name: 'Figures only' }); await s.admin.put(`/roles/${role.id}/permissions`, { permissions: ['reports.financial'] });
  const acct = await s.makeUser('Figures only', 'figures'), theirs = await acct.get(`/reports/full?from=${first}&to=${end}&salaries=yes`);
  assert.ok(!theirs.sections.some((x: any) => x.title === 'Salaries'));
});

test('document numbering is configurable but cannot repeat', async () => {
  const cfg = await s.admin.get('/settings/invoice');
  const inv = cfg.sequences.find((x: any) => x.document_type === 'INVOICE');
  assert.equal((await s.admin.fail('PATCH', '/settings/invoice', { sequences: [{ ...inv, next_number: 1 }] })).status, 422);
  await s.admin.patch('/settings/invoice', { sequences: [{ ...inv, prefix: 'ASD', financial_year: '2026-27', next_number: 1 }] });
  const p = await s.make.patient();
  assert.equal((await s.make.invoice('CLINIC', p.id, null, 10)).invoice_number, 'ASD-2026-27-00001');
});

test('daily expenses: totals per day, without void ones', async () => {
  const cat = (await s.admin.get('/expense-categories')).find((c: any) => c.name === 'Transport');
  const mk = (expense_date: string, amount: number) => s.admin.post('/expenses', { category_id: cat.id, description: 'Courier', amount, payment_method: 'CASH', expense_date });
  await mk('2025-03-31', 100); await mk('2025-03-31', 250.5); const c = await mk('2025-03-31', 999); await mk('2025-03-01', 40); await mk('2025-04-01', 7);
  await s.admin.post(`/expenses/${c.id}/void`, { reason: 'Mistake' });
  assert.deepEqual(await s.admin.get('/expenses/daily?month=2025-03'), [
    { date: '2025-03-31', count: 2, total: '350.50' }, { date: '2025-03-01', count: 1, total: '40.00' }]);
  const [top, ...others] = await s.admin.get('/expenses/by-category?month=2025-03'); assert.equal(top.name, 'Transport'); assert.equal(top.total, '390.50'); assert.equal(others.length, 0);
  assert.equal((await s.admin.fail('GET', '/expenses/daily?month=2025-13')).status, 400);
});

test('monthly salary: one step to prepare, salary date carried on, pay everyone, printed sheet', async () => {
  const mk = (full_name: string, basic_salary: number, joining_date = '2024-01-01') => s.admin.post('/employees', { full_name, basic_salary, joining_date });
  const [a, b] = [await mk('Month A', 30000), await mk('Month B', 20000)]; await mk('Joined later', 10000, '2025-03-01');
  assert.equal((await s.admin.fail('POST', '/payroll/months', { month: '2023-01' })).status, 422);
  assert.equal((await s.admin.fail('POST', '/payroll/months', { month: '2999-01' })).status, 422);
  let m = await s.admin.get('/payroll/month?month=2025-01');
  assert.equal(m.name, 'January 2025'); assert.equal(m.pay_date, '2025-01-31'); assert.equal(m.employees, 2); assert.equal(m.period, null);
  assert.equal((await s.admin.fail('POST', '/payroll/months', { month: '2025-01', pay_date: '2024-12-31' })).status, 422);
  const p = await s.admin.post('/payroll/months', { month: '2025-01', pay_date: '2025-02-05' });
  assert.equal(p.records.length, 2); assert.equal(p.missing, 0); assert.equal(p.end_date, '2025-01-31'); assert.equal(p.pay_date, '2025-02-05');
  assert.equal((await s.admin.fail('POST', '/payroll/months', { month: '2025-01' })).status, 409);
  m = await s.admin.get('/payroll/month?month=2025-02'); assert.equal(m.pay_date, '2025-03-05');
  assert.equal((await s.admin.get('/payroll/month?month=2025-01')).period.id, p.id);
  assert.equal((await s.admin.patch(`/payroll/periods/${p.id}`, { pay_date: '2025-01-31' })).pay_date, '2025-01-31');
  assert.equal((await s.admin.get('/payroll/month?month=2025-02')).pay_date, '2025-02-28');
  assert.equal((await s.admin.fail('PATCH', `/payroll/periods/${p.id}`, { pay_date: '2024-12-01' })).status, 422);
  const all = `/payroll/periods/${p.id}/pay-all`, cash = { payment_method: 'CASH', payment_date: '2025-02-05' };
  const ra = p.records.find((r: any) => r.employee_id === a.id); await s.admin.post(`/payroll/${ra.id}/payments`, { amount: 10000, ...cash });
  assert.equal((await s.admin.fail('DELETE', `/payroll/periods/${p.id}`)).status, 422);
  const rb = p.records.find((r: any) => r.employee_id === b.id); await s.admin.patch(`/payroll/${rb.id}`, { bonus: 500 });
  const key = randomUUID(); await s.admin.post(all, cash, key); const done = await s.admin.post(all, cash, key);
  for (const r of done.records) { assert.equal(r.balance, '0.00'); assert.equal(r.payment_status, 'PAID'); assert.equal(r.paid_on, '2025-02-05'); }
  assert.deepEqual((await s.admin.get(`/payroll/${ra.id}`)).payments.map((x: any) => x.amount), ['10000.00', '20000.00']);
  assert.equal((await s.admin.fail('POST', all, cash)).status, 422);
  for (const x of ['print', 'slips']) assert.equal((await s.admin.send('GET', `/payroll/periods/${p.id}/${x}`)).raw.subarray(0, 5).toString(), '%PDF-');
  const draft = await s.admin.post('/payroll/months', { month: '2025-02' });
  await s.admin.send('DELETE', `/payroll/periods/${draft.id}`); assert.equal((await s.admin.get('/payroll/month?month=2025-02')).period, null);
  assert.ok(b.id); assert.equal((await s.admin.fail('GET', '/payroll/month?month=2025-13')).status, 400);
});

test('advance salary: monthly cuts, start month, money handed back, delete, cash report', async () => {
  const e = await s.admin.post('/employees', { full_name: 'Adv', basic_salary: 40000, joining_date: '2025-04-01' });
  await s.db.many('DELETE FROM salary_records WHERE employee_id=$1', [e.id]); // only the 2025 months below, not the current one
  const give = (x: any) => s.admin.post('/salary-advances', { employee_id: e.id, payment_method: 'CASH', ...x }), mine = (p: any) => p.records.find((r: any) => r.employee_id === e.id), net = async () => Number((await s.admin.get('/reports/cash-flow?from=2025-04-01&to=2025-06-30')).totals.net);
  const start = await net();
  assert.equal((await s.admin.fail('POST', '/salary-advances', { employee_id: e.id, payment_method: 'CASH', amount: 100, monthly_deduction: 101 })).status, 422);
  const a = await give({ amount: 10000, monthly_deduction: 3000, advance_date: '2025-04-10' }), later = await give({ amount: 5000, advance_date: '2025-04-12', deduct_from: '2025-05-20' });
  assert.match(a.advance_number, /^ADV-\d{5}$/); assert.equal(a.deduct_from, '2025-04-01'); assert.equal(later.deduct_from, '2025-05-01');
  const apr = await s.admin.post('/payroll/months', { month: '2025-04' }); assert.equal(mine(apr).advance_deduction, '3000.00');
  // Given while April is being prepared: it joins the draft, and leaves it again when deleted.
  const wrong = await give({ amount: 700, advance_date: '2025-04-20' }), april = async () => mine(await s.admin.get(`/payroll/periods/${apr.id}`));
  assert.equal((await april()).advance_deduction, '3700.00'); assert.equal((await april()).net_salary, '36300.00');
  await s.admin.send('DELETE', `/salary-advances/${wrong.id}`); assert.equal((await april()).advance_deduction, '3000.00');
  await s.admin.patch(`/salary-advances/${a.id}`, { monthly_deduction: 2000 }); assert.equal((await april()).advance_deduction, '2000.00');
  await s.admin.post(`/payroll/${mine(apr).id}/payments`, { amount: 100, payment_method: 'CASH' });
  let x = await s.admin.get(`/salary-advances/${a.id}`);
  assert.equal(x.next_salary, '2025-05-01'); assert.equal((await s.admin.get(`/employees/${e.id}`)).next_salary, '2025-05-01');
  assert.equal(x.remaining_amount, '8000.00'); assert.equal(x.recovered, '2000.00'); assert.equal(x.recoveries[0].source, 'SALARY'); assert.equal(x.recoveries[0].period_name, 'April 2025');
  assert.equal((await s.admin.get(`/salary-advances/${later.id}`)).remaining_amount, '5000.00');
  assert.equal((await s.admin.fail('DELETE', `/salary-advances/${a.id}`)).status, 422);
  await assert.rejects(s.db.many('DELETE FROM salary_advance_recoveries WHERE advance_id=$1', [a.id]));
  const may = await s.admin.post('/payroll/months', { month: '2025-05' }); assert.equal(mine(may).advance_deduction, '7000.00');
  const back = { amount: 7000, payment_method: 'CASH', recovery_date: '2025-05-15' }, key = randomUUID();
  assert.equal((await s.admin.fail('POST', `/salary-advances/${a.id}/return`, { ...back, amount: 8001 })).status, 422);
  await s.admin.post(`/salary-advances/${a.id}/return`, back, key); x = await s.admin.post(`/salary-advances/${a.id}/return`, back, key);
  assert.equal(x.remaining_amount, '1000.00'); assert.equal(x.recoveries.length, 2);
  assert.equal(mine(await s.admin.get(`/payroll/periods/${may.id}`)).advance_deduction, '6000.00');
  // The rest of the salary is taken off, so there is nothing to hand over and it is closed without a payment.
  assert.equal((await s.admin.fail('POST', `/payroll/${mine(may).id}/settle`)).status, 422);
  await s.admin.patch(`/payroll/${mine(may).id}`, { deductions: 34000 });
  const shut = await s.admin.post(`/payroll/${mine(may).id}/settle`); assert.equal(shut.payment_status, 'PAID'); assert.ok(shut.salary_number);
  for (const i of [a.id, later.id]) assert.equal((await s.admin.get(`/salary-advances/${i}`)).status, 'SETTLED');
  assert.equal((await s.admin.fail('PATCH', `/salary-advances/${a.id}`, { monthly_deduction: 1 })).status, 409);
  assert.equal((await net()) - start, -15000 + 7000);
  assert.equal((await s.admin.get('/salary-advances/summary')).owed, '3000.00');
  for (const u of [`/salary-advances/${a.id}/print`, `/salary-advances/print?employee_id=${e.id}`]) assert.equal((await s.admin.send('GET', u)).raw.subarray(0, 5).toString(), '%PDF-');
});

test('the month opens by itself, and an advance comes off the next month', async () => {
  const e = await s.admin.post('/employees', { full_name: 'Auto', basic_salary: 30000, joining_date: '2024-01-01' });
  const mine = async () => { const p = (await s.admin.get('/payroll/month')).period; return p.records.find((r: any) => r.employee_id === e.id); };
  assert.equal((await mine()).net_salary, '30000.00');
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 10);
  const a = await s.admin.post('/salary-advances', { employee_id: e.id, amount: 9000, monthly_deduction: 4000, payment_method: 'CASH', deduct_from: next });
  assert.equal((await mine()).advance_deduction, '0.00');
  // As if this month were last month: the record moves back, so the job has a new month to open.
  await s.db.many("UPDATE salary_advances SET deduct_from=(deduct_from - interval '1 month')::date, advance_date=(advance_date - interval '1 month')::date WHERE id=$1", [a.id]);
  await s.db.many('DELETE FROM salary_records WHERE employee_id=$1', [e.id]);
  const again = await mine(); assert.equal(again.advance_deduction, '4000.00'); assert.equal(again.net_salary, '26000.00');
  // A change reaches the unpaid salary once, not twice, when two months are open.
  const id = again.payroll_period_id, before = (await s.admin.get(`/payroll/periods/${id}`)).records.length;
  await s.admin.get('/payroll/month'); assert.equal((await s.admin.get(`/payroll/periods/${id}`)).records.length, before);
  await s.admin.patch(`/salary-advances/${a.id}`, { monthly_deduction: null }); assert.equal((await mine()).advance_deduction, '9000.00');
});

test('undo: the payment, its advance cut and the lock all go back, for one day', async () => {
  const e = await s.admin.post('/employees', { full_name: 'Undo', basic_salary: 20000, joining_date: '2024-01-01' });
  const a = await s.admin.post('/salary-advances', { employee_id: e.id, amount: 3000, payment_method: 'CASH', deduct_from: first });
  const r = (await s.admin.get('/payroll/month')).period.records.find((x: any) => x.employee_id === e.id), owed = async () => (await s.admin.get(`/salary-advances/${a.id}`)).remaining_amount;
  assert.equal(r.net_salary, '17000.00'); assert.equal(r.can_undo, false);
  assert.equal((await s.admin.fail('POST', `/payroll/${r.id}/undo`)).status, 422);
  const pay = (amount: number) => s.admin.post(`/payroll/${r.id}/payments`, { amount, payment_method: 'CASH' });
  await pay(10000); await pay(7000); assert.equal(await owed(), '0.00');
  let x = await s.admin.post(`/payroll/${r.id}/undo`); assert.equal(x.payment_status, 'PARTIAL'); assert.equal(x.balance, '7000.00'); assert.equal(await owed(), '0.00');
  x = await s.admin.post(`/payroll/${r.id}/undo`); assert.equal(x.payment_status, 'UNPAID'); assert.equal(x.salary_number, null); assert.equal(await owed(), '3000.00');
  assert.equal((await s.admin.patch(`/payroll/${r.id}`, { bonus: 500 })).net_salary, '17500.00');
  assert.equal((await pay(17500)).can_undo, true); assert.equal(await owed(), '0.00');
  const mysql = process.env.DATABASE_URL!.startsWith('mysql:');
  await s.db.many(mysql ? 'DROP TRIGGER salary_payments_no_update' : 'ALTER TABLE salary_payments DISABLE TRIGGER trg_guard'); await s.db.many("UPDATE salary_payments SET created_at=now()-interval '2 days' WHERE salary_record_id=$1", [r.id]);
  if (mysql) await (await import('../src/database/migrate.js')).ensureGuards(); else await s.db.many('ALTER TABLE salary_payments ENABLE TRIGGER trg_guard');
  await assert.rejects(s.db.many('UPDATE salary_payments SET amount=1 WHERE salary_record_id=$1', [r.id]), /cannot be changed/);
  assert.equal((await s.admin.fail('POST', `/payroll/${r.id}/undo`)).status, 422);
  await assert.rejects(s.db.many('DELETE FROM salary_payments WHERE salary_record_id=$1', [r.id]));
});
