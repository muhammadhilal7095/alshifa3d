'use client';
import { Activity, AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, Banknote, BarChart3, CalendarDays, CalendarPlus, Check, ClipboardList, Coins, CreditCard, FileText, FlaskConical, HandCoins, LucideIcon, Receipt, Rocket, Scale, TrendingUp, Truck, UserPlus, UserRound, Wallet } from 'lucide-react';
import Link from 'next/link';
import { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Tooth } from '@/components/brand';
import { Badge, Card, Empty, LinkButton, Loading, Note } from '@/components/ui';
import { Row, useGet } from '@/lib/api';
import { compact, fdate, fdatetime, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';

// Checked for colour-blind readers. A colour always means the same thing: received, spent, clinic, laboratory.
const IN = '#0b6e75', OUT = '#c77700', CLINIC = '#257de0', LAB = '#f47230', TICK = { fill: '#50666c', fontSize: 12 };
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const day = (v: string) => fdate(v).slice(0, 6);
const link = 'text-[13px] font-semibold text-brand hover:underline';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Tip({ active, payload, label: l, name }: any) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-lg border border-line bg-surface px-3 py-2 shadow-lg"><div className="mb-1 text-xs text-muted">{name(l)}</div>{payload.map((p: any) => <div key={p.dataKey} className="num flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}<b className="ml-auto pl-3 font-semibold">{pkr(p.value)}</b></div>)}</div>;
}
const Key = ({ colour, children }: { colour: string; children: ReactNode }) => <span className="flex items-center gap-1.5 text-[13px]"><i className="size-2.5 rounded-sm" style={{ background: colour }} />{children}</span>;
/** Two measures side by side for each day or month. */
function Pairs({ data, x, name, bars, gap }: { data: Row[]; x: string; name: (v: string) => string; bars: [string, string, string][]; gap: number }) {
  const empty = !data.some((r) => bars.some(([k]) => r[k]));
  return <div className="relative h-64"><ResponsiveContainer><BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="#e0eaeb" /><XAxis dataKey={x} tick={TICK} tickLine={false} axisLine={{ stroke: '#c8d8da' }} tickFormatter={name} minTickGap={gap} /><YAxis tick={TICK} tickLine={false} axisLine={false} width={44} tickFormatter={compact} domain={empty ? [0, 10000] : undefined} /><Tooltip content={<Tip name={x === 'date' ? fdate : month} />} cursor={{ fill: '#eef5f5' }} />{bars.map(([k, text, fill]) => <Bar key={k} dataKey={k} name={text} fill={fill} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />)}</BarChart></ResponsiveContainer>
    {empty && <p className="absolute inset-0 grid place-items-center pb-6 pl-11 text-center"><span className="rounded-lg border border-line bg-surface px-4 py-2 text-muted">The chart fills itself as you work.</span></p>}</div>;
}
/** One measure, so one hue, with the amount written on every line. */
function Bars({ rows }: { rows: Row[] }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.amount)));
  return <ul className="space-y-3.5">{rows.map((r) => <li key={r.name}><div className="mb-1.5 flex justify-between gap-3"><span className="truncate">{r.name}</span><span className="num font-semibold">{pkr(r.amount)}</span></div><div className="h-2 rounded-r bg-canvas"><div className="h-2 rounded-r" style={{ width: `${Math.max(0, (Number(r.amount) / max) * 100)}%`, background: IN }} /></div></li>)}</ul>;
}
function Spark({ values, colour }: { values: number[]; colour: string }) {
  const max = Math.max(...values, 1), at = values.map((v, i) => `${(i / (values.length - 1)) * 100},${27 - (Math.max(0, v) / max) * 24}`).join(' ');
  return <svg aria-hidden viewBox="0 0 100 28" preserveAspectRatio="none" className="mt-3 h-8 w-full"><polygon points={`0,28 ${at} 100,28`} fill={colour} opacity="0.13" /><polyline points={at} fill="none" stroke={colour} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
}
/** Compared with the same days of last month, so an unfinished month is judged fairly. */
function Change({ now, before, good }: { now: unknown; before: unknown; good?: 'up' }) {
  const a = Number(now), b = Number(before);
  if (b <= 0) return <span className="text-xs text-muted">No figure for last month</span>;
  const p = Math.round(((a - b) / b) * 100), Icon = p < 0 ? ArrowDownRight : ArrowUpRight;
  return <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">{p ? <b className={`num inline-flex items-center gap-0.5 font-semibold ${good ? (p > 0 ? 'text-good' : 'text-bad') : 'text-ink'}`}><Icon size={14} />{Math.abs(p)}% {p > 0 ? 'more' : 'less'}</b> : <b className="font-semibold text-ink">The same</b>}{p ? 'than' : 'as'} last month by this date</span>;
}
function Figure({ name, value, icon: Icon, hue, href, children }: { name: string; value: string; icon: LucideIcon; hue: string; href: string; children: ReactNode }) {
  return <Link href={href} className={`figure raised ${hue} flex min-w-0 flex-col rounded-xl border border-line p-4 transition hover:-translate-y-0.5 hover:border-brand`}><span className="flex items-center gap-3"><span aria-hidden className="tile size-10 rounded-lg"><Icon size={20} strokeWidth={1.9} /></span><span className="font-medium leading-tight text-muted">{name}</span></span><span className={`num mb-1 mt-3 font-bold leading-tight tracking-tight ${value.length > 13 ? 'text-xl' : 'text-[26px]'}`}>{value}</span>{children}</Link>;
}

const JOBS: [string, string, LucideIcon, string][] = [
  ['/laboratory?new=1', 'New lab case', FlaskConical, 'cases.manage'], ['/pos', 'New invoice', Receipt, 'invoices.create'],
  ['/patients?new=1', 'Register patient', UserPlus, 'patients.create'], ['/appointments?new=1', 'Book appointment', CalendarPlus, 'appointments.manage'], ['/monthly-sheet', 'Doctor sheet', ClipboardList, 'ledgers.view'], ['/expenses', 'Add expense', Banknote, 'expenses.manage'],
];
const hello = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Karachi' }).format(new Date())); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
function Welcome({ d }: { d: Row }) {
  const { me, can } = useMe(), t = d.charts.collections.at(-1);
  const now: [string, string][] = [...(t ? [['Received today', pkr(t.amount)], ['Spent today', pkr(t.spent)]] as [string, string][] : []), ...(can('appointments.view') ? [['Appointments today', String(d.counts.appointments_today)] as [string, string]] : [])];
  return <section className="band raised mb-5 overflow-hidden p-4 sm:p-6">
    <Tooth className="pointer-events-none absolute -right-8 -top-12 w-64 text-brand opacity-[0.08]" />
    <div className="relative flex flex-wrap items-center justify-between gap-x-8 gap-y-4"><div><h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-[28px]">{hello()}, {me.name}</h1><p className="mt-1 text-muted">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</p></div>
      {now.length > 0 && <dl className="flex flex-wrap gap-y-3 max-sm:gap-x-7">{now.map(([k, v], i) => <div key={k} className={i ? 'sm:ml-6 sm:border-l sm:border-[#a9cccd] sm:pl-6' : ''}><dt className="text-[13px] text-muted">{k}</dt><dd className="num text-xl font-bold leading-tight">{v}</dd></div>)}</dl>}</div>
    <nav aria-label="Common jobs" className="hues relative mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{JOBS.filter((j) => can(j[3])).map(([href, text, Icon]) => <Link key={href} href={href} className="raised flex items-center gap-2.5 rounded-xl border border-line bg-surface p-2.5 font-semibold leading-tight transition hover:-translate-y-0.5 hover:border-brand hover:text-brand"><span aria-hidden className="tile size-10 rounded-lg"><Icon size={20} strokeWidth={1.9} /></span>{text}</Link>)}</nav>
  </section>;
}
/** Shown until the first invoice is issued: what to set up, in order. */
function Start({ c }: { c: Row }) {
  const { pagination: services } = useGet('/services?limit=1');
  const steps: [string, string, string, boolean][] = [
    ['Work and prices', 'What you make and its price', '/settings', !!services?.total], ['Doctors', 'Who sends you work', '/doctors?new=1', c.doctors > 0], ['Patients', 'A name is enough', '/patients?new=1', c.patients > 0],
    ['First lab order', 'Choose the work and teeth', '/laboratory?new=1', c.cases > 0], ['First invoice', 'Open the order and create it', '/laboratory', c.invoices > 0],
  ];
  const next = steps.findIndex((s) => !s[3]), done = steps.filter((s) => s[3]).length;
  return <Card className="mb-5" icon={Rocket} title="Finish setting up" sub="This box goes away after your first invoice." action={<div className="flex items-center gap-3"><span className="num text-[13px] font-semibold">{done} of 5 done</span><span aria-hidden className="h-2 w-28 overflow-hidden rounded-full bg-brand-soft"><span className="block h-full rounded-full bg-brand" style={{ width: `${done * 20}%` }} /></span></div>} flush>
    <ol className="grid divide-line max-lg:divide-y lg:grid-cols-5 lg:divide-x">{steps.map(([title, text, href, ok], i) => <li key={title}><Link href={href} className={`flex h-full items-center gap-3 px-4 py-3.5 hover:bg-brand-soft/60 ${ok ? 'text-muted' : ''}`}><span className={`grid size-8 shrink-0 place-items-center rounded-full font-semibold ${ok ? 'bg-good-soft text-good' : i === next ? 'bg-brand text-white' : 'bg-brand-soft text-brand'}`}>{ok ? <Check size={18} aria-label="Done" /> : i + 1}</span><span className="min-w-0"><span className="block font-semibold leading-tight">{title}</span><span className="block text-xs leading-snug text-muted">{text}</span></span></Link></li>)}</ol></Card>;
}
/** This month as a page of an account book. */
function Account({ f }: { f: Row }) {
  const net = Number(f.net_cash_month), lines: [string, string, string][] = [['Received from doctors and patients', pkr(f.collected_month), ''], ['Expenses', pkr(f.expenses_month), 'less'], ['Salaries and advances', pkr(f.salaries_month), 'less']];
  return <Card icon={Scale} title="This month’s account" sub="Money that came in and went out" action={<Link href="/reports?report=cash-flow" className={link}>Report</Link>} className="flex flex-col [&>div]:flex [&>div]:flex-1 [&>div]:flex-col" flush>
    <dl className="flex flex-1 flex-col divide-y divide-line">{lines.map(([k, v, less]) => <div key={k} className="flex flex-1 items-center justify-between gap-3 px-4 py-3"><dt>{k}{less && <span className="block text-xs text-muted">Taken away</span>}</dt><dd className="num whitespace-nowrap text-base font-semibold">{less && '− '}{v}</dd></div>)}</dl>
    <div className="flex items-center justify-between gap-3 rounded-b-[11px] border-t-2 border-brand bg-brand-soft px-4 py-4"><span className="font-semibold">{net < 0 ? 'Short this month' : 'Left this month'}</span><span className={`num whitespace-nowrap text-xl font-bold ${net < 0 ? 'text-bad' : 'text-brand-dark'}`}>{pkr(Math.abs(net))}</span></div></Card>;
}
const STAGES: [string, string][] = [['NEW', 'Received'], ['IN_PROGRESS', 'In progress'], ['TRIAL', 'Trial'], ['READY', 'Ready'], ['DELIVERED', 'Delivered']];
function Work({ rows, late }: { rows: Row[]; late: number }) {
  const n = (k: string) => Number(rows.find((r) => r.name === k)?.count ?? 0), all = STAGES.reduce((s, [k]) => s + n(k), 0), held = n('ON_HOLD');
  return <Card icon={FlaskConical} title="Laboratory work" sub="Where every order is now" action={<div className="flex items-center gap-3">{held > 0 && <Badge tone="warn">{held} on hold</Badge>}{late > 0 && <Badge tone="bad">{late} late</Badge>}<Link href="/laboratory" className={link}>All orders</Link></div>} flush>
    <ol className="grid grid-cols-2 sm:grid-cols-5">{STAGES.map(([k, text], i) => <li key={k} className="border-line max-sm:border-b max-sm:odd:border-r sm:[&:not(:last-child)]:border-r"><Link href={`/laboratory?status=${k}`} className="block px-4 py-4 hover:bg-brand-soft/60"><span className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">{text}{i < 4 && <ArrowRight size={15} aria-hidden className="text-[#8fabae] max-sm:hidden" />}</span><span className="num mt-1 block text-[26px] font-bold leading-tight">{n(k)}</span><span aria-hidden className="mt-2.5 block h-2 rounded-r bg-canvas"><span className="block h-2 rounded-r bg-brand" style={{ width: `${all ? (n(k) / all) * 100 : 0}%` }} /></span></Link></li>)}</ol></Card>;
}
type Line = [href: string, title: ReactNode, sub: ReactNode, side: ReactNode, icon?: LucideIcon, hue?: string];
function List({ title, sub, icon, all, rows, row, empty, add }: { title: string; sub: string; icon: LucideIcon; all?: string; rows: Row[]; row: (r: Row) => Line; empty: string; add?: [string, string] }) {
  return <Card title={title} sub={sub} icon={icon} action={all && rows.length > 0 && <Link href={all} className={link}>View all</Link>} flush>{rows.length ? <ul className="divide-y divide-line">{rows.map((r) => { const [href, a, b, c, Icon, hue] = row(r); return <li key={`${r.kind ?? ''}${r.id}`}><Link href={href} className="flex items-center gap-3 px-4 py-2.5 last:rounded-b-xl hover:bg-brand-soft/60">{Icon && <span aria-hidden className={`tile size-9 rounded-lg ${hue}`}><Icon size={17} strokeWidth={1.9} /></span>}<span className="min-w-0 flex-1"><span className="block truncate font-medium">{a}</span><span className="block truncate text-xs text-muted">{b}</span></span><span className="num shrink-0 text-right">{c}</span></Link></li>; })}</ul> : <Empty small icon={icon}><p>{empty}</p>{add && <div className="mt-3"><LinkButton small href={add[0]}>{add[1]}</LinkButton></div>}</Empty>}</Card>;
}
const KIND: Record<string, [LucideIcon, string, (id: string) => string]> = {
  CASE: [FlaskConical, 'hue-teal', (id) => `/laboratory/${id}`], INVOICE: [FileText, 'hue-blue', (id) => `/invoices/${id}`], PAYMENT: [HandCoins, 'hue-teal', (id) => `/payments/${id}`], PATIENT: [UserPlus, 'hue-violet', (id) => `/patients/${id}`],
  DOCTOR: [UserRound, 'hue-blue', (id) => `/doctors/${id}`], EXPENSE: [Banknote, 'hue-amber', (id) => `/expenses/${id}`], ADVANCE: [Wallet, 'hue-pink', () => '/payroll'],
};

export default function Dashboard() {
  const { can } = useMe();
  const { data: d, error } = useGet('/reports/dashboard');
  if (error) return <Note>{error.message}</Note>;
  if (!d) return <Loading />;
  const f = d.financial, c = d.counts, ch = d.charts, s = d.salary;
  const daily = ch.collections.map((r: Row) => ({ date: r.date, amount: Number(r.amount), spent: Number(r.spent), expenses: Number(r.expenses) })), revenue = ch.revenue.map((r: Row) => ({ month: r.month, clinic: Number(r.clinic), lab: Number(r.lab) }));
  const owed = f && Number(f.outstanding), three = 'mt-5 grid gap-5 md:grid-cols-[repeat(auto-fit,minmax(300px,1fr))]', paid = s && Number(s.payable) > 0 ? Math.min(100, (Number(s.paid) / Number(s.payable)) * 100) : 0;
  return (
    <div className="page">
      <Welcome d={d} />
      {!c.invoices && can('services.manage') && can('doctors.manage') && <Start c={c} />}
      {f && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Figure name="Received this month" value={pkr(f.collected_month)} icon={Coins} hue="hue-teal" href="/reports?report=collections"><Change now={f.collected_month} before={f.collected_before} good="up" /><Spark values={daily.map((r: Row) => r.amount)} colour={IN} /></Figure>
          <Figure name="Billed this month" value={pkr(f.billed_month)} icon={TrendingUp} hue="hue-blue" href="/reports?report=revenue"><Change now={f.billed_month} before={f.billed_before} good="up" /><Spark values={revenue.map((r: Row) => r.clinic + r.lab)} colour={CLINIC} /></Figure>
          <Figure name="Still to be paid to you" value={pkr(f.outstanding)} icon={AlertCircle} hue={owed > 0 ? 'hue-alert' : 'hue-violet'} href="/reports?report=outstanding"><span className="text-xs text-muted">{Number(f.advances_held) > 0 ? `${pkr(f.advances_held)} held in advance` : owed > 0 ? 'Billed but not yet paid' : 'Nobody owes you anything'}</span><span className="mt-auto grid grid-cols-2 gap-3 pt-3 text-xs"><span className="text-muted">Doctors<b className="num block text-[13px] font-semibold text-ink">{pkr(f.lab_owed)}</b></span><span className="text-muted">Patients<b className="num block text-[13px] font-semibold text-ink">{pkr(owed - Number(f.lab_owed))}</b></span></span></Figure>
          <Figure name="Expenses this month" value={pkr(f.expenses_month)} icon={Banknote} hue="hue-amber" href="/expenses"><Change now={f.expenses_month} before={f.expenses_before} /><Spark values={daily.map((r: Row) => r.expenses)} colour={OUT} /></Figure>
        </div>
        <div className="mt-5 grid gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2" icon={BarChart3} title="Money in and out" sub="Each day, last 30 days" action={<div className="flex flex-wrap items-center gap-4"><Key colour={IN}>Received</Key><Key colour={OUT}>Spent</Key><Link href="/reports?report=cash-flow" className={link}>View table</Link></div>}><Pairs data={daily} x="date" name={day} gap={36} bars={[['amount', 'Received', IN], ['spent', 'Spent', OUT]]} /></Card>
          <Account f={f} />
        </div></>}
      {can('cases.view') && <div className="mt-5"><Work rows={ch.case_status} late={Number(c.overdue_cases)} /></div>}
      {f && <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" icon={TrendingUp} title="Work billed" sub="Each month, last 12 months" action={<div className="flex flex-wrap items-center gap-4"><Key colour={CLINIC}>Clinic</Key><Key colour={LAB}>Laboratory</Key><Link href="/reports?report=revenue" className={link}>View table</Link></div>}><Pairs data={revenue} x="month" name={(m) => month(m).slice(0, 3)} gap={2} bars={[['clinic', 'Clinic', CLINIC], ['lab', 'Laboratory', LAB]]} /></Card>
        <List title="Doctors who owe you" sub="Largest balance first" icon={UserRound} all="/reports?report=outstanding" rows={d.recent.owing} empty="No doctor owes you anything." row={(r) => [`/doctors/${r.id}`, r.full_name, `${plural(Number(r.invoices), 'invoice')} not paid`, <b key="b" className="font-semibold text-bad">{pkr(r.balance)}</b>]} />
      </div>}
      <div className={three}>
        <List title="Recent activity" sub="The latest entries" icon={Activity} rows={d.recent.activity} empty="Everything you enter is listed here." row={(r) => { const [Icon, hue, to] = KIND[r.kind]; return [to(r.id), r.title, r.name, <>{r.amount !== null && <b className="block font-semibold">{pkr(r.amount)}</b>}<span className="text-xs text-muted">{fdatetime(r.at).replace(/ \d{4},/, ',')}</span></>, Icon, hue]; }} />
        {can('cases.view') && <List title="Next deliveries" sub="Orders to send out" icon={Truck} all="/laboratory" rows={d.recent.deliveries} empty="No order is waiting for delivery." add={can('cases.manage') ? ['/laboratory?new=1', 'New lab case'] : undefined} row={(r) => [`/laboratory/${r.id}`, r.case_number, r.doctor_name, r.overdue ? <Badge tone="bad">Late</Badge> : r.expected_delivery_date ? day(r.expected_delivery_date) : 'No date']} />}
        {can('appointments.view') && <List title="Upcoming appointments" sub="Who is coming next" icon={CalendarDays} all="/appointments" rows={d.recent.appointments} empty="No appointments are booked." add={can('appointments.manage') ? ['/appointments?new=1', 'Book appointment'] : undefined} row={(r) => ['/appointments', r.patient_name, r.doctor_name ?? 'No dentist assigned', <><span className="block font-medium">{r.start_time}</span><span className="text-xs text-muted">{day(r.appointment_date)}</span></>]} />}
      </div>
      {(f || s) && <div className={three}>
        {f && <Card icon={Banknote} title="Where the money went" sub="Largest expenses this month" action={<Link href="/expenses" className={link}>Expenses</Link>}>{ch.expenses.length ? <Bars rows={ch.expenses.slice(0, 5)} /> : <Empty small icon={Banknote}>No expenses this month yet.</Empty>}</Card>}
        {f && <Card icon={CreditCard} title="How you were paid" sub="Received this month">{ch.methods.length ? <Bars rows={ch.methods.map((r: Row) => ({ ...r, name: label(r.name) }))} /> : <Empty small icon={CreditCard}>No payments this month yet.</Empty>}</Card>}
        {s && <Card icon={Wallet} title="Salaries" sub="This month" action={<Link href="/payroll" className={link}>Open</Link>}>{Number(s.people) ? <><div className="num text-[26px] font-bold leading-tight">{pkr(Number(s.payable) - Number(s.paid))}</div><p className="text-muted">still to pay</p><div aria-hidden className="mb-2 mt-4 h-2.5 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-brand" style={{ width: `${paid}%` }} /></div><p className="text-[13px] text-muted">{pkr(s.paid)} paid of {pkr(s.payable)}. {s.paid_people} of {plural(Number(s.people), 'employee')} paid.</p></> : <Empty small icon={Wallet}><p>This month’s salaries are not made yet.</p><div className="mt-3"><LinkButton small href="/payroll">Open salaries</LinkButton></div></Empty>}</Card>}
      </div>}
    </div>
  );
}
