'use client';
import { Printer, SlidersHorizontal, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { DeleteDialog } from '@/components/record-actions';
import { AdvanceBadge, ChangePlan, cutText, monthOf, ReceiveBack } from '@/components/salary';
import { Button, Card, Details, Empty, LinkButton, Loading, More, Note, PageHeader, Table } from '@/components/ui';
import { fileUrl, Row, useGet } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Advance() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), [m, setM] = useState(''), { data: a, error } = useGet<Row>(`/salary-advances/${id}`), close = () => setM('');
  if (error) return <Note>{error.message}</Note>; if (!a) return <Loading />;
  const open = a.status === 'OPEN', manage = can('salary.manage'), part = Math.floor((Number(a.recovered) / Number(a.amount)) * 100);
  return <><PageHeader title={<>{a.advance_number} <AdvanceBadge a={a} /></>} sub={`Advance salary of ${a.full_name}`}><More items={[open && manage && { text: 'Change how it is paid back', icon: SlidersHorizontal, onClick: () => setM('plan') }, !a.recoveries.length && can('salary.approve') && { text: 'Delete', icon: Trash2, danger: true, onClick: () => setM('delete') }]} /><LinkButton external href={fileUrl(`/salary-advances/${id}/print`)}><Printer size={16} />Print receipt</LinkButton>{open && manage && <Button onClick={() => setM('back')}>Receive money back</Button>}</PageHeader>
    <div className="raised mb-4 rounded-xl border border-line bg-surface p-4"><dl className="grid grid-cols-3 gap-3">{[['Given', a.amount], ['Paid back', a.recovered], ['Still owed', a.remaining_amount]].map(([k, x], i) => <div key={k}><dt className="text-muted">{k}</dt><dd className={`num text-lg font-bold sm:text-2xl ${i === 2 && open ? 'text-brand' : ''}`}>{pkr(x)}</dd></div>)}</dl>
      <div role="progressbar" aria-label="Paid back" aria-valuenow={part} aria-valuemin={0} aria-valuemax={100} className="mt-3.5 h-2.5 overflow-hidden rounded-full bg-[#dfeaeb]"><div className="h-full rounded-full bg-good" style={{ width: `${part}%` }} /></div><p className="mt-1.5 text-[13px] text-muted">{part}% paid back</p></div>
    <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Details"><Details items={[['Employee', <Link key="e" href={`/payroll/employees/${a.employee_id}`} className="text-brand hover:underline">{a.full_name}</Link>], ['Date given', fdate(a.advance_date)], ['Method', label(a.payment_method)], ['Cut from salary', cutText(a)], ['Starts with', `${monthOf(a.deduct_from)} salary`], ['Given by', a.given_by], ['Reason', a.reason]]} /></Card>
      <Card title="Paid back" flush>{a.recoveries.length ? <Table head={['Date', 'How', ['Amount', 'right']]}>{a.recoveries.map((r: Row) => <tr key={r.id}><td>{fdate(r.recovery_date)}</td><td>{r.source === 'SALARY' ? <Link href={`/payroll/${r.period_id}`} className="text-brand hover:underline">Cut from {r.period_name} salary</Link> : r.source === 'CASH' ? `Handed back, ${label(r.payment_method).toLowerCase()}` : 'Paid back earlier'}</td><td className="num text-right">{pkr(r.amount)}</td></tr>)}</Table> : <Empty>Nothing paid back yet. The cut is made when that month’s salary is paid.</Empty>}</Card></div>
    {m === 'plan' && <ChangePlan a={a} onClose={close} />}{m === 'back' && <ReceiveBack a={a} onClose={close} />}{m === 'delete' && <DeleteDialog item={{ what: 'advance', name: `${a.advance_number}, ${a.full_name}, ${pkr(a.amount)}`, path: `/salary-advances/${id}`, leave: '/payroll?tab=advance' }} onClose={close} />}</>;
}
