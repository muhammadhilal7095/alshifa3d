'use client';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, FileStack, HandCoins, Printer, Trash2, UserPlus, Users, Wallet } from 'lucide-react';
import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { api, fileUrl, qs, Row, useGet } from '@/lib/api';
import { addDays, fdate, label, pkr, sum, today } from '@/lib/format';
import { useMe } from '@/lib/me';
import { FieldDef, FormModal, Input, SubmitError, useSubmit } from './form';
import { Two } from './list';
import { EMPLOYEE } from './people';
import { DeleteDialog, Doomed } from './record-actions';
import { useSaved } from './saved';
import { Badge, Button, Empty, LinkButton, Loading, Modal, More, Note, Stat, Stats, useAction } from './ui';

const nextMonth = (first: string) => `${addDays(first, 32).slice(0, 8)}01`;
export const monthOf = (d: string) => new Date(`${d.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400_000), count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** How far away the salary date is, in words. */
function dueIn(d: string, done: boolean) {
  const n = days(today(), d);
  return done ? { text: 'All paid', tone: 'good' } : n < 0 ? { text: `${count(-n, 'day')} late`, tone: 'bad' } : n === 0 ? { text: 'Due today', tone: 'warn' } : { text: `In ${count(n, 'day')}`, tone: 'info' };
}

/** Monthly salary: one calendar month at a time. */
export function MonthlySalary() {
  const [month, setMonth] = useState(today().slice(0, 7)), { can } = useMe(), { data: m, error } = useGet<Row>(`/payroll/month${qs({ month })}`), now = today().slice(0, 7);
  const first = `${month}-01`, go = (d: string) => setMonth(d.slice(0, 7));
  return <div className="space-y-4">
    <div className="raised flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
      <Button variant="outline" onClick={() => go(addDays(first, -1))}><ChevronLeft size={17} />Previous<span className="max-sm:hidden"> month</span></Button>
      <div className="text-center max-sm:order-first max-sm:w-full"><h2 className="text-xl font-bold tracking-tight">{monthOf(first)}</h2>{month !== now && <button type="button" className="text-[13px] font-semibold text-brand hover:underline" onClick={() => setMonth(now)}>Go to this month</button>}</div>
      <Button variant="outline" disabled={month >= now} onClick={() => go(nextMonth(first))}>Next<span className="max-sm:hidden"> month</span><ChevronRight size={17} /></Button>
    </div>
    {error ? <Note>{error.message}</Note> : !m || m.month !== month ? <Loading /> : m.period ? <>{m.periods > 1 && <Note tone="info">This month has {m.periods} payrolls. The newest is shown; the others are under All months.</Note>}<MonthSheet p={m.period} /></> : <Prepare key={month} m={m} manage={can('salary.manage')} />}
  </div>;
}
function Prepare({ m, manage }: { m: Row; manage: boolean }) {
  const saved = useSaved(), [date, setDate] = useState<string>(m.pay_date), [add, setAdd] = useState(false);
  const s = useSubmit(() => api.post('/payroll/months', { month: m.month, pay_date: date }), (p) => saved({ title: 'Salaries prepared', name: p.period_name, amount: pkr(sum(p.records.map((r: Row) => r.payable))), lines: [['Employees', p.records.length], ['Advance cut', pkr(sum(p.records.map((r: Row) => r.advance_deduction)))], ['Salary date', fdate(p.pay_date)]] }));
  return <div className="raised rounded-xl border border-line bg-surface px-5 py-9">
    <div className="mx-auto max-w-md text-center"><span aria-hidden className="tile hue-teal mx-auto size-14 rounded-2xl"><CalendarDays size={28} /></span>
      <h3 className="mt-4 text-lg font-bold">{m.name} is not prepared yet</h3>
      {!manage ? <p className="mt-1 text-muted">The salaries of this month will show here once they are prepared.</p> : !m.employees ? <><p className="mt-1 text-muted">No employee was working in this month. Add your employees with their salary first.</p><Button className="mt-5" onClick={() => setAdd(true)}><UserPlus size={17} />Add employee</Button></>
        : <form className="mt-1" onSubmit={(e: FormEvent) => { e.preventDefault(); s.submit(); }}><p className="text-muted">{m.employees === 1 ? 'The salary of 1 employee is' : `The salaries of ${m.employees} employees are`} filled in for you, with any advance taken off. You can change them until you pay.</p>
          <div className="mx-auto mt-5 max-w-56 text-left"><Input f={{ name: 'pay_date', label: 'Salary date', type: 'date', required: true, hint: 'The day salaries are paid' }} value={date} onChange={setDate} error={s.error?.field('pay_date')} /></div>
          <div className="mt-4 space-y-4"><SubmitError s={s} /><Button type="submit" disabled={s.busy}>{s.busy ? 'Preparing…' : `Prepare ${m.name} salaries`}</Button></div></form>}</div>
    {add && <AddEmployee onClose={() => setAdd(false)} />}</div>;
}
export function AddEmployee({ onClose }: { onClose: () => void }) {
  const saved = useSaved(), [basic, setBasic] = useState('');
  return <FormModal title="Add employee" path="/employees" done="" onClose={onClose} initial={{ joining_date: today() }} transform={(v) => { setBasic(v.basic_salary); return v; }} fields={[...EMPLOYEE, { name: 'basic_salary', label: 'Basic monthly salary', type: 'money', required: true }]}
    onDone={(e) => saved({ title: 'Employee added', name: e.full_name, lines: [['Code', e.employee_code], ['Designation', e.designation], ['Joined', fdate(e.joining_date)], ['Monthly salary', basic ? pkr(basic) : null], ['Added to', e.joining_date.slice(0, 7) <= today().slice(0, 7) ? `${monthOf(today())} salaries` : null]], actions: [{ label: 'Open employee', href: `/payroll/employees/${e.id}` }] })} />;
}

const EDIT: FieldDef[] = [['allowances', 'Allowances'], ['bonus', 'Bonus'], ['deductions', 'Deductions'], ['advance_deduction', 'Advance cut']].map(([name, text]) => ({ name, label: text, type: 'money', half: true }));
const added = (r: Row) => sum([r.allowances, r.bonus, Math.max(0, Number(r.adjustments))]), less = (r: Row) => sum([r.deductions, Math.max(0, -Number(r.adjustments))]), dash = (n: unknown) => (Number(n) ? pkr(n) : '-');

/** Everything about one month's salaries. `leave` is where to go when the month is deleted. */
export function MonthSheet({ p, leave }: { p: Row; leave?: string }) {
  const { can } = useMe(), saved = useSaved(), { busy, run } = useAction(), [m, setM] = useState<{ k: string; r?: Row } | null>(null), [del, setDel] = useState<Doomed | null>(null), close = () => setM(null);
  const rs: Row[] = p.records, open = (r: Row) => !r.salary_number, manage = can('salary.manage'), adjust = can('salary.approve'), t = (k: string) => pkr(sum(rs.map((r) => r[k]))), unpaid = rs.filter((r) => Number(r.balance) > 0 || open(r)), fresh = rs.every(open), left = pkr(sum(unpaid.map((r) => r.balance))), done = rs.length > 0 && !unpaid.length, due = dueIn(p.pay_date, done), r = m?.r;
  const fill = () => run(() => api.post(`/payroll/periods/${p.id}/generate`), 'Employees added');
  const { data: methods } = useGet<string[]>('/payments/methods');
  const paid = (x: Row) => { const last = x.payments[x.payments.length - 1]; saved({ title: Number(x.balance) ? 'Part of salary paid' : 'Salary paid', name: x.full_name, amount: pkr(last.amount), lines: [['Salary for', x.period_name], ['Paid on', fdate(last.payment_date)], ['Method', label(last.payment_method)], ['Advance cut', Number(x.advance_deduction) ? pkr(x.advance_deduction) : null], ['Slip no.', x.salary_number]], total: ['Still unpaid', pkr(x.balance)], actions: [{ label: 'Print slip', icon: Printer, file: `/payroll/${x.id}/slip` }] }); };
  /** One click: everything unpaid, today, by the usual method. */
  const payNow = (x: Row) => { let done: Row; run(async () => { done = await api.post(`/payroll/${x.id}/payments`, { amount: x.balance, payment_method: methods![0], received_by: x.full_name }, crypto.randomUUID()); }).then((ok) => ok && paid(done)); };
  const head = ['Employee', 'Basic', 'Added', 'Cut', 'Advance', 'Net salary', 'Status', 'Actions'], RIGHT = ['Basic', 'Added', 'Cut', 'Advance', 'Net salary', 'Actions'];
  const cell = (h: string, x: Row) => h === 'Employee' ? <Link href={`/payroll/employees/${x.employee_id}`} className="hover:text-brand"><Two a={x.full_name} b={x.designation ?? x.employee_code} /></Link> : h === 'Basic' ? pkr(x.basic_salary) : h === 'Added' ? dash(added(x)) : h === 'Cut' ? dash(less(x)) : h === 'Advance' ? dash(x.advance_deduction) : h === 'Net salary' ? <b>{pkr(x.payable)}</b>
    : h === 'Status' ? <div><Badge value={x.payment_status} />{x.payment_status === 'PARTIAL' && <div className="num mt-0.5 whitespace-nowrap text-xs font-semibold">{pkr(x.balance)} left</div>}{x.paid_on && <div className="mt-0.5 whitespace-nowrap text-xs text-muted">{fdate(x.paid_on)}</div>}</div>
    : <div className="flex justify-end gap-1 lg:max-xl:-mx-1 lg:max-xl:gap-0 lg:max-xl:[&_a]:px-1.5 lg:max-xl:[&_button]:px-1.5">{manage && Number(x.balance) > 0 && <span className="inline-flex"><Button small className="!rounded-r-none" disabled={busy || !methods} onClick={() => payNow(x)}>Pay</Button><button type="button" aria-label={`Other amount, date or method for ${x.full_name}`} title="Other amount, date or method" className="rounded-r-lg border-l border-white/40 bg-brand px-1 text-white hover:bg-brand-dark" onClick={() => setM({ k: 'pay', r: x })}><ChevronDown size={15} /></button></span>}{manage && open(x) && !Number(x.balance) && <Button small disabled={busy} onClick={() => run(() => api.post(`/payroll/${x.id}/settle`), 'Salary closed')}>Close</Button>}{manage && open(x) && <Button small variant="ghost" onClick={() => setM({ k: 'edit', r: x })}>Edit</Button>}{x.can_undo && manage && <Button small variant="ghost" onClick={() => setM({ k: 'undo', r: x })}>Undo</Button>}{!open(x) && adjust && !(x.can_undo && Number(x.balance)) && <Button small variant="ghost" onClick={() => setM({ k: 'adjust', r: x })}>Adjust</Button>}<LinkButton small external variant="ghost" href={fileUrl(`/payroll/${x.id}/slip`)}>Slip</LinkButton></div>;
  return <div className="space-y-4">
    <div className="raised flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-x-7 gap-y-3"><div><div className="text-[13px] text-muted">Salary date</div><div className="flex items-center gap-2"><b className="num text-base">{fdate(p.pay_date)}</b><Badge tone={due.tone}>{due.text}</Badge></div></div>{rs.length > 0 && <div><div className="text-[13px] text-muted">Paid</div><b className="num text-base">{rs.length - unpaid.length} of {rs.length}</b></div>}</div>
      <div className="flex flex-wrap items-center gap-2">
        <More items={[manage && { text: 'Change salary date', icon: CalendarDays, onClick: () => setM({ k: 'date' }) }, rs.length > 0 && { text: 'Print all slips', icon: FileStack, file: fileUrl(`/payroll/periods/${p.id}/slips`) }, fresh && manage && p.end_date < today() && { text: 'Delete this month', icon: Trash2, danger: true, onClick: () => setDel({ what: 'month', name: `${p.period_name}, ${count(rs.length, 'salary').replace('salarys', 'salaries')}`, path: `/payroll/periods/${p.id}`, leave }) }]} />
        {rs.length > 0 && <LinkButton external href={fileUrl(`/payroll/periods/${p.id}/print`)}><Printer size={16} />Print salary sheet</LinkButton>}
        {manage && unpaid.length > 0 && <Button onClick={() => setM({ k: 'all' })}><HandCoins size={17} />Pay all</Button>}
      </div>
    </div>
    {p.missing > 0 && manage && <Note tone="warn"><div className="flex flex-wrap items-center justify-between gap-3"><span>{p.missing === 1 ? '1 employee is' : `${p.missing} employees are`} not in this month yet.</span><Button small variant="outline" disabled={busy} onClick={fill}>{rs.length ? 'Add missing employees' : 'Prepare salaries'}</Button></div></Note>}
    <Stats><Stat icon={Users} name="Employees" value={rs.length} /><Stat icon={Wallet} name="Net salaries" value={t('payable')} sub={`After ${t('advance_deduction')} advance cut`} /><Stat icon={HandCoins} name="Paid" value={t('paid_amount')} /><Stat icon={Clock} name="Unpaid" value={t('balance')} tone={!done && rs.length > 0 && p.pay_date < today() ? 'bad' : undefined} /></Stats>
    <div className="raised overflow-hidden rounded-xl border border-line bg-surface">{!rs.length ? <Empty>{p.missing ? 'Press Prepare salaries to fill in this month.' : <>No employees yet. Add your employees with their salary first.{manage && <div className="mt-4"><Button onClick={() => setM({ k: 'add' })}><UserPlus size={17} />Add employee</Button></div>}</>}</Empty>
      : <div className="overflow-x-auto"><table className="book cards w-full text-left"><thead><tr className="border-b border-line text-[13px]">{head.map((h) => <th key={h} scope="col" className={`whitespace-nowrap px-4 py-2 font-semibold ${RIGHT.includes(h) ? 'text-right' : ''}`}>{h}</th>)}</tr></thead><tbody>{rs.map((x) => <tr key={x.id} className="border-b border-line last:border-0">{head.map((h) => { const c = cell(h, x); return <td key={h} data-head={h} data-empty={c === '-' ? '' : undefined} className={`px-4 py-2.5 align-middle ${RIGHT.includes(h) ? 'num text-right' : ''}`}>{c}</td>; })}</tr>)}</tbody></table></div>}</div>
    {m?.k === 'add' && <AddEmployee onClose={close} />}{del && <DeleteDialog item={del} onClose={() => setDel(null)} />}
    {m?.k === 'date' && <FormModal title="Change salary date" path={`/payroll/periods/${p.id}`} method="patch" done="Salary date changed" onClose={close} initial={{ pay_date: p.pay_date }} fields={[{ name: 'pay_date', label: `Salary date for ${p.period_name}`, type: 'date', required: true, hint: 'The next month will use the same day' }]} />}
    {m?.k === 'edit' && <FormModal title={`Edit salary: ${r!.full_name}`} path={`/payroll/${r!.id}`} method="patch" onClose={close} fields={EDIT} initial={Object.fromEntries(EDIT.map((f) => [f.name, Number(r![f.name])]))}><p className="text-muted">Basic salary {pkr(r!.basic_salary)}</p></FormModal>}
    {m?.k === 'pay' && <FormModal title={`Pay ${r!.full_name}`} path={`/payroll/${r!.id}/payments`} submitLabel="Pay salary" done="" onClose={close} initial={{ amount: Number(r!.balance), payment_date: today(), received_by: r!.full_name }} fields={[{ name: 'amount', label: `Amount (up to ${pkr(r!.balance)})`, type: 'money', required: true, half: true }, { name: 'payment_method', label: 'Method', type: 'method', half: true }, { name: 'payment_date', label: 'Paid on', type: 'date', required: true, half: true }, { name: 'reference_number', label: 'Reference no.', half: true }, { name: 'received_by', label: 'Received by' }]}
      onDone={paid} />}
    {m?.k === 'undo' && <Modal title={`Undo payment: ${r!.full_name}`} onClose={close}><p>This takes back the last payment of the {p.period_name} salary, as if it was never paid. If no payment is left, any advance cut goes back too and you can edit the salary again.</p><div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={close}>Cancel</Button><Button variant="danger" disabled={busy} onClick={() => run(() => api.post(`/payroll/${r!.id}/undo`), 'Payment undone').then((ok) => ok && close())}>Undo payment</Button></div></Modal>}
    {m?.k === 'all' && <FormModal title={`Pay all: ${p.period_name}`} path={`/payroll/periods/${p.id}/pay-all`} submitLabel={`Pay ${left}`} done="" onClose={close} initial={{ payment_date: today() }} fields={[{ name: 'payment_method', label: 'Method', type: 'method', half: true }, { name: 'payment_date', label: 'Paid on', type: 'date', required: true, half: true }]}
      onDone={() => saved({ title: 'Salaries paid', name: p.period_name, amount: left, lines: [['Employees', unpaid.length], ['Salary date', fdate(p.pay_date)]], actions: [{ label: 'Print all slips', icon: Printer, file: `/payroll/periods/${p.id}/slips` }] })}><p className="text-muted">Records {left} as paid to {count(unpaid.length, 'employee')}, each their full unpaid salary. {fresh ? 'Check the amounts first: after paying' : 'After paying'}, changes need an adjustment.</p></FormModal>}
    {m?.k === 'adjust' && <FormModal title={`Adjust salary: ${r!.full_name}`} path={`/payroll/${r!.id}/adjustments`} submitLabel="Save adjustment" done="Adjustment recorded" onClose={close} transform={({ direction, ...v }) => ({ ...v, amount: direction === 'reduce' ? `-${v.amount}` : v.amount })} initial={{ direction: 'add' }} fields={[{ name: 'direction', label: 'Change', type: 'select', required: true, half: true, options: [{ value: 'add', label: 'Add to salary' }, { value: 'reduce', label: 'Reduce salary' }] }, { name: 'amount', label: 'Amount', type: 'money', required: true, half: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]}><p className="text-muted">The paid figures stay as they are. The adjustment is recorded separately with your name.</p></FormModal>}
  </div>;
}

/* Advance salary */
export const AdvanceBadge = ({ a }: { a: Row }) => <Badge tone={a.status === 'OPEN' ? 'warn' : 'good'}>{a.status === 'OPEN' ? 'Still owed' : 'Paid back'}</Badge>;
export const cutText = (a: Row) => (a.monthly_deduction ? `${pkr(a.monthly_deduction)} a month` : 'All at once');
const HOW: FieldDef = { name: 'how', label: 'How it is paid back', type: 'select', required: true, options: [{ value: 'all', label: 'All from one salary' }, { value: 'monthly', label: 'A fixed amount each month' }] };
/** The month choices, and a sentence saying what the plan means. */
function usePlan(from: string, owed: number, v: Row) {
  const months = [from]; while (months.length < 7) months.push(nextMonth(months[months.length - 1]));
  const cut = Number(v.monthly_deduction) || 0, n = v.how === 'monthly' && cut > 0 ? Math.ceil(owed / cut - 1e-9) : 0, start = v.deduct_from ? monthOf(v.deduct_from) : '';
  const text = !owed || !start ? '' : v.how === 'monthly' ? (cut > owed ? `The monthly amount cannot be more than ${pkr(owed)}.` : n ? `${pkr(cut)} is cut from each salary, starting with ${start}. It is paid back in ${n === 1 ? '1 salary' : `${n} salaries`}.` : '') : `${pkr(owed)} is cut from the ${start} salary. If that salary is too small, the rest is cut from the next one.`;
  const fields: FieldDef[] = [HOW, ...(v.how === 'monthly' ? [{ name: 'monthly_deduction', label: 'Cut each month', type: 'money', required: true, half: true } as FieldDef] : []), { name: 'deduct_from', label: 'Start with salary of', type: 'select', required: true, half: true, options: months.map((m) => ({ value: m, label: monthOf(m) })) }];
  return { fields, text, send: { monthly_deduction: v.how === 'monthly' ? v.monthly_deduction : null, deduct_from: v.deduct_from } };
}
const thisMonth = () => `${today().slice(0, 8)}01`, latest = (...d: (string | null | undefined)[]) => d.filter(Boolean).sort().pop()!;
export function GiveAdvance({ employee, onClose }: { employee?: Row; onClose: () => void }) {
  const saved = useSaved(), [who, setWho] = useState<Row | null>(employee ?? null), [v, setV] = useState<Row>({ employee_id: employee?.id ?? '', amount: '', advance_date: today(), payment_method: '', reason: '', how: 'all', monthly_deduction: '', deduct_from: latest(nextMonth(thisMonth()), employee?.next_salary) });
  const plan = usePlan(latest(thisMonth(), who?.next_salary), Number(v.amount) || 0, v), { how, ...rest } = v;
  const s = useSubmit((_, key) => api.post('/salary-advances', { ...rest, ...plan.send }, key), (a) => { onClose(); saved({ title: 'Advance given', name: a.full_name, amount: pkr(a.amount), lines: [['Advance no.', a.advance_number], ['Date', fdate(a.advance_date)], ['Method', label(a.payment_method)], ['Cut from salary', cutText(a)], ['Starts with', monthOf(a.deduct_from)]], actions: [{ label: 'Print receipt', icon: Printer, file: `/salary-advances/${a.id}/print` }] }); });
  const top: FieldDef[] = [{ name: 'employee_id', label: 'Employee', type: 'pick', pick: 'employee', required: true }], mid: FieldDef[] = [{ name: 'amount', label: 'Amount', type: 'money', required: true, half: true }, { name: 'advance_date', label: 'Date', type: 'date', required: true, half: true }, { name: 'payment_method', label: 'Method', type: 'method', half: true }, { name: 'reason', label: 'Reason', half: true }];
  const show = (fs: FieldDef[]) => fs.map((f) => <div key={f.name} className={f.half ? '' : 'sm:col-span-2'}><Input f={f} value={v[f.name]} text={who?.full_name} error={s.error?.field(f.name)} onChange={(x, r) => { setV((o) => ({ ...o, [f.name]: x })); if (f.type === 'pick') { setWho(r ?? null); setV((o) => ({ ...o, deduct_from: latest(nextMonth(thisMonth()), r?.next_salary) })); } }} /></div>);
  return <Modal title="Give advance salary" onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.submit(); }}>
    <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">{show(top)}{who && <dl className="flex flex-wrap gap-x-8 gap-y-1 rounded-lg bg-brand-soft px-3.5 py-2.5 sm:col-span-2"><div><dt className="text-xs text-muted">Monthly salary</dt><dd className="num font-semibold">{pkr(who.basic_salary)}</dd></div><div><dt className="text-xs text-muted">Advance already owed</dt><dd className="num font-semibold">{pkr(who.advance_balance)}</dd></div></dl>}{show([...mid, ...plan.fields])}</div>
    {plan.text && <Note tone="info">{plan.text}</Note>}<SubmitError s={s} />
    <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={s.busy}>{s.busy ? 'Saving…' : 'Give advance'}</Button></div></form></Modal>;
}
export function ChangePlan({ a, onClose }: { a: Row; onClose: () => void }) {
  const start = latest(thisMonth(), a.next_salary), [v, setV] = useState<Row>({ how: a.monthly_deduction ? 'monthly' : 'all', monthly_deduction: a.monthly_deduction ? Number(a.monthly_deduction) : '', deduct_from: latest(start, a.deduct_from) });
  const plan = usePlan(start, Number(a.remaining_amount), v), saved = useSaved(), s = useSubmit(() => api.patch(`/salary-advances/${a.id}`, plan.send), (x) => { onClose(); saved({ title: 'Plan changed', name: x.full_name, lines: [['Advance no.', x.advance_number], ['Cut from salary', cutText(x)], ['Starts with', monthOf(x.deduct_from)]], total: ['Still owed', pkr(x.remaining_amount)] }); });
  return <Modal title="Change how it is paid back" onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.submit(); }}><p>{a.full_name} still owes <b>{pkr(a.remaining_amount)}</b>.</p>
    <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">{plan.fields.map((f) => <div key={f.name} className={f.half ? '' : 'sm:col-span-2'}><Input f={f} value={v[f.name]} error={s.error?.field(f.name)} onChange={(x) => setV((o) => ({ ...o, [f.name]: x }))} /></div>)}</div>
    {plan.text && <Note tone="info">{plan.text}</Note>}<SubmitError s={s} /><div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={s.busy}>{s.busy ? 'Saving…' : 'Save'}</Button></div></form></Modal>;
}
export function ReceiveBack({ a, onClose }: { a: Row; onClose: () => void }) {
  const saved = useSaved();
  return <FormModal title={`Receive money from ${a.full_name}`} path={`/salary-advances/${a.id}/return`} submitLabel="Receive" done="" onClose={onClose} initial={{ amount: Number(a.remaining_amount), recovery_date: today() }} fields={[{ name: 'amount', label: `Amount (up to ${pkr(a.remaining_amount)})`, type: 'money', required: true, half: true }, { name: 'payment_method', label: 'Method', type: 'method', half: true }, { name: 'recovery_date', label: 'Date', type: 'date', required: true, half: true }]}
    onDone={(x) => { const r = x.recoveries[x.recoveries.length - 1]; saved({ title: 'Money received', name: x.full_name, amount: pkr(r.amount), lines: [['Advance no.', x.advance_number], ['Date', fdate(r.recovery_date)], ['Method', label(r.payment_method)]], total: ['Still owed', pkr(x.remaining_amount)], actions: [{ label: 'Print receipt', icon: Printer, file: `/salary-advances/${x.id}/print` }] }); }}><p className="text-muted">Use this when the employee gives the money back, so it is not cut from a salary.</p></FormModal>;
}
