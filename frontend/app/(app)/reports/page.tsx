'use client';
import { ChevronLeft, ChevronRight, Download, Printer, Users } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Picker } from '@/components/form';
import { Badge, Button, Empty, LinkButton, Loading, Note, PageHeader, useParts } from '@/components/ui';
import { fileUrl, qs, Row, useGet } from '@/lib/api';
import { addDays, fdate, label, pkr, today } from '@/lib/format';
import { useMe } from '@/lib/me';
const F = 'reports.financial', O = 'reports.operational';
const REPORTS: [string, string, string][] = [['full', 'Full report', F], ['profit-loss', 'Profit and loss', F], ['doctor-ledger', 'Doctors', F], ['patient-ledger', 'Patients', F], ['revenue', 'Work billed', F], ['collections', 'Money received', F], ['outstanding', 'Unpaid invoices', F], ['cash-flow', 'Money in and out', F], ['expenses', 'Expenses', F], ['payroll', 'Salaries', 'salary.view'], ['cases', 'Laboratory orders', O], ['treatments', 'Treatments', O], ['appointments', 'Appointments', O]];
const CODED = ['department', 'payment_method', 'status'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
type Mode = 'day' | 'month' | 'year' | 'dates';
const MODES: [Mode, string][] = [['day', 'Daily'], ['month', 'Monthly'], ['year', 'Yearly'], ['dates', 'Other dates']];
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const num = (c: Row) => c.type === 'money' || c.type === 'number';
const cell = (c: Row, v: any) => (v === null || v === undefined || v === '' ? '-' : c.type === 'money' ? pkr(v) : c.type === 'date' ? fdate(v) : CODED.includes(c.key) ? (c.key === 'status' ? <Badge value={v} /> : label(v)) : v);

function Table({ d }: { d: Row }) {
  const { part, more } = useParts<Row>(d.rows);
  if (!d.rows.length) return <Empty>No records for this selection.</Empty>;
  return <div className="mt-2 overflow-x-auto"><table className="book w-full border-t border-line">
    <thead><tr className="border-b border-line text-[13px]">{d.columns.map((c: Row) => <th key={c.key} scope="col" className={`whitespace-nowrap px-4 py-2 font-semibold ${num(c) ? 'text-right' : 'text-left'}`}>{c.label}</th>)}</tr></thead>
    <tbody>{part.map((x: Row, i: number) => <tr key={i} className={`border-b border-line ${x.strong ? 'font-semibold' : ''}`}>{d.columns.map((c: Row) => <td key={c.key} className={`whitespace-pre-line px-4 py-2.5 align-top ${num(c) ? 'num !whitespace-nowrap text-right' : c.type === 'date' ? '!whitespace-nowrap' : ''}`}>{cell(c, x[c.key])}</td>)}</tr>)}</tbody>
    {d.totals && <tfoot><tr className="bg-brand-soft font-semibold">{d.columns.map((c: Row, i: number) => <td key={c.key} className={`px-4 py-3 ${num(c) ? 'num whitespace-nowrap text-right' : ''}`}>{d.totals[c.key] !== undefined ? cell(c, d.totals[c.key]) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}
  </table>{more}</div>;
}

export default function Reports() {
  const { can } = useMe(), url = useSearchParams(), list = REPORTS.filter((r) => can(r[2])), t = today(), thisYear = Number(t.slice(0, 4));
  const [name, setName] = useState(url.get('report') ?? list[0]?.[0]), [mode, setMode] = useState<Mode>('month'), [day, setDay] = useState(t), [r, setR] = useState({ from: `${t.slice(0, 8)}01`, to: t });
  const [dept, setDept] = useState(''), [who, setWho] = useState<Row | null>(null);
  const [y, m] = day.split('-').map(Number);
  const dates = mode === 'day' ? { from: day, to: day } : mode === 'month' ? { from: `${day.slice(0, 7)}-01`, to: lastDay(y, m) } : mode === 'year' ? { from: `${y}-01-01`, to: `${y}-12-31` } : r;
  // Never later than today, and coming back to this month or year comes back to today.
  const near = (x: string) => (x > t || (mode !== 'day' && x.slice(0, mode === 'year' ? 4 : 7) === t.slice(0, mode === 'year' ? 4 : 7)) ? t : x);
  // The previous or next day, month or year. A later period than today's has nothing in it.
  const step = (n: number) => { const x = mode === 'day' ? addDays(day, n) : mode === 'month' ? new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10) : `${y + n}-01-01`; return near(x); };
  const latest = dates.to >= t, years = Array.from({ length: Math.max(6, thisYear - y + 1) }, (_, i) => thisYear - i);
  const pickMonth = (yy: number, mm: number) => { const x = `${yy}-${String(mm).padStart(2, '0')}-01`; setDay(near(x)); };
  const kind = name === 'doctor-ledger' ? 'doctor' : name === 'patient-ledger' ? 'patient' : null, hasDept = ['revenue', 'collections', 'outstanding', 'expenses'].includes(name), dated = name !== 'outstanding';
  const params = { ...(dated ? dates : {}), department: hasDept ? dept : '', ...(kind && who ? { [`${kind}_id`]: who.id } : {}) };
  const { data: d, error } = useGet(name ? `/reports/${name}${qs(params)}` : null);
  const file = (format: string, more = {}) => fileUrl(`/reports/export${qs({ report: name, format, ...params, ...more })}`);
  return <><PageHeader title="Reports" sub="Choose a report, choose daily, monthly or yearly, then print it.">{d && !error && <>
      {name !== 'full' && (['xlsx', 'csv'] as const).map((f) => <LinkButton key={f} external href={file(f)}><Download size={16} />{f === 'xlsx' ? 'Excel' : 'CSV'}</LinkButton>)}
      {name === 'doctor-ledger' && !who && d.rows.length > 0 && <LinkButton external href={file('pdf', { each: 'true' })}><Users size={16} />Print each doctor</LinkButton>}
      <LinkButton external variant="primary" href={file('pdf')}><Printer size={16} />{name === 'full' ? 'Print full report' : 'Print'}</LinkButton></>}</PageHeader>
    <div className="grid items-start gap-4 lg:grid-cols-[212px_minmax(0,1fr)]"><nav aria-label="Reports" className="raised flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 lg:flex-col">{list.map(([k, text]) => <button key={k} aria-current={name === k ? 'page' : undefined} onClick={() => { setName(k); setWho(null); }} className={`whitespace-nowrap rounded-lg px-3 py-2 text-left font-medium ${name === k ? 'bg-brand-soft font-semibold text-brand' : 'text-muted hover:bg-canvas'}`}>{text}</button>)}</nav>
      <div className="raised min-w-0 rounded-xl border border-line bg-surface">
        {(dated || hasDept) && <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          {dated && <><div role="group" aria-label="Period" className="flex rounded-lg border border-line p-0.5">{MODES.map(([k, text]) => <button key={k} aria-pressed={mode === k} onClick={() => { if (k === 'dates') setR(dates.to > t ? { from: dates.from, to: t } : dates); setMode(k); }} className={`min-h-9 whitespace-nowrap rounded-md px-3 text-[13px] font-medium ${mode === k ? 'bg-brand-soft font-semibold text-brand' : 'text-muted hover:bg-canvas'}`}>{text}</button>)}</div>
            {mode === 'dates' ? <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">{(['from', 'to'] as const).map((k) => <label key={k} className="flex items-center gap-2">{k === 'from' ? 'From' : 'To'}<input type="date" className="control !w-auto text-ink" value={r[k]} onChange={(e) => e.target.value && setR({ ...r, [k]: e.target.value })} /></label>)}</div>
              : <div className="flex items-center gap-1.5"><Button variant="outline" className="!px-2.5" aria-label={`Previous ${mode}`} onClick={() => setDay(step(-1))}><ChevronLeft size={18} /></Button>
                {mode === 'day' && <input type="date" aria-label="Day" className="control !w-auto" max={t} value={day} onChange={(e) => e.target.value && setDay(e.target.value > t ? t : e.target.value)} />}
                {mode === 'month' && <select aria-label="Month" className="control !w-auto" value={m} onChange={(e) => pickMonth(y, Number(e.target.value))}>{MONTHS.map((x, i) => <option key={x} value={i + 1} disabled={y === thisYear && i + 1 > Number(t.slice(5, 7))}>{x}</option>)}</select>}
                {mode !== 'day' && <select aria-label="Year" className="control !w-auto" value={y} onChange={(e) => pickMonth(Number(e.target.value), m)}>{years.map((x) => <option key={x}>{x}</option>)}</select>}
                <Button variant="outline" className="!px-2.5" aria-label={`Next ${mode}`} disabled={latest} onClick={() => setDay(step(1))}><ChevronRight size={18} /></Button></div>}</>}
          {hasDept && <select aria-label="Department" className="control !w-auto" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option><option value="CLINIC">Clinic</option><option value="LAB">Laboratory</option>{name === 'expenses' && <option value="SHARED">Shared</option>}</select>}
          {kind && <div className="w-60"><Picker key={kind} kind={kind} aria-label={`Choose ${kind}`} placeholder={`All ${kind}s`} value={who?.id} text={who?.full_name} onPick={setWho} /></div>}</div>}
        {error ? <div className="p-4"><Note>{error.message}</Note></div> : !d ? <Loading /> : <>
          <div className="px-4 pt-4"><h2 className="text-lg font-semibold">{d.title}{d.period && <span className="font-normal text-muted">, {d.period}</span>}</h2>{d.note && <p className="text-muted">{d.note}</p>}</div>
          {d.sections ? d.sections.map((x: Row) => <section key={x.title} className="pt-4"><h3 className="px-4 font-semibold">{x.title}</h3>{x.note && <p className="px-4 text-[13px] text-muted">{x.note}</p>}<Table d={x} /></section>) : <Table d={d} />}</>}</div></div></>;
}
