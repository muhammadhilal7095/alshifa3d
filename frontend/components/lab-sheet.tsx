'use client';
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import Link from 'next/link';
import { ReactNode, useState } from 'react';
import { fileUrl, Row, useGet } from '@/lib/api';
import { addDays, pkr, today } from '@/lib/format';
import { ARCH, DENTURE } from '@/lib/sheet-art';
import { Art, Tooth } from './brand';
import { Picker } from './form';
import { teethOf, ToothChart } from './teeth';
import { Button, LinkButton, Loading, Note } from './ui';

const HEAD = ['Date', 'Case no', 'Units', 'Particulars', 'Patient name', 'Unit price', 'Per case price', 'Received', 'Total balance'];
const amt = (v?: string) => (v === undefined ? '' : pkr(v).replace('Rs. ', ''));
const dmy = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const Line = ({ label, value, wide }: { label: string; value?: string | null; wide?: boolean }) => <div className={`flex min-w-0 items-end gap-1.5 ${wide ? 'w-[420px]' : 'flex-1'}`}><span className="whitespace-nowrap font-semibold text-brand">{label}</span><span className="min-h-6 min-w-0 flex-1 truncate border-b border-brand px-1">{value}</span></div>;

/** The form as it looks on paper; without a sheet it is the blank form. */
function Paper({ s, biz }: { s?: Row; biz?: Row }) {
  const rows: Row[] = s ? [...(Number(s.opening_balance) ? [{ date: `${s.month}-01`, particulars: 'Previous balance', balance: s.opening_balance }] : []), ...s.rows] : [];
  const cell = 'border border-[#555555] px-2 py-1.5', right = `${cell} num whitespace-nowrap text-right`;
  const blanks = Math.max(s ? 1 : 0, 9 - rows.length);
  return <div className="paper raised overflow-x-auto rounded-xl border border-line bg-surface"><div className="relative min-w-[960px] overflow-hidden border-t-4 border-brand px-7 pb-7 pt-5">
    <Tooth className="pointer-events-none absolute left-1/2 top-[230px] w-72 -translate-x-1/2 text-brand opacity-[0.05]" />
    <div className="relative flex items-center gap-5">
      {biz?.has_logo ? <img src={fileUrl('/settings/logo')} alt="" className="h-16 w-24 object-contain" /> : <Art shapes={DENTURE} h={66} className="w-24 shrink-0 contrast-200 grayscale" />}
      <div className="min-w-0 flex-1 text-center text-brand"><div className="font-display text-[40px] uppercase leading-tight tracking-[0.01em]">{biz?.lab_name}</div><div className="font-semibold">{biz?.lab_address}</div></div>
      <Art shapes={ARCH} h={34} className="mt-10 w-24 shrink-0 contrast-200 grayscale" />
    </div>
    <div className="relative mt-3 space-y-3"><Line label="Customer Dr." value={s?.doctor.name} wide /><div className="flex gap-4"><Line label="Dr. Code:" value={s?.doctor.code} /><Line label="Invoice No:" value={s?.first_invoice} /><Line label="Invoice No:" value={s?.last_invoice} /><Line label="Date:" value={s && dmy(s.printed_on)} /><Line label="Month:" value={s?.month_label} /></div></div>
    <table className="relative mt-4 w-full border-collapse text-left"><thead><tr className="bg-brand-soft text-xs uppercase tracking-wide">{HEAD.map((h) => <th key={h} scope="col" className="border border-[#555555] px-2 py-2.5 text-center font-semibold">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => { const chart = teethOf(r.teeth).length > 0; return <tr key={i} className="hover:bg-brand-soft/50"><td className={`${cell} whitespace-nowrap`}>{dmy(r.date)}</td><td className={`${cell} whitespace-nowrap`}>{r.case_number}</td><td className={`${cell} num text-center`}>{r.units}</td><td className={cell}>{r.particulars}{r.teeth && !chart && ` (${r.teeth})`}{chart && <ToothChart value={r.teeth} />}</td><td className={cell}>{r.patient}</td><td className={right}>{amt(r.unit_price)}</td><td className={right}>{amt(r.price)}</td><td className={right}>{amt(r.received)}</td><td className={`${right} font-semibold`}>{amt(r.balance)}</td></tr>; })}
        {Array.from({ length: blanks }, (_, i) => <tr key={`b${i}`} aria-hidden>{HEAD.map((h, k) => <td key={h} className={`${cell} h-10`}>{!s && i === 0 && k === 3 && <ToothChart />}</td>)}</tr>)}
        <tr className="bg-brand-soft font-semibold"><td colSpan={6} className={cell} /><td className={`${cell} text-center text-brand`}>TOTAL</td><td className={right}>{amt(s?.total_received)}</td><td className={right}>{amt(s?.closing_balance)}</td></tr>
        <tr><td colSpan={9} className={`${cell} num h-10 text-center`}>{s && <>Previous balance <b>{amt(s.opening_balance)}</b> &nbsp;+&nbsp; work this month <b>{amt(s.total_work)}</b> &nbsp;−&nbsp; received <b>{amt(s.total_received)}</b> &nbsp;=&nbsp; balance <b>{pkr(s.closing_balance)}</b></>}</td></tr></tbody></table>
  </div></div>;
}

/** The laboratory's monthly sheet for one doctor. */
export function LabSheet({ doctorId }: { doctorId?: string }) {
  const [picked, setPicked] = useState<Row | null>(null), [month, setMonth] = useState(today().slice(0, 7)), id = doctorId ?? picked?.id;
  const path = id && month ? `/doctors/${id}/lab-sheet` : null;
  const { data: biz } = useGet<Row>('/settings/business'), { data: s, error } = useGet<Row>(path && `${path}?month=${month}`);
  const ready = path && s && s.doctor.id === id && s.month === month;
  const step = (n: number) => setMonth(addDays(`${month || today().slice(0, 7)}-${n < 0 ? '01' : '28'}`, n < 0 ? -1 : 4).slice(0, 7));
  let body: ReactNode;
  if (!path) body = <><Note tone="info">{id ? 'Choose a month.' : <>This is your blank form. Choose a doctor above and it fills itself in from their invoices and payments. If the list is empty, <Link className="font-semibold underline" href="/doctors">add your doctors</Link> first.</>}</Note><Paper biz={biz} /></>;
  else if (error) body = <Note>{error.message}</Note>;
  else if (!ready) body = <Loading />;
  else body = <>
    {s.unbilled.length > 0 && <Note tone="warn">{s.unbilled.length === 1 ? 'One case' : `${s.unbilled.length} cases`} received this month {s.unbilled.length === 1 ? 'is' : 'are'} not on the sheet because no invoice has been issued: {s.unbilled.map((c: Row, i: number) => <span key={c.id}>{i > 0 && ', '}<Link className="font-semibold underline" href={`/laboratory/${c.id}`}>{c.case_number}</Link></span>)}</Note>}
    {!s.rows.length && <Note tone="info">No laboratory work or payments in {s.month_label}.</Note>}<Paper s={s} biz={biz} /></>;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      {!doctorId && <div className="w-full sm:w-72"><span className="mb-1 block text-[13px] font-medium">Doctor</span><Picker kind="doctor" aria-label="Doctor" placeholder="Search by name" value={picked?.id} text={picked?.full_name} onPick={setPicked} /></div>}
      <label><span className="mb-1 block text-[13px] font-medium">Month</span><input type="month" className="control" max={today().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      <div className="flex gap-2"><Button variant="outline" className="!px-3" onClick={() => step(-1)}><ChevronLeft size={17} />Previous month</Button><Button variant="outline" className="!px-3" disabled={month >= today().slice(0, 7)} onClick={() => step(1)}>Next month<ChevronRight size={17} /></Button></div>
      <div className="flex flex-wrap gap-2 sm:ml-auto"><LinkButton external href={fileUrl('/lab-sheet/blank')}>Print blank form</LinkButton>{ready && <LinkButton external variant="primary" href={fileUrl(`${path}/pdf?month=${month}`)}><Printer size={16} />Print sheet</LinkButton>}</div>
    </div>
    {body}
  </div>;
}
