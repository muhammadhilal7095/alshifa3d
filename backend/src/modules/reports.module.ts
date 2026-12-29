import { BadRequestException, Controller, ForbiddenException, Get, Injectable, Module, Param, Query, StreamableFile } from '@nestjs/common';
import writeXlsxFile from 'write-excel-file/node';
import { Actor, Can, Me } from '../common/auth';
import { monthRange, Query as Qs, range, today } from '../common/list';
import { cents, money, pkr, words } from '../common/money';
import { pdf, PdfSpec, pdfTogether } from '../common/pdf';
import { isOpen, openBalance } from '../common/balances';
import { audit } from '../common/records';
import { toothText } from '../common/teeth';
import { Db, Row } from '../database/db';
import { LedgerModule, LedgerService } from './ledgers.module';

type Col = { key: string; label: string; type?: 'money' | 'date' | 'number'; total?: boolean };
interface Table { title: string; columns: Col[]; rows: Row[]; totals?: Row; note?: string }
/** With `sections` the report is several tables under each other, and its own table is empty. */
interface Report extends Table { from: string | null; to: string | null; period?: string; sections?: Table[] }
type Ctx = { from: string; to: string; query: Qs };

const m = (key: string, label: string, total = true): Col => ({ key, label, type: 'money', total });
const t = (key: string, label: string): Col => ({ key, label });
const d = (key: string, label: string): Col => ({ key, label, type: 'date' });
const LIMIT = 10_000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const dayName = (x: string) => `${x.slice(8)} ${MONTHS[Number(x.slice(5, 7)) - 1].slice(0, 3)} ${x.slice(0, 4)}`;
const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
/** What the dates are: one day, a whole month, a whole year, or any other dates. */
export function periodOf(from: string, to: string): { kind: 'day' | 'month' | 'year' | 'dates'; name: string } {
  if (from === to) return { kind: 'day', name: dayName(from) };
  const [y, mo] = to.split('-').map(Number), last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith('-01') && to === last) return { kind: 'month', name: monthName(from) };
  if (from === `${y}-01-01` && to === `${y}-12-31`) return { kind: 'year', name: `Year ${y}` };
  return { kind: 'dates', name: `${dayName(from)} to ${dayName(to)}` };
}
/** Long periods are added up by month, so a year is twelve lines and not 365. */
const byMonth = (from: string, to: string) => daysIn(from, to) > 62;
const when = (from: string, to: string): Col => (byMonth(from, to) ? t('date', 'Month') : d('date', 'Date'));
const group = (from: string, to: string, col: string) => (byMonth(from, to) ? `to_char(${col},'YYYY-MM')` : col);
const named = (from: string, to: string, rows: Row[]) => (byMonth(from, to) ? rows.map((r) => ({ ...r, date: monthName(r.date) })) : rows);

/** Every figure comes from the shared views (v_revenue, v_cash_movements, v_expense_postings, v_payroll_cost), and what is owed from common/balances. */
@Injectable()
export class ReportsService {
  constructor(private db: Db, private ledger: LedgerService) {}

  readonly permission: Record<string, string> = {
    full: 'reports.financial', revenue: 'reports.financial', collections: 'reports.financial', outstanding: 'reports.financial', 'doctor-ledger': 'reports.financial', 'patient-ledger': 'reports.financial',
    expenses: 'reports.financial', 'cash-flow': 'reports.financial', 'profit-loss': 'reports.financial', payroll: 'salary.view', cases: 'reports.operational', treatments: 'reports.operational', appointments: 'reports.operational',
  };

  async run(name: string, query: Qs): Promise<Report> {
    if (!Object.hasOwn(this.permission, name)) throw new BadRequestException('Unknown report');
    const { from, to } = range(query, monthRange()) as { from: string; to: string };
    const r = await (this as any)[`r_${name.replace('-', '_')}`]({ from, to, query } satisfies Ctx) as Report;
    if (r.from && r.to) r.period = periodOf(r.from, r.to).name;
    if (r.rows.length >= LIMIT || r.sections?.some((x) => x.rows.length >= LIMIT)) throw new BadRequestException(`This report has more than ${LIMIT} rows. Choose a shorter period.`);
    for (const x of [r, ...(r.sections ?? [])]) this.addUp(x);
    return r;
  }
  private addUp(r: Table) {
    if (!r.totals && r.columns.some((c) => c.total)) r.totals = Object.fromEntries(r.columns.filter((c) => c.total).map((c) => [c.key, money(r.rows.reduce((s, x) => s + cents(x[c.key]), 0n))]));
    return r;
  }
  private dept(q: Qs, col: string, params: unknown[]) {
    if (!q.department) return '';
    params.push(q.department);
    return ` AND ${col}=$${params.length}`;
  }

  async r_revenue({ from, to, query }: Ctx): Promise<Report> {
    const p: unknown[] = [from, to];
    const w = this.dept(query, 'department', p);
    return { title: 'Work billed', from, to, note: 'Billed value of issued invoices, less voids and credit notes on the day they were made. This is not cash received.',
      columns: [when(from, to), m('clinic', 'Clinic billed'), m('lab', 'Laboratory billed'), m('reductions', 'Voids & credits'), m('net', 'Net billed')],
      rows: named(from, to, await this.db.many(`SELECT ${group(from, to, 'revenue_date')} date, COALESCE(sum(amount) FILTER (WHERE kind='INVOICE' AND department='CLINIC'),0)::numeric(14,2) clinic, COALESCE(sum(amount) FILTER (WHERE kind='INVOICE' AND department='LAB'),0)::numeric(14,2) lab,
        COALESCE(sum(amount) FILTER (WHERE kind<>'INVOICE'),0)::numeric(14,2) reductions, sum(amount)::numeric(14,2) net FROM v_revenue WHERE revenue_date BETWEEN $1 AND $2${w} GROUP BY 1 ORDER BY 1`, p)) };
  }
  async r_collections({ from, to, query }: Ctx): Promise<Report> {
    const p: unknown[] = [from, to];
    const w = this.dept(query, 'department', p);
    return { title: 'Money received', from, to, columns: [d('date', 'Date'), t('number', 'Number'), t('payer', 'From / to'), t('department', 'Department'), t('payment_method', 'Method'), m('received', 'Received'), m('refunded', 'Refunded')],
      rows: await this.db.many(`SELECT * FROM (
          SELECT c.movement_date date, COALESCE(r.refund_number, p.payment_number) number, COALESCE(dr.full_name, pt.full_name) payer, CASE WHEN p.doctor_id IS NULL THEN 'CLINIC' ELSE 'LAB' END department, c.payment_method, c.cash_in received, c.cash_out refunded
          FROM v_cash_movements c LEFT JOIN refunds r ON c.kind='REFUND' AND r.id=c.reference_id JOIN payments p ON p.id=COALESCE(r.payment_id, c.reference_id)
          LEFT JOIN doctors dr ON dr.id=p.doctor_id LEFT JOIN patients pt ON pt.id=p.patient_id WHERE c.kind IN ('PAYMENT','REFUND')) x WHERE date BETWEEN $1 AND $2${w} ORDER BY date, number LIMIT ${LIMIT}`, p) };
  }
  async r_outstanding({ query }: Ctx): Promise<Report> {
    const p: unknown[] = [];
    const w = this.dept(query, 'i.invoice_type', p);
    return { title: 'Unpaid invoices', from: null, to: today(), note: 'Position today. Advances not yet applied to an invoice are not deducted.',
      columns: [t('invoice_number', 'Invoice'), d('invoice_date', 'Date'), t('payer', 'Owed by'), t('department', 'Department'), { key: 'days', label: 'Days', type: 'number' }, m('total_amount', 'Total'), m('settled', 'Paid & credited'), m('balance', 'Balance')],
      rows: await this.db.many(`SELECT i.invoice_number, i.invoice_date, CASE WHEN i.invoice_type='LAB' THEN d.full_name ELSE p.full_name END payer, i.invoice_type department, CURRENT_DATE-i.invoice_date days, i.total_amount, (i.total_amount-${openBalance()})::numeric(14,2) settled, ${openBalance()} balance
        FROM invoices i JOIN patients p ON p.id=i.patient_id LEFT JOIN doctors d ON d.id=i.doctor_id WHERE ${isOpen()}${w} ORDER BY i.invoice_date, i.invoice_number LIMIT ${LIMIT}`, p) };
  }
  private async ledgerReport(type: 'DOCTOR' | 'PATIENT', { from, to, query }: Ctx): Promise<Report> {
    const label = type === 'DOCTOR' ? 'Doctor' : 'Patient', id = query[`${type.toLowerCase()}_id`];
    if (id) {
      const l = await this.ledger.get(type, id, { from, to });
      const work = type === 'DOCTOR' ? await this.work(id, from, to) : new Map<string, string>();
      return { title: `${label} account: ${l.party.name}`, from, to, columns: [d('transaction_date', 'Date'), t('description', 'Details'), m('debit', 'Charges'), m('credit', 'Payments & credits'), m('balance', 'Balance', false)],
        rows: [{ transaction_date: from, description: 'Opening balance', debit: '0.00', credit: '0.00', balance: l.opening_balance }, ...l.entries.map((e) => (e.transaction_type === 'INVOICE' && work.has(e.reference_id) ? { ...e, description: `${e.description}\n${work.get(e.reference_id)}` } : e))], totals: { debit: l.total_debit, credit: l.total_credit, balance: l.closing_balance } };
    }
    const [table, col, code] = type === 'DOCTOR' ? ['doctors', 'doctor_id', 'doctor_code'] : ['patients', 'patient_id', 'patient_code'];
    const s = (expr: string, cond: string) => `COALESCE(sum(${expr}) FILTER (WHERE ${cond}),0)::numeric(14,2)`;
    // The balance is one plain sum for each person, and only the entries of these dates are looked at closely. What was owed before is the difference.
    // A patient whose account was and is empty is left out; there can be tens of thousands.
    const [closing, moved] = await Promise.all([
      this.db.many(`SELECT l.${col} party, sum(l.debit-l.credit)::numeric(14,2) closing FROM ledger_entries l WHERE l.${col} IS NOT NULL AND l.transaction_date <= $1 GROUP BY l.${col} ${type === 'PATIENT' ? 'HAVING sum(l.debit-l.credit)<>0' : ''}`, [to]),
      this.db.many(`SELECT l.${col} party, sum(l.debit-l.credit)::numeric(14,2) moved, ${s('l.debit-l.credit', "l.transaction_type IN ('INVOICE','INVOICE_VOID')")} charges, ${s('l.credit-l.debit', "l.transaction_type IN ('PAYMENT','REFUND')")} payments, ${s('l.credit', "l.transaction_type='CREDIT_NOTE'")} credits
        FROM ledger_entries l WHERE l.${col} IS NOT NULL AND l.transaction_date BETWEEN $1 AND $2 GROUP BY l.${col}`, [from, to]),
    ]);
    const end = new Map(closing.map((r) => [r.party, cents(r.closing)])), during = new Map(moved.map((r) => [r.party, r])), ids = [...new Set([...end.keys(), ...during.keys()])], rows: Row[] = [];
    if (ids.length > LIMIT && !query.whole) throw new BadRequestException(`This report has more than ${LIMIT} rows. Choose a shorter period.`);
    for (let i = 0; i < ids.length; i += 5000) for (const x of await this.db.many(`SELECT id, ${code} code, full_name AS name FROM ${table} WHERE id = ANY($1)`, [ids.slice(i, i + 5000)])) {
      const n = during.get(x.id), last = end.get(x.id) ?? 0n;
      rows.push({ code: x.code, name: x.name, opening: money(last - cents(n?.moved)), charges: n?.charges ?? '0.00', payments: n?.payments ?? '0.00', credits: n?.credits ?? '0.00', closing: money(last) });
    }
    rows.sort((x, y) => { const d = cents(y.closing) - cents(x.closing); return d > 0n ? 1 : d < 0n ? -1 : x.name.localeCompare(y.name); });
    if (type === 'DOCTOR') { // also doctors whose orders have no invoice yet
      const orders = await this.db.many("SELECT d.doctor_code code, d.full_name AS name, count(*) n FROM cases c JOIN doctors d ON d.id=c.doctor_id WHERE c.status<>'CANCELLED' AND c.received_date BETWEEN $1 AND $2 GROUP BY d.id ORDER BY d.full_name", [from, to]);
      for (const r of rows) r.orders = Number(orders.find((o) => o.code === r.code)?.n ?? 0);
      for (const o of orders) if (!rows.some((r) => r.code === o.code)) rows.push({ code: o.code, name: o.name, orders: Number(o.n), opening: '0.00', charges: '0.00', payments: '0.00', credits: '0.00', closing: '0.00' });
    }
    return { title: `${label}s`, from, to, note: 'Previous balance, plus work billed, less money received and credits, is the balance. A minus is money held in advance.',
      columns: [t('code', 'Code'), t('name', label), ...(type === 'DOCTOR' ? [{ key: 'orders', label: 'Orders', type: 'number' as const }] : []), m('opening', 'Previous balance'), m('charges', 'Work billed'), m('payments', 'Received'), m('credits', 'Credits'), m('closing', 'Balance')], rows };
  }
  /** For each laboratory invoice of a doctor: the patient, the order and the work. */
  private async work(id: string, from: string, to: string) {
    const out = new Map<string, string>();
    for (const x of await this.db.many(`SELECT i.id, c.case_number, p.full_name patient, x.description, trim_scale(x.quantity)::text units FROM invoices i JOIN invoice_items x ON x.invoice_id=i.id JOIN patients p ON p.id=i.patient_id LEFT JOIN cases c ON c.id=i.case_id
        WHERE i.invoice_type='LAB' AND i.doctor_id=$1 AND i.invoice_date BETWEEN $2 AND $3 ORDER BY i.id, x.position`, [id, from, to])) out.set(x.id, `${out.has(x.id) ? `${out.get(x.id)}, ` : `${[x.patient, x.case_number].filter(Boolean).join(', ')}: `}${x.description} x ${x.units}`);
    return out;
  }
  /** Every doctor with a balance or an entry in these dates, for printing one account each. */
  async doctorAccounts(from: string, to: string) {
    const ids = await this.db.many('SELECT d.id FROM doctors d JOIN ledger_entries l ON l.doctor_id=d.id WHERE l.transaction_date <= $2 GROUP BY d.id, d.full_name HAVING sum(l.debit-l.credit)<>0 OR count(*) FILTER (WHERE l.transaction_date >= $1)>0 ORDER BY d.full_name', [from, to]);
    if (!ids.length) throw new BadRequestException('No doctor has an account in these dates');
    if (ids.length > 200) throw new BadRequestException('More than 200 doctors have an account in these dates. Choose one doctor at a time.');
    const out: Report[] = []; for (const { id } of ids) out.push(await this.run('doctor-ledger', { from, to, doctor_id: id }));
    return out;
  }
  /** Keeps the largest balances and adds the others up on one line, so the totals stay exact and the document stays readable. */
  private largest(x: Table, who: string, most = 300): Table {
    if (x.rows.length <= most) return x;
    const rest = x.rows.slice(most - 1), one: Row = { code: '', name: `${rest.length} other ${who}` };
    for (const c of x.columns) if (c.type === 'money') one[c.key] = money(rest.reduce((n, r) => n + cents(r[c.key]), 0n)); else if (c.type === 'number') one[c.key] = rest.reduce((n, r) => n + Number(r[c.key] ?? 0), 0);
    return { ...x, rows: [...x.rows.slice(0, most - 1), one] };
  }
  /** The whole business on one document. Single entries are listed for up to a month; longer periods are added up by month. */
  async r_full({ from, to, query }: Ctx): Promise<Report> {
    const c: Ctx = { from, to, query: { ...query, department: '', doctor_id: '', patient_id: '', whole: 'yes' } }, { kind } = periodOf(from, to), short = daysIn(from, to) <= 31;
    const [pl, cash, doctors, patients, received, expenses, orders, treatments, salaries, invoices] = await Promise.all([this.r_profit_loss(c), this.r_cash_flow(c), this.r_doctor_ledger(c), this.r_patient_ledger(c), short ? this.r_collections(c) : null, short ? this.r_expenses(c) : null, short ? this.r_cases(c) : null, short ? this.r_treatments(c) : null, query.salaries === 'yes' ? this.r_payroll(c) : null,
      this.db.one("SELECT count(*) n FROM invoices WHERE issued_at IS NOT NULL AND status<>'VOID' AND invoice_date BETWEEN $1 AND $2", [from, to])]);
    const add = (x: Table, k: string) => x.rows.reduce((n, r) => n + cents(r[k]), 0n), owed = (x: Table) => x.rows.reduce((n, r) => n + (cents(r.closing) > 0n ? cents(r.closing) : 0n), 0n);
    const line = (item: string, amount: bigint, strong = false) => ({ item, amount: money(amount), strong }), got = add(cash, 'payments') - add(cash, 'refunds'), spent = add(cash, 'expenses'), paid = add(cash, 'salaries') + add(cash, 'advances');
    const billed = cents(pl.rows.find((r) => r.item === 'Total revenue')!.amount), moved = (x: Table): Table => ({ ...x, rows: x.rows.filter((r) => Number(r.orders ?? 0) || ['opening', 'charges', 'payments', 'credits', 'closing'].some((k) => cents(r[k]))) });
    const sections: Table[] = [
      { title: 'Summary', columns: [t('item', 'Item'), m('amount', 'Amount', false)], rows: [line(`Work billed (${invoices!.n} invoice${Number(invoices!.n) === 1 ? '' : 's'})`, billed), line('Money received', got), line('Expenses paid', spent), line('Salaries and advances paid', paid), line('Money left: received, less expenses and salaries', got - spent - paid, true), line('Doctors still owe', owed(doctors)), line('Patients still owe', owed(patients))] },
      { ...pl, title: 'Profit and loss' }, ...(kind === 'day' ? [] : [cash]), this.largest(moved(doctors), 'doctors'), this.largest(moved(patients), 'patients'),
      ...[orders, treatments, received, expenses].filter((x): x is Report => !!x), ...(salaries && salaries.rows.length ? [{ ...salaries, note: undefined, columns: salaries.columns.filter((x) => ['period_name', 'full_name', 'payable', 'paid_amount', 'balance'].includes(x.key)) }] : []),
    ].filter((x) => x.rows.length);
    return { title: { day: 'Daily report', month: 'Monthly report', year: 'Yearly report', dates: 'Business report' }[kind], from, to, columns: [], rows: [], sections, note: short ? undefined : 'Single orders, payments and expenses are listed in the monthly and daily reports.' };
  }
  r_doctor_ledger(c: Ctx) { return this.ledgerReport('DOCTOR', c); }
  r_patient_ledger(c: Ctx) { return this.ledgerReport('PATIENT', c); }

  async r_cases({ from, to }: Ctx): Promise<Report> {
        return { title: 'Laboratory orders', from, to, columns: [t('case_number', 'Case'), d('received_date', 'Received'), t('doctor', 'Doctor'), t('patient', 'Patient'), t('items', 'Items'), d('expected_delivery_date', 'Delivery date'), m('value', 'Value')],
      rows: await this.db.many(`SELECT c.case_number,c.received_date,d.full_name doctor,p.full_name patient,c.expected_delivery_date, string_agg(ci.particulars||' x'||trim_scale(ci.units),', ') items, COALESCE(sum(ci.line_total),0)::numeric(14,2) AS value
        FROM cases c JOIN doctors d ON d.id=c.doctor_id JOIN patients p ON p.id=c.patient_id LEFT JOIN case_items ci ON ci.case_id=c.id WHERE c.status<>'CANCELLED' AND c.received_date BETWEEN $1 AND $2 GROUP BY c.id,d.full_name,p.full_name ORDER BY c.received_date,c.case_number LIMIT ${LIMIT}`, [from, to]) };
  }
  async r_treatments({ from, to }: Ctx): Promise<Report> {
    return { title: 'Clinic treatments', from, to, columns: [d('treatment_date', 'Date'), t('patient', 'Patient'), t('doctor', 'Dentist'), t('treatment_name', 'Treatment'), t('tooth_number', 'Tooth'), t('status', 'Status'), m('value', 'Value')],
      rows: (await this.db.many(`SELECT t.treatment_date,p.full_name patient,d.full_name doctor,t.treatment_name,t.tooth_number,t.status,COALESCE((SELECT sum(line_total) FROM treatment_items WHERE treatment_id=t.id),0)::numeric(14,2) AS value
        FROM treatments t JOIN patients p ON p.id=t.patient_id JOIN doctors d ON d.id=t.doctor_id WHERE t.treatment_date BETWEEN $1 AND $2 ORDER BY 1 LIMIT ${LIMIT}`, [from, to])).map((r) => ({ ...r, tooth_number: toothText(r.tooth_number) || null })) };
  }
  async r_appointments({ from, to }: Ctx): Promise<Report> {
    return { title: 'Appointments', from, to, columns: [t('appointment_number', 'Number'), d('appointment_date', 'Date'), t('time', 'Time'), t('patient', 'Patient'), t('doctor', 'Dentist'), t('appointment_type', 'Type'), t('status', 'Status')],
      rows: await this.db.many(`SELECT a.appointment_number,a.appointment_date,to_char(a.start_time,'HH24:MI')||'-'||to_char(a.end_time,'HH24:MI') AS time,p.full_name patient,d.full_name doctor,a.appointment_type,a.status
        FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN doctors d ON d.id=a.doctor_id WHERE a.appointment_date BETWEEN $1 AND $2 ORDER BY a.appointment_date,a.start_time LIMIT ${LIMIT}`, [from, to]) };
  }
  async r_payroll({ from, to }: Ctx): Promise<Report> {
    return { title: 'Salaries', from, to, note: 'Payroll periods ending in these dates.', columns: [t('period_name', 'Period'), d('pay_date', 'Salary date'), t('full_name', 'Employee'), m('basic_salary', 'Basic'), m('additions', 'Allowances & bonus'), m('deductions', 'Deductions'), m('advance_deduction', 'Advance recovered'), m('adjustments', 'Adjustments'), m('payable', 'Net payable'), m('paid_amount', 'Paid'), m('balance', 'Balance'), t('payment_status', 'Status')],
      rows: await this.db.many(`SELECT p.period_name,p.pay_date,e.full_name,s.basic_salary,s.allowances+s.bonus additions,s.deductions,s.advance_deduction,b.adjustments,b.payable,b.paid_amount,b.balance,s.payment_status
        FROM salary_records s JOIN payroll_periods p ON p.id=s.payroll_period_id JOIN employees e ON e.id=s.employee_id JOIN v_salary_balances b ON b.salary_record_id=s.id WHERE p.end_date BETWEEN $1 AND $2 ORDER BY p.start_date,e.full_name LIMIT ${LIMIT}`, [from, to]) };
  }
  async r_expenses({ from, to, query }: Ctx): Promise<Report> {
    const p: unknown[] = [from, to];
    const w = this.dept(query, 'v.department', p);
    return { title: 'Expenses', from, to, note: 'Every saved expense. A voided expense appears again as a negative on the day it was voided.', columns: [d('date', 'Date'), t('expense_number', 'Number'), t('category', 'Category'), t('description', 'Description'), t('department', 'Department'), t('payment_method', 'Method'), t('recorded_by', 'Recorded by'), m('amount', 'Amount')],
      rows: await this.db.many(`SELECT v.posting_date date,x.expense_number,c.name category,CASE WHEN v.amount<0 THEN 'VOID: ' ELSE '' END||x.description description,v.department,v.payment_method,u.full_name recorded_by,v.amount
        FROM v_expense_postings v JOIN expenses x ON x.id=v.expense_id JOIN expense_categories c ON c.id=v.category_id LEFT JOIN users u ON u.id=x.created_by WHERE v.posting_date BETWEEN $1 AND $2${w} ORDER BY 1,2 LIMIT ${LIMIT}`, p) };
  }
  async r_cash_flow({ from, to }: Ctx): Promise<Report> {
    const s = (k: string, c: string) => `COALESCE(sum(${c}) FILTER (WHERE kind='${k}'),0)::numeric(14,2)`;
    return { title: 'Money in and out', from, to, columns: [when(from, to), m('payments', 'Payments in'), m('refunds', 'Refunds'), m('expenses', 'Expenses'), m('salaries', 'Salaries'), m('advances', 'Salary advances'), m('net', 'Net movement')],
      rows: named(from, to, await this.db.many(`SELECT ${group(from, to, 'movement_date')} date, ${s('PAYMENT', 'cash_in')} payments, ${s('REFUND', 'cash_out')} refunds, ${s('EXPENSE', 'cash_out')} expenses, ${s('SALARY', 'cash_out')} salaries, ${s('SALARY_ADVANCE', 'cash_out-cash_in')} advances, sum(cash_in-cash_out)::numeric(14,2) net FROM v_cash_movements WHERE movement_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1`, [from, to])) };
  }
  async r_profit_loss({ from, to }: Ctx): Promise<Report> {
    const [rev, exp, pay] = await Promise.all([
      this.db.many("SELECT department, sum(amount) amount FROM v_revenue WHERE revenue_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1", [from, to]),
      this.db.many('SELECT c.name, sum(v.amount) amount FROM v_expense_postings v JOIN expense_categories c ON c.id=v.category_id WHERE v.posting_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC', [from, to]),
      this.db.one('SELECT COALESCE(sum(amount),0) amount FROM v_payroll_cost WHERE cost_date BETWEEN $1 AND $2', [from, to]),
    ]);
    const get = (k: string) => rev.find((r) => r.department === k)?.amount ?? '0';
    const income = cents(get('CLINIC')) + cents(get('LAB'));
    const cost = exp.reduce((s, r) => s + cents(r.amount), 0n) + cents(pay!.amount);
    return { title: 'Profit and loss', from, to, note: `Work billed, less expenses and salaries. It is not the money in hand.${periodOf(from, to).kind === 'day' ? ' The salaries of a month are counted on its last day.' : ''}`, columns: [t('section', 'Section'), t('item', 'Item'), m('amount', 'Amount', false)],
      rows: [{ section: 'Revenue', item: 'Clinic', amount: money(cents(get('CLINIC'))) }, { section: 'Revenue', item: 'Laboratory', amount: money(cents(get('LAB'))) }, { section: 'Revenue', item: 'Total revenue', amount: money(income), strong: true },
        ...exp.map((r) => ({ section: 'Costs', item: r.name, amount: money(cents(r.amount)) })), { section: 'Costs', item: 'Salaries', amount: money(cents(pay!.amount)) }, { section: 'Costs', item: 'Total costs', amount: money(cost), strong: true }],
      totals: { section: 'Result', item: 'Net profit', amount: money(income - cost) } };
  }

  async dashboard(me: Actor) {
    const now = today(), month = now.slice(0, 8) + '01';
    const can = (p: string) => me.permissions.includes(p);
    const fin = can('reports.financial');
    const none = Promise.resolve([] as Row[]);
    const [y, mon, day] = now.split('-').map(Number), iso = (...a: [number, number, number]) => new Date(Date.UTC(...a)).toISOString().slice(0, 10);
    const days = Array.from({ length: 30 }, (_, i) => iso(y, mon - 1, day - 29 + i)), months = Array.from({ length: 12 }, (_, i) => iso(y, mon - 12 + i, 1).slice(0, 7)), lastDay = iso(y, mon, 0).slice(8);
    // A day or month in which nothing happened still has its place in the chart.
    const every = (all: string[], key: string, rows: Row[], empty: Row) => all.map((k) => rows.find((r) => r[key] === k) ?? { [key]: k, ...empty });
    const [counts, money_, trend, monthly, methods, expenses, invoices, payments, patients, cases, appts, due, owing, salary, activity] = await Promise.all([
      this.db.one(`SELECT (SELECT count(*) FROM patients WHERE status='ACTIVE') patients, (SELECT count(*) FROM cases WHERE status<>'CANCELLED') cases, (SELECT count(*) FROM cases WHERE status<>'CANCELLED' AND received_date BETWEEN $2 AND $1) cases_month,
        (SELECT count(*) FROM doctors WHERE status='ACTIVE') doctors, (SELECT count(*) FROM patients WHERE registration_date BETWEEN $2 AND $1) patients_month, (SELECT count(*) FROM invoices WHERE status NOT IN ('DRAFT','VOID')) invoices, (SELECT count(*) FROM appointments WHERE appointment_date=$1 AND status NOT IN ('CANCELLED','NO_SHOW')) appointments_today`, [now, month]),
      fin ? this.db.one(`SELECT (SELECT COALESCE(sum(cash_in-cash_out),0) FROM v_cash_movements WHERE kind IN ('PAYMENT','REFUND') AND movement_date=$1) collected_today,
        (SELECT COALESCE(sum(cash_in-cash_out),0) FROM v_cash_movements WHERE kind IN ('PAYMENT','REFUND') AND movement_date BETWEEN $2 AND $1) collected_month,
        (SELECT COALESCE(sum(${openBalance()}),0) FROM invoices i WHERE ${isOpen()}) outstanding,
        (SELECT COALESCE(sum(${openBalance()}),0) FROM invoices i WHERE ${isOpen()} AND i.invoice_type='LAB') lab_owed,
        (SELECT COALESCE(sum(cash_in-cash_out),0) FROM v_cash_movements WHERE kind IN ('PAYMENT','REFUND') AND movement_date BETWEEN $2::date-interval '1 month' AND $1::date-interval '1 month') collected_before,
        (SELECT COALESCE(sum(amount),0) FROM v_expense_postings WHERE posting_date BETWEEN $2::date-interval '1 month' AND $1::date-interval '1 month') expenses_before,
        (SELECT COALESCE(sum(amount),0) FROM v_revenue WHERE revenue_date BETWEEN $2 AND $1) billed_month,
        (SELECT COALESCE(sum(amount),0) FROM v_revenue WHERE revenue_date BETWEEN $2::date-interval '1 month' AND $1::date-interval '1 month') billed_before,
        (SELECT COALESCE(sum(cash_out-cash_in),0) FROM v_cash_movements WHERE kind IN ('SALARY','SALARY_ADVANCE') AND movement_date BETWEEN $2 AND $1) salaries_month, (SELECT COALESCE(sum(amount),0) FROM payments)-(SELECT COALESCE(sum(allocated_amount),0) FROM payment_allocations)+(SELECT COALESCE(sum(amount),0) FROM refund_allocations)-(SELECT COALESCE(sum(amount),0) FROM refunds) advances_held,
        (SELECT COALESCE(sum(amount),0) FROM v_expense_postings WHERE posting_date BETWEEN $2 AND $1) expenses_month, (SELECT COALESCE(sum(cash_in-cash_out),0) FROM v_cash_movements WHERE movement_date BETWEEN $2 AND $1) net_cash_month`, [now, month]) : null,
      fin ? this.db.many(`SELECT c.movement_date date, COALESCE(sum(c.cash_in-c.cash_out) FILTER (WHERE c.kind IN ('PAYMENT','REFUND')),0) amount, COALESCE(sum(c.cash_out-c.cash_in) FILTER (WHERE c.kind NOT IN ('PAYMENT','REFUND')),0) spent, COALESCE(sum(c.cash_out-c.cash_in) FILTER (WHERE c.kind='EXPENSE'),0) expenses FROM v_cash_movements c WHERE c.movement_date BETWEEN $1 AND $2 GROUP BY 1`, [days[0], now]).then((rows) => every(days, 'date', rows, { amount: '0', spent: '0', expenses: '0' })) : none,
      fin ? this.db.many(`SELECT to_char(r.revenue_date,'YYYY-MM') AS month, COALESCE(sum(amount) FILTER (WHERE department='CLINIC'),0) clinic, COALESCE(sum(amount) FILTER (WHERE department='LAB'),0) lab FROM v_revenue r WHERE r.revenue_date BETWEEN $1 AND $2 GROUP BY 1`, [`${months[0]}-01`, `${months[11]}-${lastDay}`]).then((rows) => every(months, 'month', rows, { clinic: '0', lab: '0' })) : none,
      fin ? this.db.many(`SELECT payment_method name, sum(cash_in-cash_out) amount FROM v_cash_movements WHERE kind IN ('PAYMENT','REFUND') AND movement_date BETWEEN $2 AND $1 GROUP BY 1 ORDER BY 2 DESC`, [now, month]) : none,
      fin ? this.db.many(`SELECT c.name, sum(v.amount) amount FROM v_expense_postings v JOIN expense_categories c ON c.id=v.category_id WHERE v.posting_date BETWEEN $2 AND $1 GROUP BY 1 HAVING sum(v.amount)<>0 ORDER BY 2 DESC LIMIT 8`, [now, month]) : none,
      can('invoices.view') ? this.db.many('SELECT i.id,i.invoice_number,i.invoice_type,i.total_amount,i.status,p.full_name patient_name,d.full_name doctor_name FROM (SELECT * FROM invoices WHERE issued_at IS NOT NULL ORDER BY issued_at DESC LIMIT 6) i JOIN patients p ON p.id=i.patient_id LEFT JOIN doctors d ON d.id=i.doctor_id ORDER BY i.issued_at DESC') : none,
      can('payments.view') ? this.db.many('SELECT p.id,p.payment_number,p.amount,p.payment_method,p.payment_date,COALESCE(d.full_name,pt.full_name) payer_name FROM payments p LEFT JOIN doctors d ON d.id=p.doctor_id LEFT JOIN patients pt ON pt.id=p.patient_id ORDER BY p.created_at DESC LIMIT 6') : none,
      can('patients.view') ? this.db.many('SELECT id,patient_code,full_name,registration_date FROM patients ORDER BY created_at DESC LIMIT 6') : none,
      can('cases.view') ? this.db.many('SELECT c.id,c.case_number,c.status,p.full_name patient_name,d.full_name doctor_name FROM (SELECT * FROM cases ORDER BY created_at DESC LIMIT 6) c JOIN patients p ON p.id=c.patient_id JOIN doctors d ON d.id=c.doctor_id ORDER BY c.created_at DESC') : none,
      can('appointments.view') ? this.db.many("SELECT a.id,a.appointment_date,left(a.start_time::text,5) start_time,a.status,p.full_name patient_name,d.full_name doctor_name FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN doctors d ON d.id=a.doctor_id WHERE a.appointment_date>=$1 AND a.status IN ('SCHEDULED','CONFIRMED','CHECKED_IN') ORDER BY a.appointment_date,a.start_time LIMIT 6", [now]) : none,
      can('cases.view') ? this.db.many("SELECT c.id,c.case_number,c.status,c.expected_delivery_date,d.full_name doctor_name FROM cases c JOIN doctors d ON d.id=c.doctor_id WHERE c.status<>'CANCELLED' AND c.expected_delivery_date>=$1 ORDER BY c.expected_delivery_date,c.case_number LIMIT 6", [now]) : none,
      fin ? this.db.many(`SELECT d.id, d.full_name, d.clinic_name, count(*) invoices, sum(${openBalance()}) balance FROM invoices i JOIN doctors d ON d.id=i.doctor_id WHERE i.invoice_type='LAB' AND ${isOpen()} GROUP BY d.id ORDER BY 5 DESC, 2 LIMIT 5`) : none,
      can('salary.view') ? this.db.one(`SELECT count(*) people, count(*) FILTER (WHERE s.payment_status='PAID') paid_people, COALESCE(sum(b.payable),0) payable, COALESCE(sum(b.paid_amount),0) paid
        FROM salary_records s JOIN payroll_periods p ON p.id=s.payroll_period_id JOIN v_salary_balances b ON b.salary_record_id=s.id WHERE $1::date BETWEEN p.start_date AND p.end_date`, [now]) : null,
      this.activity(can),
    ]);
    return { date: now, counts, financial: money_ ?? null, salary: salary ?? null, charts: { collections: trend, revenue: monthly, methods, expenses }, recent: { invoices, payments, patients, cases, appointments: appts, deliveries: due, owing, activity } };
  }
  /** The latest things that happened, limited to what this person may open. */
  private activity(can: (p: string) => boolean) {
    const parts = ([
      ['cases.view', `SELECT c.created_at at, 'CASE' kind, c.id, 'Order '||c.case_number title, d.full_name||', '||p.full_name name, NULL::numeric amount FROM (SELECT * FROM cases WHERE status<>'CANCELLED' ORDER BY created_at DESC LIMIT 6) c JOIN doctors d ON d.id=c.doctor_id JOIN patients p ON p.id=c.patient_id`],
      ['invoices.view', `SELECT i.issued_at, 'INVOICE', i.id, 'Invoice '||i.invoice_number, COALESCE(CASE WHEN i.invoice_type='LAB' THEN d.full_name END,p.full_name), i.total_amount FROM (SELECT * FROM invoices WHERE issued_at IS NOT NULL AND status<>'VOID' ORDER BY issued_at DESC LIMIT 6) i JOIN patients p ON p.id=i.patient_id LEFT JOIN doctors d ON d.id=i.doctor_id`],
      ['payments.view', `SELECT p.created_at, 'PAYMENT', p.id, 'Payment '||p.payment_number, COALESCE(d.full_name,pt.full_name), p.amount FROM payments p LEFT JOIN doctors d ON d.id=p.doctor_id LEFT JOIN patients pt ON pt.id=p.patient_id`],
      ['patients.view', `SELECT created_at, 'PATIENT', id, 'Patient registered', full_name, NULL FROM patients`],
      ['doctors.view', `SELECT created_at, 'DOCTOR', id, 'Doctor added', full_name, NULL FROM doctors`],
      ['expenses.view', `SELECT e.created_at, 'EXPENSE', e.id, 'Expense, '||c.name, e.description, e.amount FROM (SELECT * FROM expenses WHERE status<>'VOID' ORDER BY created_at DESC LIMIT 6) e JOIN expense_categories c ON c.id=e.category_id`],
      ['salary.view', `SELECT a.created_at, 'ADVANCE', a.id, 'Advance salary', e.full_name, a.amount FROM salary_advances a JOIN employees e ON e.id=a.employee_id`],
    ] as [string, string][]).filter(([p]) => can(p)).map(([, q]) => `(${q} ORDER BY 1 DESC LIMIT 6)`);
    return parts.length ? this.db.many(`${parts.join(' UNION ALL ')} ORDER BY 1 DESC LIMIT 6`) : Promise.resolve([] as Row[]);
  }
}

const cell = (c: Col, v: unknown) => (v === null || v === undefined || v === '' ? '' : c.type === 'money' ? pkr(v as string) : ['payment_method', 'department', 'status'].includes(c.key) ? words(String(v)) : String(v));

@Controller('reports')
class ReportsController {
  constructor(private reports: ReportsService, private db: Db) {}
  private allow(me: Actor, name: string) {
    const p = Object.hasOwn(this.reports.permission, name) ? this.reports.permission[name] : undefined;
    if (!p) throw new BadRequestException('Unknown report');
    if (!me.permissions.includes(p)) throw new ForbiddenException('You do not have permission to see this report');
  }
  /** Salaries are part of the full report only for those who may see them. */
  private own(me: Actor, query: Qs): Qs { return { ...query, whole: '', salaries: me.permissions.includes('salary.view') ? 'yes' : '' }; }
  @Can('dashboard.view') @Get('dashboard') dashboard(@Me() me: Actor) { return this.reports.dashboard(me); }

  /** A report's table as it is printed, with its total as the last line. */
  private table(r: Table) {
    const weight = (c: Col) => (c.type === 'money' ? 1.15 : c.type === 'date' ? 1.2 : c.type === 'number' ? 0.7 : ['department', 'payment_method', 'status'].includes(c.key) ? 0.95 : ['item', 'description', 'items'].includes(c.key) ? 2.2 : ['name', 'full_name'].includes(c.key) ? 1.8 : 1.25), all = r.columns.reduce((s, c) => s + weight(c), 0);
    const rows = r.totals ? [...r.rows, { [r.columns[0].key]: 'Total', ...r.totals }] : r.rows;
    return { columns: r.columns.map((c) => ({ key: c.key, label: c.label, width: weight(c) / all, align: c.type === 'money' || c.type === 'number' ? 'right' as const : 'left' as const })),
      rows: rows.map((x: Row, i) => { const total = !!r.totals && i === rows.length - 1; return { strong: total || !!x.strong, ...Object.fromEntries(r.columns.map((c) => [c.key, total && x[c.key] === undefined ? '' : cell(c, x[c.key])])) }; }) };
  }
  private print(me: Actor, name: string, r: Report): PdfSpec {
    const spec: PdfSpec = { type: 'REPORT', title: r.title, number: r.period, file: `${name}-${r.period ?? r.to ?? ''}`, left: r.from ? [['From', r.from], ['To', r.to]] : [['Position on', r.to]], right: [['Printed', today()], ['Printed by', me.full_name]], notes: r.note, signatures: ['@authorized'] };
    if (r.sections) return { ...spec, sections: r.sections.map((x) => ({ title: x.title, note: x.note, ...this.table(x) })) };
    return { ...spec, ...this.table(r) };
  }
  /** One doctor's account, addressed to the doctor on the laboratory's letterhead. */
  private account(me: Actor, r: Report): PdfSpec {
    const name = r.title.replace(/^Doctor account: /, ''), due = cents(r.totals!.balance);
    return { ...this.print(me, name, r), lab: true, title: 'Doctor account', party: { label: 'Doctor', name, lines: [] }, right: [['From', r.from], ['To', r.to], ['Previous balance', pkr(r.rows[0].balance)], ['Printed', today()]], rows: this.table({ ...r, totals: undefined }).rows,
      totals: [['Previous balance', pkr(r.rows[0].balance)], ['Work billed', pkr(r.totals!.debit)], ['Received and credited', pkr(r.totals!.credit)], [due < 0n ? 'Held in advance' : 'Balance to pay', pkr(money(due < 0n ? -due : due)), true]] };
  }

  /** ?report=revenue&format=xlsx|csv|pdf plus the report's own filters. For doctor-ledger, &each=true prints one account for every doctor. */
  @Can('reports.financial', 'reports.operational', 'salary.view') @Get('export')
  async export(@Me() me: Actor, @Query() query: Qs) {
    const name = query.report ?? '', format = query.format ?? 'xlsx';
    this.allow(me, name);
    if (name === 'doctor-ledger' && query.each === 'true' && format === 'pdf') {
      const { from, to } = range(query, monthRange()) as { from: string; to: string }, all = await this.reports.doctorAccounts(from, to);
      await audit(this.db, me, 'EXPORT', 'reports', 'report', null, null, { report: name, format, from, to, each: true });
      return pdfTogether(this.db, me, all.map((r) => this.account(me, r)), `doctors-${periodOf(from, to).name.replace(/\W+/g, '-')}`);
    }
    if (name === 'full' && format !== 'pdf') throw new BadRequestException('The full report can only be printed. Choose one report for Excel or CSV.');
    const r = await this.reports.run(name, this.own(me, query));
    await audit(this.db, me, 'EXPORT', 'reports', 'report', null, null, { report: name, format, from: r.from, to: r.to });
    const rows = r.totals ? [...r.rows, { [r.columns[0].key]: 'Total', ...r.totals }] : r.rows;
    const file = `${name}-${r.from ?? ''}${r.from ? '-to-' : ''}${r.to ?? ''}`;
    if (format === 'pdf') {
      return pdf(this.db, me, name === 'doctor-ledger' && query.doctor_id ? this.account(me, r) : this.print(me, name, r));
    }
    if (format === 'csv') {
      // A leading = + - @ in text would run as a formula when opened in Excel.
      const esc = (c: Col, v: unknown) => { let s = v === null || v === undefined ? '' : String(v); if (!c.type && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
      const body = [r.columns.map((c) => c.label).join(','), ...rows.map((x) => r.columns.map((c) => esc(c, x[c.key as never])).join(','))].join('\r\n');
      return new StreamableFile(Buffer.from('\ufeff' + body), { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${file}.csv"` });
    }
    if (format !== 'xlsx') throw new BadRequestException('format must be xlsx, csv or pdf');
    const data = [
      r.columns.map((c) => ({ value: c.label, fontWeight: 'bold' as const })),
      ...rows.map((x, i) => r.columns.map((c) => {
        const v = x[c.key as never] as unknown, fontWeight = r.totals && i === rows.length - 1 ? 'bold' as const : undefined;
        if (v === null || v === undefined || v === '') return null;
        return (c.type === 'money' || c.type === 'number') && !Number.isNaN(Number(v)) ? { value: Number(v), type: Number, format: c.type === 'money' ? '#,##0.00' : '0', fontWeight } : { value: String(v), type: String, fontWeight };
      })),
    ];
    const buf = await writeXlsxFile(data as any, { sheet: r.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), columns: r.columns.map((c) => ({ width: c.type ? 16 : 24 })) } as any).toBuffer();
    return new StreamableFile(buf, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', disposition: `attachment; filename="${file}.xlsx"` });
  }
  @Can('reports.financial', 'reports.operational', 'salary.view') @Get(':name')
  async report(@Me() me: Actor, @Param('name') name: string, @Query() query: Qs) { this.allow(me, name); return this.reports.run(name, this.own(me, query)); }
}
@Module({ imports: [LedgerModule], controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
