import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Headers, HttpCode, Logger, Module, OnApplicationBootstrap, Param, Patch, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Actor, Can, Me } from '../common/auth';
import { list, printable, Query as Qs, today, usedFilters } from '../common/list';
import { cents, inWords, minBig, money, pkr, words } from '../common/money';
import { pdf, pdfTogether, PdfSpec } from '../common/pdf';
import { audit, checkMethod, find, idempotent, nextNumber, remove } from '../common/records';
import { amount, date, method, name, optAmount, optDate, phone, positive, text, uuid, v, z } from '../common/validation';
import { Db, Q, Row } from '../database/db';

const person = { full_name: name(), father_name: text(150), phone, address: text(), designation: text(100), joining_date: optDate.transform((d) => d ?? undefined), employment_status: z.enum(['ACTIVE', 'ON_LEAVE', 'LEFT']).optional() };
const createEmp = z.object({ ...person, basic_salary: amount });
const revise = z.object({ basic_salary: amount, effective_from: date });
const period = z.object({ period_name: name(60), start_date: date, end_date: date, pay_date: optDate }).refine((p) => p.end_date >= p.start_date, { path: ['end_date'], message: 'Must be after the start date' });
const record = z.object({ allowances: optAmount, bonus: optAmount, deductions: optAmount, advance_deduction: optAmount });
const pay = z.object({ amount: positive, payment_method: method, payment_date: optDate, reference_number: text(100), received_by: text(150) });
const adjust = z.object({ amount: z.union([z.string(), z.number()]).transform(String).refine((s) => /^-?\d{1,12}(\.\d{1,2})?$/.test(s) && Number(s) !== 0, 'Enter a non-zero amount (negative to reduce)'), reason: name(500) });
const monthName = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const monthly = z.object({ month: monthName, pay_date: optDate });
const payAll = z.object({ payment_method: method, payment_date: optDate });
/** Empty monthly_deduction: everything still owed comes out of the next salary. */
const plan = { monthly_deduction: z.preprocess((x) => (x === '' ? null : x), positive.nullish()), deduct_from: optDate, reason: text() };
const advance = z.object({ employee_id: uuid, amount: positive, advance_date: optDate, payment_method: method, ...plan });
const giveBack = z.object({ amount: positive, payment_method: method, recovery_date: optDate });
/** The first month whose salary is not paid yet, so an advance can still be cut from it. */
const NEXT = "(SELECT date_trunc('month', max(p.end_date) + interval '1 day')::date FROM salary_records r JOIN payroll_periods p ON p.id=r.payroll_period_id WHERE r.employee_id=e.id AND r.salary_number IS NOT NULL) next_salary";
const SALARY = `e.*, (SELECT basic_salary FROM salary_structures s WHERE s.employee_id=e.id AND s.effective_from<=CURRENT_DATE AND (s.effective_to IS NULL OR s.effective_to>=CURRENT_DATE)) basic_salary,
  COALESCE((SELECT sum(remaining_amount) FROM salary_advances a WHERE a.employee_id=e.id),0) advance_balance, ${NEXT}`;
const REC = 's.*, e.full_name, e.employee_code, e.designation, b.adjustments, b.payable, b.paid_amount, b.balance, (SELECT max(payment_date) FROM salary_payments x WHERE x.salary_record_id=s.id) paid_on, EXISTS (SELECT 1 FROM salary_payments x WHERE x.salary_record_id=s.id AND x.created_at > now() - interval \'1 day\') can_undo';
const REC_FROM = 'salary_records s JOIN employees e ON e.id=s.employee_id JOIN v_salary_balances b ON b.salary_record_id=s.id';
/** Employees who should be in a payroll ending on $1, with the salary in force that day. */
const WORKING = "employees e JOIN salary_structures s ON s.employee_id=e.id AND s.effective_from<=$1 AND (s.effective_to IS NULL OR s.effective_to>=$1) WHERE e.employment_status<>'LEFT' AND e.joining_date<=$1";
const ADV = 'a.*, (a.amount-a.remaining_amount)::numeric(14,2) recovered, e.full_name, e.employee_code, e.designation, u.full_name given_by, ' + NEXT;
const ADV_FROM = 'salary_advances a JOIN employees e ON e.id=a.employee_id LEFT JOIN users u ON u.id=a.approved_by';
const firstOf = (d: string) => `${d.slice(0, 8)}01`;
const lastOf = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10);
const after = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 1)).toISOString().slice(0, 10);
const named = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const plain = (x: string) => pkr(x).replace('Rs. ', '');
/** What an advance gives back from the salary of a month ending on `end`. */
const due = (a: Row, end: string) => (a.advance_date > end || a.deduct_from > end ? 0n : a.monthly_deduction ? minBig(cents(a.monthly_deduction), cents(a.remaining_amount)) : cents(a.remaining_amount));
const planText = (a: Row) => `${a.monthly_deduction ? `${pkr(a.monthly_deduction)} is cut from each salary` : 'The full amount is cut from the salary'}, starting with ${named(a.deduct_from)}.`;

@Controller()
class PayrollController implements OnApplicationBootstrap {
  private log = new Logger('Payroll');
  constructor(private db: Db) {}

  /** The month opens by itself: just after midnight, or when the server next starts. */
  @Cron('5 0 * * *', { timeZone: 'Asia/Karachi' })
  async openMonth() { try { await this.db.tx((q) => this.pickUp(q)); } catch (e) { this.log.error(e); } }
  onApplicationBootstrap() { return this.openMonth(); }
  /** Makes sure this month has everyone who works here, and any month missed since the last one. */
  private async pickUp(q: Q) {
    await q.lock('payroll-month');
    const now = firstOf(today()), last = (await q.one("SELECT (max(end_date) + interval '1 day')::date d FROM payroll_periods"))!.d;
    for (let start = last && last < now && last >= `${Number(now.slice(0, 4)) - 1}${now.slice(4)}` ? firstOf(last) : now; start <= now; start = after(start)) {
      const end = lastOf(start), found = await q.many('SELECT * FROM payroll_periods WHERE start_date<=$2 AND end_date>=$1', [start, end]);
      if (found.length > 1 || (!found.length && !(await q.one(`SELECT 1 FROM ${WORKING} LIMIT 1`, [end])))) continue;
      await this.fill(q, null, found[0] ?? await this.addPeriod(q, null, { period_name: named(start), start_date: start, end_date: end }));
    }
  }

  @Can('salary.view') @Get('employees')
  employees(@Query() query: Qs) {
    return list(this.db, query, { select: SALARY, from: 'employees e', search: ['e.full_name', 'e.employee_code', 'e.designation', 'e.phone'], filters: { employment_status: 'e.employment_status' }, sort: { full_name: 'e.full_name' }, defaultSort: 'e.full_name' });
  }
  @Can('salary.view') @Get('employees/:id')
  async employee(@Param('id') id: string) {
    await find(this.db, 'employees', id, 'Employee');
    const [e, salaries, advances, records] = await Promise.all([
      this.db.one(`SELECT ${SALARY} FROM employees e WHERE e.id=$1`, [id]),
      this.db.many('SELECT * FROM salary_structures WHERE employee_id=$1 ORDER BY effective_from DESC', [id]),
      this.db.many('SELECT * FROM salary_advances WHERE employee_id=$1 ORDER BY advance_date DESC, created_at DESC', [id]),
      this.db.many(`SELECT ${REC}, pp.period_name, pp.pay_date FROM ${REC_FROM} JOIN payroll_periods pp ON pp.id=s.payroll_period_id WHERE s.employee_id=$1 ORDER BY pp.start_date DESC`, [id]),
    ]);
    return { ...e, salaries, advances, records };
  }
  @Can('salary.manage') @Post('employees')
  createEmployee(@Me() me: Actor, @Body(v(createEmp)) { basic_salary, ...b }: any) {
    return this.db.tx(async (q) => {
      const e = await q.insert('employees', { ...b, employee_code: await nextNumber(q, 'EMPLOYEE') });
      await q.insert('salary_structures', { employee_id: e.id, basic_salary, effective_from: e.joining_date });
      await audit(q, me, 'CREATE', 'employees', 'employee', e.id, null, { ...e, basic_salary });
      await this.pickUp(q);
      return e;
    });
  }
  @Can('salary.manage') @Patch('employees/:id')
  updateEmployee(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object(person).partial())) b: any) {
    return this.db.tx(async (q) => { const old = await find(q, 'employees', id, 'Employee', true); await audit(q, me, 'UPDATE', 'employees', 'employee', id, old, b); const e = await q.update('employees', id, b); await this.pickUp(q); return e; });
  }
  /** Ends the current salary the day before the new one starts, so old payrolls keep their figure. Salaries not paid yet follow the new one. */
  @Can('salary.manage') @Post('employees/:id/salary')
  revise(@Me() me: Actor, @Param('id') id: string, @Body(v(revise)) b: any) {
    return this.db.tx(async (q) => {
      await find(q, 'employees', id, 'Employee', true);
      const cur = await q.one('SELECT * FROM salary_structures WHERE employee_id=$1 AND effective_to IS NULL', [id]);
      if (cur && b.effective_from <= cur.effective_from) throw new UnprocessableEntityException(`The new salary must start after ${cur.effective_from}`);
      if (cur) await q.many("UPDATE salary_structures SET effective_to=($2::date - interval '1 day')::date WHERE id=$1", [cur.id, b.effective_from]);
      const s = await q.insert('salary_structures', { ...b, employee_id: id });
      await audit(q, me, 'SALARY_REVISION', 'employees', 'employee', id, cur, s);
      for (const r of await q.many('SELECT s.* FROM salary_records s JOIN payroll_periods p ON p.id=s.payroll_period_id WHERE s.employee_id=$1 AND s.salary_number IS NULL AND p.end_date>=$2 FOR UPDATE OF s', [id, b.effective_from])) {
        const room = cents(b.basic_salary) + cents(r.allowances) + cents(r.bonus) - cents(r.deductions), cut = minBig(cents(r.advance_deduction), room);
        if (room < 0n) throw new UnprocessableEntityException('The deductions of an unpaid month are larger than this salary. Edit that month first');
        await q.update('salary_records', r.id, { basic_salary: b.basic_salary, advance_deduction: money(cut), net_salary: money(room - cut) });
      }
      await this.pickUp(q);
      return s;
    });
  }

  @Can('salary.view') @Get('salary-advances')
  advances(@Query() query: Qs, max?: number) {
    return list(this.db, query, { select: ADV, from: ADV_FROM, search: ['a.advance_number', 'e.full_name', 'e.employee_code'], filters: { status: 'a.status', employee_id: 'a.employee_id', payment_method: 'a.payment_method' }, date: 'a.advance_date', sort: {}, defaultSort: 'a.advance_date DESC, a.created_at DESC' }, max);
  }
  /** Position today, with what was given and paid back this month. */
  @Can('salary.view') @Get('salary-advances/summary')
  async advanceSummary() {
    return this.db.one(`SELECT COALESCE(sum(remaining_amount),0)::numeric(14,2) owed, count(DISTINCT employee_id) FILTER (WHERE status='OPEN') employees, COALESCE(sum(amount) FILTER (WHERE advance_date>=$1),0)::numeric(14,2) given_month,
      (SELECT COALESCE(sum(amount),0)::numeric(14,2) FROM salary_advance_recoveries WHERE recovery_date>=$1 AND source<>'EARLIER') recovered_month FROM salary_advances`, [firstOf(today())]);
  }
  /** Prints the advances the list filters show. */
  @Can('salary.view') @Get('salary-advances/print')
  async printAdvances(@Me() me: Actor, @Query() query: Qs) {
    const items = await printable(query, 'advances', (q, max) => this.advances(q, max)), sum = (k: string) => pkr(money(items.reduce((n, a) => n + cents(a[k]), 0n)));
    return pdf(this.db, me, {
      type: 'ADVANCE_LIST', title: 'Advance Salary List', left: [['From', query.from || 'First advance'], ['To', query.to || today()]],
      right: [...usedFilters(query, [['employee_id', 'Employee', items[0].full_name], ['status', 'Status', query.status === 'OPEN' ? 'Still owed' : 'Paid back'], ['payment_method', 'Method', words(query.payment_method ?? '')]]), ['Printed', today()]],
      columns: [{ label: 'Number', key: 'advance_number', width: 0.14 }, { label: 'Date', key: 'advance_date', width: 0.14 }, { label: 'Employee', key: 'full_name', width: 0.24 }, { label: 'Method', key: 'm', width: 0.12 }, { label: 'Given', key: 'a', width: 0.12, align: 'right' }, { label: 'Paid back', key: 'r', width: 0.12, align: 'right' }, { label: 'Still owed', key: 'o', width: 0.12, align: 'right' }],
      rows: items.map((a) => ({ ...a, m: words(a.payment_method), a: plain(a.amount), r: cents(a.recovered) ? plain(a.recovered) : '-', o: cents(a.remaining_amount) ? plain(a.remaining_amount) : '-' })),
      totals: [['Advances', String(items.length)], ['Given', sum('amount')], ['Paid back', sum('recovered')], ['Still owed', sum('remaining_amount'), true]], notes: 'Amounts are in rupees.',
    });
  }
  @Can('salary.view') @Get('salary-advances/:id')
  async oneAdvance(@Param('id') id: string): Promise<Row> {
    await find(this.db, 'salary_advances', id, 'Advance');
    const [a, recoveries] = await Promise.all([
      this.db.one(`SELECT ${ADV} FROM ${ADV_FROM} WHERE a.id=$1`, [id]),
      this.db.many('SELECT r.*, p.period_name, p.id period_id, s.salary_number FROM salary_advance_recoveries r LEFT JOIN salary_records s ON s.id=r.salary_record_id LEFT JOIN payroll_periods p ON p.id=s.payroll_period_id WHERE r.advance_id=$1 ORDER BY r.created_at', [id]),
    ]);
    return { ...a, recoveries };
  }
  /** Moves the advance cuts of unpaid salaries when an advance is given, changed or removed. Hand edits are kept. */
  private async replan(q: Q, employee: string, old: Row | null, now: Row | null) {
    const rs = await q.many('SELECT s.*, p.end_date FROM salary_records s JOIN payroll_periods p ON p.id=s.payroll_period_id WHERE s.employee_id=$1 AND s.salary_number IS NULL ORDER BY p.start_date FOR UPDATE OF s', [employee]);
    const cuts = (a: Row | null) => { let rest = cents(a?.remaining_amount); return rs.map((r) => { const t = a ? due({ ...a, remaining_amount: money(rest) }, r.end_date) : 0n; rest -= t; return t; }); };
    const before = cuts(old), then = cuts(now);
    let owed = cents((await q.one('SELECT COALESCE(sum(remaining_amount),0) r FROM salary_advances WHERE employee_id=$1', [employee]))!.r);
    for (const [i, r] of rs.entries()) {
      const room = cents(r.net_salary) + cents(r.advance_deduction);
      let cut = minBig(minBig(cents(r.advance_deduction) + then[i] - before[i], owed), room);
      if (cut < 0n) cut = 0n;
      owed -= cut;
      if (cut !== cents(r.advance_deduction)) await q.update('salary_records', r.id, { advance_deduction: money(cut), net_salary: money(room - cut) });
    }
  }
  @Can('salary.manage') @Post('salary-advances')
  async advance(@Me() me: Actor, @Headers('idempotency-key') key: string, @Body(v(advance)) b: any) {
    const { id } = await this.db.tx((q) => idempotent(q, 'advance', key, me, b, async () => {
      const e = await find(q, 'employees', b.employee_id, 'Employee', true);
      if (e.employment_status === 'LEFT') throw new UnprocessableEntityException('This employee has left');
      const advance_date = b.advance_date ?? today();
      if (advance_date > today()) throw new UnprocessableEntityException('The advance date is in the future');
      this.checkPlan(b.monthly_deduction, b.amount);
      await checkMethod(q, b.payment_method);
      const a = await q.insert('salary_advances', { ...b, advance_number: await nextNumber(q, 'ADVANCE'), advance_date, deduct_from: this.start(b.deduct_from, advance_date), remaining_amount: b.amount, approved_by: me.id });
      await this.replan(q, e.id, null, a);
      await audit(q, me, 'ADVANCE', 'payroll', 'salary_advance', a.id, null, a);
      return a.id;
    }));
    return this.oneAdvance(id);
  }
  private checkPlan(monthly: string | null | undefined, owed: string) {
    if (monthly && cents(monthly) > cents(owed)) throw new UnprocessableEntityException(`The monthly cut cannot be more than ${pkr(owed)}`);
  }
  private start(from: string | null | undefined, given: string) { const a = firstOf(from ?? given), b = firstOf(given); return a < b ? b : a; }
  private async open(q: Q, id: string) {
    const a = await find(q, 'salary_advances', id, 'Advance', true);
    if (a.status !== 'OPEN') throw new ConflictException('This advance is already paid back');
    return a;
  }
  /** Changes how the rest is paid back. */
  @Can('salary.manage') @Patch('salary-advances/:id')
  async changePlan(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object(plan))) b: any) {
    await this.db.tx(async (q) => {
      const old = await this.open(q, id), set = Object.fromEntries(Object.entries({ ...b, deduct_from: b.deduct_from ? this.start(b.deduct_from, old.advance_date) : undefined }).filter(([, x]) => x !== undefined));
      this.checkPlan(b.monthly_deduction, old.remaining_amount);
      const a = await q.update('salary_advances', id, set);
      await this.replan(q, old.employee_id, old, a!);
      await audit(q, me, 'UPDATE', 'payroll', 'salary_advance', id, old, set);
    });
    return this.oneAdvance(id);
  }
  /** The employee hands money back instead of having it cut from a salary. */
  @Can('salary.manage') @Post('salary-advances/:id/return')
  async giveBack(@Me() me: Actor, @Headers('idempotency-key') key: string, @Param('id') id: string, @Body(v(giveBack)) b: any) {
    await this.db.tx((q) => idempotent(q, 'advance-return', key, me, { id, ...b }, async () => {
      const old = await this.open(q, id), recovery_date = b.recovery_date ?? today();
      if (recovery_date > today()) throw new UnprocessableEntityException('The date is in the future');
      if (recovery_date < old.advance_date) throw new UnprocessableEntityException('The date is before the advance was given');
      if (cents(b.amount) > cents(old.remaining_amount)) throw new UnprocessableEntityException(`Only ${pkr(old.remaining_amount)} of this advance is still owed`);
      await checkMethod(q, b.payment_method);
      const a = await this.recover(q, me, old, cents(b.amount), { source: 'CASH', payment_method: b.payment_method, recovery_date });
      await this.replan(q, old.employee_id, old, a!);
      await audit(q, me, 'ADVANCE_RETURN', 'payroll', 'salary_advance', id, old, b);
      return id;
    }));
    return this.oneAdvance(id);
  }
  private async recover(q: Q, me: Actor, a: Row, amount: bigint, how: Row) {
    const rest = cents(a.remaining_amount) - amount;
    await q.insert('salary_advance_recoveries', { ...how, advance_id: a.id, amount: money(amount), recorded_by: me.id });
    return q.update('salary_advances', a.id, { remaining_amount: money(rest), status: rest === 0n ? 'SETTLED' : 'OPEN' });
  }
  /** For an advance entered by mistake. Once any of it is paid back it stays. */
  @Can('salary.approve') @Delete('salary-advances/:id')
  async removeAdvance(@Me() me: Actor, @Param('id') id: string) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'salary_advances', id, 'Advance', true);
      await remove(q, me, 'salary_advances', id, { label: 'Advance', module: 'payroll', type: 'salary_advance', needs: [['salary_advance_recoveries', 'advance_id=$1', 'Part of this advance is already paid back, so it cannot be deleted']], parts: [] });
      await this.replan(q, old.employee_id, old, null);
    });
    return { deleted: true };
  }
  @Can('salary.view') @Get('salary-advances/:id/print')
  async printAdvance(@Me() me: Actor, @Param('id') id: string) {
    const a = await this.oneAdvance(id);
    return pdf(this.db, me, {
      type: 'SALARY_ADVANCE', recordId: id, number: a.advance_number, title: 'Advance Salary', stamp: a.status === 'SETTLED' ? 'PAID BACK' : undefined,
      party: { label: 'GIVEN TO', name: a.full_name, lines: [a.designation, a.employee_code].filter(Boolean) }, right: [['Date', a.advance_date], ['Method', words(a.payment_method)], ['Given by', a.given_by], ['Reason', a.reason]],
      columns: [{ label: 'Date', key: 'd', width: 0.2 }, { label: 'Details', key: 't', width: 0.4 }, { label: 'Given', key: 'g', width: 0.2, align: 'right' }, { label: 'Paid back', key: 'r', width: 0.2, align: 'right' }],
      rows: [{ d: a.advance_date, t: 'Advance salary given', g: pkr(a.amount) }, ...a.recoveries.map((r: Row) => ({ d: r.recovery_date, t: r.source === 'SALARY' ? `Cut from ${r.period_name} salary` : r.source === 'CASH' ? `Paid back, ${words(r.payment_method)}` : 'Paid back earlier', r: pkr(r.amount) }))],
      totals: [['Given', pkr(a.amount)], ['Paid back', pkr(a.recovered)], ['Still owed', pkr(a.remaining_amount), true]], words: inWords(a.amount), notes: a.status === 'OPEN' ? planText(a) : null, signatures: ['Employee signature', '@authorized'],
    });
  }

  @Can('salary.view') @Get('payroll/periods')
  periods(@Query() query: Qs) {
    return list(this.db, query, {
      select: 'p.*, COALESCE(t.employees,0) employees, COALESCE(t.payable,0) payable, COALESCE(t.paid_amount,0) paid_amount, COALESCE(t.balance,0) balance', sort: {}, defaultSort: 'p.start_date DESC', filters: { status: 'p.status' }, search: ['p.period_name'],
      from: 'payroll_periods p LEFT JOIN (SELECT s.payroll_period_id, count(*) employees, sum(b.payable) payable, sum(b.paid_amount) paid_amount, sum(b.balance) balance FROM salary_records s JOIN v_salary_balances b ON b.salary_record_id=s.id GROUP BY s.payroll_period_id) t ON t.payroll_period_id=p.id',
    });
  }
  @Can('salary.manage') @Post('payroll/periods')
  createPeriod(@Me() me: Actor, @Body(v(period)) b: any) {
    return this.db.tx((q) => this.addPeriod(q, me, b));
  }
  private async addPeriod(q: Q, me: Actor | null, b: Row) {
    await q.lock('payroll-month');
    if (await q.one('SELECT id FROM payroll_periods WHERE start_date<=$2 AND end_date>=$1 LIMIT 1', [b.start_date, b.end_date])) throw new ConflictException('A payroll period already covers these dates');
    const pay_date = b.pay_date ?? await this.usualPayDate(q, b.start_date, b.end_date);
    if (pay_date < b.start_date) throw new UnprocessableEntityException('The salary date cannot be before the month starts');
    const p = await q.insert('payroll_periods', { ...b, pay_date, created_by: me?.id });
    await audit(q, me, 'CREATE', 'payroll', 'payroll_period', p.id, null, p);
    return p;
  }
  /** The same day as the last payroll used, moved on to this month. The last day of the month when there is none. */
  private async usualPayDate(q: Q, start: string, end: string): Promise<string> {
    const last = await q.one('SELECT end_date, pay_date FROM payroll_periods WHERE start_date<$1 ORDER BY start_date DESC LIMIT 1', [start]);
    if (!last) return end;
    const no = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1, at = no(end) + no(last.pay_date) - no(last.end_date), first = `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-01`;
    const day = last.pay_date === lastOf(last.pay_date) || last.pay_date.slice(8) > lastOf(first).slice(8) ? lastOf(first) : `${first.slice(0, 8)}${last.pay_date.slice(8)}`;
    return day < start ? end : day;
  }
  /** One calendar month: its payroll when there is one, otherwise what preparing it would use. */
  @Can('salary.view') @Get('payroll/month')
  async month(@Query('month') month = today().slice(0, 7)) {
    if (!monthName.safeParse(month).success) throw new BadRequestException('month must be YYYY-MM');
    const start = `${month}-01`, end = lastOf(start);
    if (start === firstOf(today()) && await this.db.one(`SELECT 1 FROM ${WORKING} AND NOT EXISTS (SELECT 1 FROM salary_records r JOIN payroll_periods p ON p.id=r.payroll_period_id WHERE r.employee_id=e.id AND p.end_date>=$2) LIMIT 1`, [end, start])) await this.openMonth();
    const [found, n, pay_date] = await Promise.all([
      this.db.many('SELECT id FROM payroll_periods WHERE start_date<=$2 AND end_date>=$1 ORDER BY start_date DESC', [start, end]),
      this.db.one(`SELECT count(*) n FROM ${WORKING}`, [end]), this.usualPayDate(this.db, start, end),
    ]);
    return { month, name: named(start), start_date: start, end_date: end, pay_date, employees: n!.n, periods: found.length, period: found[0] ? await this.period(found[0].id) : null };
  }
  /** Opens a month and fills in every employee's salary in one step. */
  @Can('salary.manage') @Post('payroll/months')
  async prepare(@Me() me: Actor, @Body(v(monthly)) b: any) {
    const start_date = `${b.month}-01`;
    if (start_date > today()) throw new UnprocessableEntityException('This month has not started yet');
    const id = await this.db.tx(async (q) => {
      const p = await this.addPeriod(q, me, { period_name: named(start_date), start_date, end_date: lastOf(start_date), pay_date: b.pay_date ?? undefined });
      if (!(await this.fill(q, me, p))) throw new UnprocessableEntityException(`No employee was working in ${p.period_name}. Add your employees first`);
      return p.id;
    });
    return this.period(id);
  }
  /** The salary date can move at any time. It changes no amounts. */
  @Can('salary.manage') @Patch('payroll/periods/:id')
  async changeDate(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ pay_date: date }))) b: any) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'payroll_periods', id, 'Payroll period', true);
      if (b.pay_date < old.start_date) throw new UnprocessableEntityException('The salary date cannot be before the month starts');
      await q.update('payroll_periods', id, b);
      await audit(q, me, 'UPDATE', 'payroll', 'payroll_period', id, { pay_date: old.pay_date }, b);
    });
    return this.period(id);
  }
  @Can('salary.manage') @Delete('payroll/periods/:id')
  async removePeriod(@Me() me: Actor, @Param('id') id: string) {
    await this.db.tx(async (q) => {
      await find(q, 'payroll_periods', id, 'Payroll period', true);
      await remove(q, me, 'payroll_periods', id, { label: 'Payroll period', module: 'payroll', type: 'payroll_period', needs: [['salary_records', 'payroll_period_id=$1 AND salary_number IS NOT NULL', 'A salary of this month is already paid, so the month cannot be deleted']], parts: [['salary_records', 'payroll_period_id=$1']] });
    });
    return { deleted: true };
  }
  @Can('salary.view') @Get('payroll/periods/:id')
  async period(@Param('id') id: string): Promise<Row> {
    const p = await find(this.db, 'payroll_periods', id, 'Payroll period');
    const [records, missing] = await Promise.all([
      this.db.many(`SELECT ${REC} FROM ${REC_FROM} WHERE s.payroll_period_id=$1 ORDER BY e.full_name`, [id]),
      this.db.one(`SELECT count(*) n FROM ${WORKING} AND NOT EXISTS (SELECT 1 FROM salary_records r WHERE r.payroll_period_id=$2 AND r.employee_id=e.id)`, [p.end_date, id]),
    ]);
    return { ...p, records, missing: missing!.n };
  }
  private async fill(q: Q, me: Actor | null, p: Row): Promise<number> {
    const rows = await q.many(`SELECT e.id, s.basic_salary FROM ${WORKING} AND NOT EXISTS (SELECT 1 FROM salary_records r WHERE r.payroll_period_id=$2 AND r.employee_id=e.id)`, [p.end_date, p.id]);
    for (const r of rows) {
      const open = await q.many("SELECT * FROM salary_advances WHERE employee_id=$1 AND status='OPEN'", [r.id]);
      const waiting = cents((await q.one("SELECT COALESCE(sum(advance_deduction),0) n FROM salary_records WHERE employee_id=$1 AND salary_number IS NULL", [r.id]))!.n);
      const total = (f: (a: Row) => bigint) => open.reduce((n, a) => n + f(a), 0n), free = total((a) => cents(a.remaining_amount)) - waiting;
      const adv = minBig(minBig(total((a) => due(a, p.end_date)), free < 0n ? 0n : free), cents(r.basic_salary));
      await q.insert('salary_records', { payroll_period_id: p.id, employee_id: r.id, basic_salary: r.basic_salary, advance_deduction: money(adv), net_salary: money(cents(r.basic_salary) - adv) });
    }
    if (rows.length) await audit(q, me, 'GENERATE', 'payroll', 'payroll_period', p.id, null, { added: rows.length });
    return rows.length;
  }
  /** Adds anyone missing at the salary in force on the last day. Salaries already there keep their edits. */
  @Can('salary.manage') @HttpCode(200) @Post('payroll/periods/:id/generate')
  async generate(@Me() me: Actor, @Param('id') id: string) {
    await this.db.tx(async (q) => this.fill(q, me, await find(q, 'payroll_periods', id, 'Payroll period', true)));
    return this.period(id);
  }
  @Can('salary.manage') @Patch('payroll/:recordId')
  edit(@Me() me: Actor, @Param('recordId') id: string, @Body(v(record)) b: any) {
    return this.db.tx(async (q) => {
      const old = await find(q, 'salary_records', id, 'Salary record', true);
      if (old.salary_number) throw new ConflictException('This salary is already paid. Use an adjustment instead.');
      const m: Row = { ...old, ...Object.fromEntries(Object.entries(b).filter(([, x]) => x !== undefined)) };
      const net = cents(m.basic_salary) + cents(m.allowances) + cents(m.bonus) - cents(m.deductions) - cents(m.advance_deduction);
      if (net < 0n) throw new UnprocessableEntityException('Deductions are larger than the salary');
      const open = (await q.one('SELECT COALESCE(sum(remaining_amount),0) r FROM salary_advances WHERE employee_id=$1', [old.employee_id]))!.r;
      if (cents(m.advance_deduction) > cents(open)) throw new UnprocessableEntityException(`Only ${pkr(open)} of advances is outstanding`);
      await audit(q, me, 'UPDATE', 'payroll', 'salary_record', id, old, b);
      return q.update('salary_records', id, { ...b, net_salary: money(net) });
    });
  }
  private async salary(q: Q, id: string) {
    const s = await find(q, 'salary_records', id, 'Salary record', true);
    return { s, b: (await q.one('SELECT * FROM v_salary_balances WHERE salary_record_id=$1', [id]))! };
  }
  /** The first payment gives a salary its number and freezes it. Its advances are cut here: each one's planned cut, then anything extra from the oldest. */
  private async lock(q: Q, me: Actor, r: Row) {
    if (r.salary_number) return;
    const { end_date } = await find(q, 'payroll_periods', r.payroll_period_id, 'Payroll period');
    let left = cents(r.advance_deduction);
    const open = left > 0n ? await q.many("SELECT * FROM salary_advances WHERE employee_id=$1 AND status='OPEN' ORDER BY advance_date, created_at FOR UPDATE", [r.employee_id]) : [];
    const takes = open.map((a) => { const t = minBig(left, due(a, end_date)); left -= t; return t; });
    for (const [i, a] of open.entries()) {
      const more = minBig(left, cents(a.remaining_amount) - takes[i]); left -= more; takes[i] += more;
      if (takes[i] > 0n) await this.recover(q, me, a, takes[i], { source: 'SALARY', salary_record_id: r.id, recovery_date: today() });
    }
    if (left > 0n) throw new UnprocessableEntityException('The advance cut is larger than the advance still owed. Edit this salary first.');
    await q.update('salary_records', r.id, { salary_number: await nextNumber(q, 'SALARY') });
  }
  private async refresh(q: Q, id: string) {
    const b = (await q.one('SELECT balance, paid_amount FROM v_salary_balances WHERE salary_record_id=$1', [id]))!;
    await q.many('UPDATE salary_records SET payment_status=$2 WHERE id=$1', [id, !cents(b.balance) ? 'PAID' : cents(b.paid_amount) > 0n ? 'PARTIAL' : 'UNPAID']);
  }
  @Can('salary.approve') @Post('payroll/:recordId/adjustments')
  async adjust(@Me() me: Actor, @Param('recordId') id: string, @Body(v(adjust)) b: any) {
    await this.db.tx(async (q) => {
      const { s, b: bal } = await this.salary(q, id);
      if (!s.salary_number) throw new UnprocessableEntityException('This salary is not paid yet, so edit it instead');
      if (cents(bal.balance) + cents(b.amount) < 0n) throw new UnprocessableEntityException('This would put the salary below what has already been paid');
      const a = await q.insert('salary_adjustments', { ...b, salary_record_id: id, approved_by: me.id });
      await this.refresh(q, id);
      await audit(q, me, 'ADJUST', 'payroll', 'salary_record', id, bal, a);
    });
    return this.record(id);
  }
  /** :id is the employee's salary record. Part payments are fine. */
  @Can('salary.manage') @Post('payroll/:id/payments')
  async pay(@Me() me: Actor, @Headers('idempotency-key') key: string, @Param('id') id: string, @Body(v(pay)) b: any) {
    await this.db.tx((q) => idempotent(q, 'salary-payment', key, me, { id, ...b }, async () => {
      const { s, b: bal } = await this.salary(q, id);
      const payment_date = b.payment_date ?? today();
      if (payment_date > today()) throw new UnprocessableEntityException('The payment date is in the future');
      await checkMethod(q, b.payment_method);
      if (cents(b.amount) > cents(bal.balance)) throw new UnprocessableEntityException(`Only ${pkr(bal.balance)} of this salary is unpaid`);
      await this.lock(q, me, s);
      const p = await q.insert('salary_payments', { ...b, payment_date, salary_record_id: id, paid_by: me.id });
      await this.refresh(q, id);
      await audit(q, me, 'PAY', 'payroll', 'salary_record', id, bal, p);
      return p.id;
    }));
    return this.record(id);
  }
  /** Takes back the newest payment, for one day. With no payment left the salary opens again and its advance cut goes back. */
  @Can('salary.manage') @HttpCode(200) @Post('payroll/:recordId/undo')
  async undo(@Me() me: Actor, @Param('recordId') id: string) {
    await this.db.tx(async (q) => {
      await this.salary(q, id);
      const p = await q.one("SELECT *, created_at > now() - interval '1 day' fresh FROM salary_payments WHERE salary_record_id=$1 ORDER BY created_at DESC LIMIT 1", [id]);
      if (!p?.fresh) throw new UnprocessableEntityException(p ? 'This payment is more than a day old, so it cannot be undone. Use an adjustment' : 'There is no payment to undo');
      await q.many('DELETE FROM salary_payments WHERE id=$1', [p.id]);
      if (!(await q.one('SELECT 1 FROM salary_payments WHERE salary_record_id=$1 UNION ALL SELECT 1 FROM salary_adjustments WHERE salary_record_id=$1 LIMIT 1', [id]))) {
        const cuts = await q.many('SELECT * FROM salary_advance_recoveries WHERE salary_record_id=$1 FOR UPDATE', [id]);
        await q.many('DELETE FROM salary_advance_recoveries WHERE salary_record_id=$1', [id]);
        for (const r of cuts) await q.many("UPDATE salary_advances SET remaining_amount=remaining_amount+$2::numeric(14,2), status='OPEN' WHERE id=$1", [r.advance_id, r.amount]);
        await q.many('UPDATE salary_records SET salary_number=NULL WHERE id=$1', [id]);
      }
      await this.refresh(q, id);
      await audit(q, me, 'UNDO_PAY', 'payroll', 'salary_record', id, p, null);
    });
    return this.record(id);
  }
  /** For a salary with nothing left to hand over, because the advance took all of it. */
  @Can('salary.manage') @HttpCode(200) @Post('payroll/:recordId/settle')
  async settle(@Me() me: Actor, @Param('recordId') id: string) {
    await this.db.tx(async (q) => {
      const { s, b } = await this.salary(q, id);
      if (s.salary_number) throw new ConflictException('This salary is already closed');
      if (cents(b.balance)) throw new UnprocessableEntityException(`${pkr(b.balance)} of this salary is unpaid, so pay it instead`);
      await this.lock(q, me, s); await this.refresh(q, id);
      await audit(q, me, 'PAY', 'payroll', 'salary_record', id, b, { amount: '0.00' });
    });
    return this.record(id);
  }
  /** Pays everything still unpaid in one month. */
  @Can('salary.manage') @Post('payroll/periods/:id/pay-all')
  async payAll(@Me() me: Actor, @Headers('idempotency-key') key: string, @Param('id') id: string, @Body(v(payAll)) b: any) {
    await this.db.tx((q) => idempotent(q, 'salary-pay-all', key, me, { id, ...b }, async () => {
      const p = await find(q, 'payroll_periods', id, 'Payroll period', true), payment_date = b.payment_date ?? today();
      if (payment_date > today()) throw new UnprocessableEntityException('The payment date is in the future');
      await checkMethod(q, b.payment_method);
      await q.many('SELECT id FROM salary_records WHERE payroll_period_id=$1 ORDER BY id FOR UPDATE', [id]);
      const open = await q.many(`SELECT s.*, e.full_name, b.balance FROM ${REC_FROM} WHERE s.payroll_period_id=$1 AND (b.balance>0 OR s.salary_number IS NULL)`, [id]);
      if (!open.length) throw new UnprocessableEntityException('Every salary of this month is already paid');
      for (const s of open) { await this.lock(q, me, s); if (cents(s.balance) > 0n) await q.insert('salary_payments', { salary_record_id: s.id, amount: s.balance, payment_method: b.payment_method, payment_date, received_by: s.full_name, paid_by: me.id }); await this.refresh(q, s.id); }
      await audit(q, me, 'PAY_ALL', 'payroll', 'payroll_period', id, null, { ...b, payment_date, employees: open.length, amount: money(open.reduce((n, s) => n + cents(s.balance), 0n)) });
      return id;
    }));
    return this.period(id);
  }
  /** The month's salary sheet, with room for each employee to sign. */
  @Can('salary.view') @Get('payroll/periods/:id/print')
  async sheet(@Me() me: Actor, @Param('id') id: string) {
    const p = await this.period(id), rs: Row[] = p.records;
    if (!rs.length) throw new UnprocessableEntityException('There are no salaries in this month yet');
    const add = (r: Row) => cents(r.allowances) + cents(r.bonus) + (cents(r.adjustments) > 0n ? cents(r.adjustments) : 0n), less = (r: Row) => cents(r.deductions) - (cents(r.adjustments) < 0n ? cents(r.adjustments) : 0n), sum = (f: (r: Row) => bigint) => money(rs.reduce((n, r) => n + f(r), 0n)), show = (c: bigint) => (c ? plain(money(c)) : '-');
    return pdf(this.db, me, {
      type: 'SALARY_SHEET', recordId: id, title: 'Salary Sheet', numbered: true, left: [['Month', p.period_name], ['From', p.start_date], ['To', p.end_date]], right: [['Salary date', p.pay_date], ['Employees', String(rs.length)], ['Printed', today()]],
      columns: [{ label: 'Employee', key: 'full_name', width: 0.2 }, { label: 'Basic', key: 'b', width: 0.12, align: 'right' }, { label: 'Added', key: 'a', width: 0.1, align: 'right' }, { label: 'Cut', key: 'c', width: 0.1, align: 'right' }, { label: 'Advance', key: 'v', width: 0.11, align: 'right' }, { label: 'Net salary', key: 'n', width: 0.13, align: 'right' }, { label: 'Paid', key: 'p', width: 0.11, align: 'right' }, { label: 'Signature', key: 's', width: 0.13 }],
      rows: rs.map((r) => ({ full_name: r.full_name, b: plain(r.basic_salary), a: show(add(r)), c: show(less(r)), v: show(cents(r.advance_deduction)), n: plain(r.payable), p: show(cents(r.paid_amount)), s: ' ' })),
      totals: [['Basic salaries', pkr(sum((r) => cents(r.basic_salary)))], ['Added', pkr(sum(add))], ['Cut', pkr(sum(less))], ['Advance cut', pkr(sum((r) => cents(r.advance_deduction)))], ['Net salaries', pkr(sum((r) => cents(r.payable))), true], ['Paid', pkr(sum((r) => cents(r.paid_amount)))], ['Unpaid', pkr(sum((r) => cents(r.balance)))]], notes: 'Amounts are in rupees.', signatures: ['Prepared by', '@authorized'],
    });
  }
  /** Every slip of the month in one file. */
  @Can('salary.view') @Get('payroll/periods/:id/slips')
  async slips(@Me() me: Actor, @Param('id') id: string) {
    const p = await this.period(id);
    if (!p.records.length) throw new UnprocessableEntityException('There are no salaries in this month yet');
    const specs: PdfSpec[] = [];
    for (const r of p.records) specs.push(await this.slipSpec(r.id));
    return pdfTogether(this.db, me, specs, `Salary-slips-${p.period_name.replace(/[^\w-]+/g, '-')}`);
  }
  @Can('salary.view') @Get('payroll/:recordId')
  async record(@Param('recordId') id: string): Promise<Row> {
    await find(this.db, 'salary_records', id, 'Salary record');
    const [s, payments, adjustments_list] = await Promise.all([
      this.db.one(`SELECT ${REC}, p.period_name, p.start_date, p.end_date, p.pay_date, (SELECT COALESCE(sum(remaining_amount),0) FROM salary_advances a WHERE a.employee_id=s.employee_id) advance_balance FROM ${REC_FROM} JOIN payroll_periods p ON p.id=s.payroll_period_id WHERE s.id=$1`, [id]),
      this.db.many('SELECT * FROM salary_payments WHERE salary_record_id=$1 ORDER BY created_at', [id]),
      this.db.many('SELECT * FROM salary_adjustments WHERE salary_record_id=$1 ORDER BY created_at', [id]),
    ]);
    return { ...s, payments, adjustments_list };
  }
  @Can('salary.view') @Get('payroll/:recordId/slip')
  async slip(@Me() me: Actor, @Param('recordId') id: string) { return pdf(this.db, me, await this.slipSpec(id)); }
  private async slipSpec(id: string): Promise<PdfSpec> {
    const s = await this.record(id);
    const rows = [['Basic salary', s.basic_salary, 1], ['Allowances', s.allowances, 1], ['Bonus', s.bonus, 1], ['Deductions', s.deductions, 0], ['Advance salary cut', s.advance_deduction, 0], ...s.adjustments_list.map((a: Row) => [`Adjustment: ${a.reason}`, String(a.amount).replace('-', ''), cents(a.amount) > 0n ? 1 : 0])]
      .filter((r: any) => cents(r[1])).map((r: any) => ({ item: r[0], earn: r[2] ? pkr(r[1]) : '', ded: r[2] ? '' : pkr(r[1]) }));
    return {
      type: 'SALARY_SLIP', recordId: id, number: s.salary_number ?? undefined, title: 'Salary Slip', stamp: s.payment_status === 'PARTIAL' ? 'PARTIALLY PAID' : s.payment_status,
      left: [['Employee', s.full_name], ['Code', s.employee_code], ['Designation', s.designation], ['Method', [...new Set(s.payments.map((p: Row) => words(p.payment_method)))].join(', ')]], right: [['Salary for', s.period_name], ['Salary date', s.pay_date], ['Paid on', s.paid_on]],
      columns: [{ label: 'Item', key: 'item', width: 0.5 }, { label: 'Earnings', key: 'earn', width: 0.25, align: 'right' }, { label: 'Deductions', key: 'ded', width: 0.25, align: 'right' }], rows,
      totals: [['Net salary', pkr(s.payable), true], ['Paid', pkr(s.paid_amount)], ['Balance', pkr(s.balance)]], words: inWords(s.payable), notes: cents(s.advance_balance) ? `Advance still owed today: ${pkr(s.advance_balance)}` : null, signatures: ['Employee signature', '@authorized'],
    };
  }
}
@Module({ controllers: [PayrollController] })
export class PayrollModule {}
