'use client';
import { CalendarDays, ChevronLeft, ChevronRight, Coins, Download, Pencil, Plus, Printer, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { api, fileUrl, qs, Row, useGet } from '@/lib/api';
import { addDays, label, pkr, sum, today } from '@/lib/format';
import { useMe } from '@/lib/me';
import { Category } from './category';
import { ExpenseForm } from './expense';
import { ExpenseSaved } from './expense-saved';
import { MethodSelect, SubmitError, useSubmit } from './form';
import { DeleteDialog, Doomed, doomed, RowActions } from './record-actions';
import { Badge, Button, Card, LinkButton, Loading, Note, Stat, Stats, Table } from './ui';

/** Today's date in Pakistan. Moves to the new day by itself while the page stays open. */
function useToday() {
  const [d, setD] = useState(today);
  useEffect(() => {
    const check = () => setD(today()), h = setInterval(check, 15_000);
    document.addEventListener('visibilitychange', check); window.addEventListener('focus', check);
    return () => { clearInterval(h); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, []);
  return d;
}
const say = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const long = (d: string) => say(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// The register is a grid so that the line being typed sits exactly under the same columns as the saved ones.
const LINE = 'grid border-t border-line grid-cols-[minmax(0,1fr)_110px_72px] xl:grid-cols-[56px_minmax(0,1fr)_200px_124px_150px_130px_112px]', CELL = 'flex min-w-0 items-center border-r border-line px-3 py-2 last:border-r-0', WIDE = 'max-xl:hidden';
const Cell = ({ className = '', children, head }: { className?: string; children?: ReactNode; head?: boolean }) => <div role={head ? 'columnheader' : 'cell'} className={`${CELL} ${className}`}>{children}</div>;
const Small = ({ children }: { children: string }) => <span className="mb-1 block text-xs text-muted xl:sr-only">{children}</span>;

/** One bar for each day of the month. Click a day to open it. */
function MonthBars({ month, days, day, now, onPick }: { month: string; days: Row[]; day: string; now: string; onPick: (d: string) => void }) {
  const last = Number(addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1).slice(8)), max = Math.max(1, ...days.map((x) => Number(x.total)));
  return <div className="flex h-40">{Array.from({ length: last }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, '0')}`, v = Number(days.find((x) => x.date === d)?.total ?? 0), on = d === day, name = say(d, { weekday: 'short', day: 'numeric', month: 'short' });
    return <button key={d} type="button" disabled={d > now} aria-label={`${name}, ${pkr(v)}`} onClick={() => onPick(d)} className="group relative flex min-w-0 flex-1 flex-col rounded-md enabled:hover:bg-brand-soft/60 disabled:!cursor-default">
      <span className="flex min-h-0 w-full flex-1 items-end justify-center border-b border-line px-px"><span className={`w-full max-w-5 rounded-t ${on ? 'bg-brand' : 'bg-[#74b5b7] group-hover:bg-brand'}`} style={{ height: v > 0 ? `max(3px, ${(v / max) * 100}%)` : 0 }} /></span>
      <span className={`num py-1 text-center text-xs leading-4 ${on ? 'font-bold text-brand' : d > now ? 'text-[#8fa3a7]' : 'text-muted'} ${on || (i % 5 === 0 && Math.abs(i + 1 - Number(day.slice(8))) > 1) ? '' : 'max-sm:invisible'}`}>{i + 1}</span>
      {d <= now && <span aria-hidden className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus-visible:block ${i < 4 ? 'left-0' : i > last - 5 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>{name}<b className="ml-2">{pkr(v)}</b></span>}
    </button>; })}</div>;
}

export function DailyExpenses() {
  const { can } = useMe(), now = useToday();
  const [picked, setPicked] = useState<string | null>(null), day = picked ?? now, month = day.slice(0, 7), isToday = day === now; // null follows today
  const go = (d: string) => setPicked(!d || d >= today() ? null : d);
  const { data: cats } = useGet<Row[]>('/expense-categories'), { data: rows, error, pagination } = useGet<Row[]>(`/expenses?from=${day}&to=${day}&limit=100`);
  const { data: allDays } = useGet<Row[]>(`/expenses/daily?month=${month}`), { data: byCat } = useGet<Row[]>(`/expenses/by-category?month=${month}`);
  const [f, setF] = useState({ description: '', amount: '', category_id: '', payment_method: '', department: 'SHARED' }), [more, setMore] = useState(false), [edit, setEdit] = useState<Row | null>(null), [copy, setCopy] = useState<Row | null>(null), [del, setDel] = useState<Doomed | null>(null), first = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState<{ r: Row; from: 'line' | 'form' | 'edit' } | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }));
  // The category is chosen for every expense, so the last one is never carried over by mistake.
  const s = useSubmit((_, key) => api.post('/expenses', { ...f, expense_date: picked ?? today() }, key), (r) => { setSaved({ r, from: 'line' }); setF((o) => ({ ...o, description: '', amount: '', category_id: '' })); });
  const days = (allDays ?? []).filter((x) => x.date.startsWith(month)), t = days.find((x) => x.date === day), monthTotal = sum(days.map((x) => x.total)), manage = can('expenses.manage');
  const shown = rows?.every((r) => r.expense_date === day) ? rows : undefined, monthName = say(day, { month: 'long', year: 'numeric' });
  const share = (c: Row) => (monthTotal ? Math.round((Number(c.total) / monthTotal) * 100) : 0);
  const report = (from: string, to: string, format: string) => fileUrl(`/reports/export${qs({ report: 'expenses', from, to, format })}`);
  const total = <div role="row" className={`${LINE} bg-brand-soft font-bold`}><Cell className={WIDE} /><Cell>Total</Cell><Cell className={WIDE} /><Cell className={WIDE} /><Cell className={WIDE} /><Cell className="num justify-end whitespace-nowrap">{pkr(t?.total)}</Cell><Cell /></div>;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" aria-label="Day before" className="!px-2.5" onClick={() => go(addDays(day, -1))}><ChevronLeft size={18} /></Button>
      <input type="date" aria-label="Go to date" className="control !w-auto" max={now} value={day} onChange={(e) => go(e.target.value)} />
      <Button variant="outline" aria-label="Day after" className="!px-2.5" disabled={day >= now} onClick={() => go(addDays(day, 1))}><ChevronRight size={18} /></Button>
      {picked && <Button variant="outline" onClick={() => setPicked(null)}>Back to today</Button>}
      <h2 className="mx-1 text-lg font-bold tracking-tight" aria-live="polite">{isToday && 'Today, '}{long(day)}</h2>
      {can('reports.financial') && <div className="flex gap-2 sm:ml-auto"><LinkButton external href={report(day, day, 'pdf')}><Printer size={16} />Print day</LinkButton><LinkButton external href={report(`${month}-01`, month === now.slice(0, 7) ? now : addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1), 'xlsx')}><Download size={16} />Month in Excel</LinkButton></div>}
    </div>
    <Stats className="grid-cols-1 sm:grid-cols-3"><Stat icon={Coins} name={isToday ? 'Spent today' : 'Spent this day'} value={pkr(t?.total)} sub={`${t?.count ?? 0} ${t?.count === 1 ? 'entry' : 'entries'}`} /><Stat icon={CalendarDays} name={`Spent in ${monthName}`} value={pkr(monthTotal)} sub={`On ${days.length} ${days.length === 1 ? 'day' : 'days'}`} /><Stat icon={TrendingUp} name="Daily average" value={pkr(days.length ? Math.round(monthTotal / days.length) : 0)} sub="On days with expenses" /></Stats>

    <section className="raised overflow-hidden rounded-xl border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><h3 className="text-[15px] font-semibold">Expense register</h3>{manage && <Button onClick={() => setMore(true)}><Plus size={17} />Add expense</Button>}</header>
      <div className="relative">
        <div className={`${LINE} bg-brand text-[13px] font-semibold text-white max-xl:hidden [&>*]:border-white/20`} aria-hidden>{['No.', 'Particulars', 'Category', 'Department', 'Paid by'].map((h) => <Cell key={h} head>{h}</Cell>)}<Cell head className="justify-end">Amount (Rs.)</Cell><Cell head /></div>
        {manage && <form aria-label="New expense" className="border-t border-line bg-[#eef8f7] max-xl:grid max-xl:grid-cols-2 max-xl:gap-3 max-xl:p-4 xl:grid xl:grid-cols-[56px_minmax(0,1fr)_200px_124px_150px_130px_112px] [&>*]:min-w-0 xl:[&>*]:border-r xl:[&>*]:border-line xl:[&>*]:p-1.5 xl:[&>*:last-child]:border-r-0" onSubmit={(e) => { e.preventDefault(); s.submit(); }}>
          <span className="flex items-center justify-center text-[13px] font-semibold text-brand max-xl:hidden">New</span>
          <label className="max-xl:col-span-2"><Small>Particulars</Small><input ref={first} className="control" required autoComplete="off" maxLength={500} placeholder="What was it for?" value={f.description} onChange={set('description')} /></label>
          <label className="max-xl:order-1"><Small>Category</Small><select className="control" required value={f.category_id} onChange={set('category_id')}><option value="" disabled>Choose…</option>{(cats ?? []).filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="max-xl:order-2"><Small>Department</Small><select className="control" value={f.department} onChange={set('department')}>{['CLINIC', 'LAB', 'SHARED'].map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label className="max-xl:order-3"><Small>Paid by</Small><MethodSelect value={f.payment_method} onChange={(v) => setF((o) => ({ ...o, payment_method: v }))} /></label>
          <label><Small>Amount (Rs.)</Small><input type="number" inputMode="decimal" min="0.01" step="0.01" className="control num text-right font-semibold" placeholder="0" required value={f.amount} onChange={set('amount')} /></label>
          <div className="max-xl:order-4 max-xl:col-span-2"><Button type="submit" aria-label="Save expense" className="w-full !px-2" disabled={s.busy}>{s.busy ? '…' : 'Save'}</Button></div>
        </form>}
        {s.error && <div className="border-t border-line p-3"><SubmitError s={s} /></div>}
        {error ? <div className="border-t border-line p-4"><Note>{error.message}</Note></div> : !shown ? <Loading /> : <div role="table" aria-label={`Expenses on ${long(day)}`}>
          <div role="row" className="sr-only">{['Number', 'Particulars', 'Category', 'Department', 'Paid by', 'Amount', 'Action'].map((h) => <span key={h} role="columnheader">{h}</span>)}</div>
          {shown.map((r) => { const gone = r.status === 'VOID', cut = gone ? 'text-muted line-through' : ''; return <div role="row" key={r.id} className={`${LINE} hover:bg-brand-soft/50`}>
            <Cell className={`num text-muted ${WIDE}`}>{Number(r.expense_number.split('-').pop())}</Cell>
            <Cell><div className="min-w-0"><Link href={`/expenses/${r.id}`} title={r.expense_number} className={`block truncate font-medium hover:text-brand hover:underline ${cut}`}>{r.description}</Link><div className="truncate text-xs text-muted"><span className="xl:hidden">{r.category_name}, {label(r.payment_method)}{r.vendor_name && ', '}</span>{r.vendor_name}</div></div></Cell>
            <Cell className={WIDE}><Category name={r.category_name} /></Cell><Cell className={WIDE}>{label(r.department)}</Cell><Cell className={WIDE}>{label(r.payment_method)}</Cell>
            <Cell className={`num justify-end whitespace-nowrap font-medium ${cut}`}>{pkr(r.amount)}</Cell>
            <Cell className="justify-center !px-1">{gone ? <Badge value="VOID" /> : manage && <RowActions wrap name={r.description} onCopy={() => setCopy(r)} onDelete={can('expenses.approve') ? () => setDel(doomed.expense(r)) : undefined}><button type="button" title="Edit" aria-label={`Edit ${r.description}`} className="inline-grid size-8 place-items-center rounded-lg text-brand hover:bg-brand-soft" onClick={() => setEdit(r)}><Pencil size={16} /></button></RowActions>}</Cell></div>; })}
          {!shown.length && <div className="border-t border-line px-4 py-6 text-center text-muted">{isToday ? 'No expenses today yet.' : 'No expenses for this day.'}{manage && ' Type the first one on the line above.'}</div>}
          {total}</div>}
        {(pagination?.pages ?? 1) > 1 && <p className="border-t border-line px-4 py-2 text-muted">Showing the latest 100. See the rest under All expenses.</p>}
      </div>
    </section>

    <Card title={`Spending each day in ${monthName}`} action={<div className="flex gap-1.5"><Button small variant="outline" onClick={() => go(addDays(`${month}-01`, -1))}><ChevronLeft size={15} />Previous month</Button><Button small variant="outline" disabled={month >= now.slice(0, 7)} onClick={() => go(addDays(`${addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1))}>Next month<ChevronRight size={15} /></Button></div>}>{!allDays ? <Loading /> : days.length ? <MonthBars month={month} days={days} day={day} now={now} onPick={go} /> : <p className="py-8 text-center text-muted">No expenses in {monthName}.</p>}</Card>
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title={`${monthName} by day`} flush>{!allDays ? <Loading /> : <Table head={['Date', ['Entries', 'right'], ['Amount', 'right']]}>{days.map((x) => <tr key={x.date} className={x.date === day ? 'font-semibold' : ''}><td><button type="button" className="text-brand hover:underline" aria-current={x.date === day ? 'date' : undefined} onClick={() => go(x.date)}>{say(x.date, { weekday: 'short', day: 'numeric', month: 'short' })}</button></td><td className="num text-right">{x.count}</td><td className="num text-right">{pkr(x.total)}</td></tr>)}<tr className="!bg-brand-soft font-semibold"><td>Total</td><td className="num text-right">{days.reduce((n, x) => n + x.count, 0)}</td><td className="num text-right">{pkr(monthTotal)}</td></tr></Table>}</Card>
      <Card title={`${monthName} by category`} flush>{!byCat ? <Loading /> : <Table head={['Category', ['Share', 'right'], ['Amount', 'right']]}>{byCat.map((c) => <tr key={c.id}><td><Category name={c.name} /></td><td className="num"><div className="flex items-center justify-end gap-2.5"><span aria-hidden className="h-2 w-24 rounded-r bg-canvas max-sm:hidden"><span className="block h-2 rounded-r bg-brand" style={{ width: `${share(c)}%` }} /></span><span className="w-9 text-right">{share(c)}%</span></div></td><td className="num text-right">{pkr(c.total)}</td></tr>)}<tr className="!bg-brand-soft font-semibold"><td>Total</td><td /><td className="num text-right">{pkr(sum(byCat.map((c) => c.total)))}</td></tr></Table>}</Card>
    </div>
    {edit && <ExpenseForm quiet existing={edit} onDone={(r) => setSaved({ r, from: 'edit' })} onClose={() => setEdit(null)} />}
    {copy && <ExpenseForm quiet copy={copy} date={day} onDone={(r) => setSaved({ r, from: 'form' })} onClose={() => setCopy(null)} />}{del && <DeleteDialog item={del} onClose={() => setDel(null)} />}
    {more && <ExpenseForm quiet date={day} onDone={(r) => setSaved({ r, from: 'form' })} onClose={() => setMore(false)} />}
    {saved && <ExpenseSaved expense={saved.r} edited={saved.from === 'edit'} dayTotal={saved.r.expense_date === day && t ? pkr(t.total) : undefined} onClose={() => setSaved(null)} onAnother={() => { const { from } = saved; setSaved(null); if (from === 'form') setMore(true); else setTimeout(() => first.current?.focus()); }} />}
  </div>;
}
