'use client';
import { FileText, HandCoins, Printer, ReceiptText, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { FormModal } from '@/components/form';
import { Badge, Button, Card, Details, Empty, LinkButton, Loading, Modal, Note, PageHeader, Stat, Stats, Table, useAction } from '@/components/ui';
import { api, fileUrl, qs, Row, useGet } from '@/lib/api';
import { fdate, label, pkr, sum } from '@/lib/format';
import { useMe } from '@/lib/me';
function Allocate({ p, onClose }: { p: Row; onClose: () => void }) {
  const { data } = useGet<Row[]>(`/invoices/outstanding${qs({ payer_type: p.payer_type, payer_id: p.doctor_id ?? p.patient_id, limit: 100 })}`), { busy, run } = useAction(), [a, setA] = useState<Record<string, string>>({});
  const used = sum(Object.values(a)), left = sum([p.unallocated_amount, -used]);
  return <Modal title="Apply advance to invoices" onClose={onClose}>{!data ? <Loading /> : !data.length ? <Empty>No unpaid invoices for {p.payer_name}.</Empty> : <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.post(`/payments/${p.id}/allocate`, { allocations: Object.entries(a).filter(([, x]) => Number(x) > 0).map(([invoice_id, amount]) => ({ invoice_id, amount })) }), 'Advance applied')) onClose(); }}>
    <Table head={['Invoice', ['Balance', 'right'], ['Apply', 'right']]}>{data.map((i) => <tr key={i.id}><td>{i.invoice_number}</td><td className="num text-right">{pkr(i.balance)}</td><td className="text-right"><input aria-label={`Amount for ${i.invoice_number}`} type="number" min="0" step="0.01" max={i.balance} className="control num !w-28 text-right" value={a[i.id] ?? ''} onChange={(e) => setA({ ...a, [i.id]: e.target.value })} /></td></tr>)}</Table>
    <p className={`my-3 ${left < 0 ? 'text-bad' : 'text-muted'}`}>{left < 0 ? `${pkr(-left)} more than the advance` : `${pkr(left)} left`}</p><div className="flex justify-end"><Button type="submit" disabled={busy || left < 0 || used <= 0}>Apply</Button></div></form>}</Modal>;
}
export default function Payment() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), [modal, setModal] = useState(''); const { data: p, error } = useGet<Row>(`/payments/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!p) return <Loading />;
  const refundable = sum([p.amount, -p.refunded_amount]);
  return <><PageHeader title={<>{p.payment_number} <Badge value={p.status} /></>} sub={`${fdate(p.payment_date)}, ${label(p.payment_method)}`}><LinkButton external href={fileUrl(`/payments/${id}/receipt?layout=A4`)}><Printer size={16} />Print receipt</LinkButton><LinkButton external href={fileUrl(`/payments/${id}/receipt?layout=THERMAL`)}><ReceiptText size={16} />Small slip</LinkButton>
      {refundable > 0 && can('payments.refund') && <Button variant="outline" onClick={() => setModal('refund')}><Undo2 size={16} />Refund</Button>}{Number(p.unallocated_amount) > 0 && can('payments.record') && <Button onClick={() => setModal('allocate')}>Apply advance</Button>}</PageHeader>
    <Stats className="mb-4 grid-cols-2 lg:grid-cols-4"><Stat icon={HandCoins} name="Received" value={pkr(p.amount)} /><Stat icon={FileText} name="Applied to invoices" value={pkr(p.allocated_amount)} /><Stat icon={Wallet} name="Held as advance" value={pkr(p.unallocated_amount)} /><Stat icon={Undo2} name="Refunded" value={pkr(p.refunded_amount)} /></Stats>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]"><div className="min-w-0 space-y-4"><Card title="Invoices paid" flush>{p.allocations.length ? <Table head={['Invoice', 'Date', ['Invoice total', 'right'], ['Applied', 'right'], ['Balance now', 'right']]}>{p.allocations.map((a: Row) => <tr key={a.id}><td><Link className="text-brand hover:underline" href={`/invoices/${a.invoice_id}`}>{a.invoice_number}</Link></td><td>{fdate(a.invoice_date)}</td><td className="num text-right">{pkr(a.total_amount)}</td><td className="num text-right">{pkr(a.net_amount)}</td><td className="num text-right">{pkr(a.invoice_balance)}</td></tr>)}</Table> : <Empty>Not applied to any invoice yet.</Empty>}</Card>
      {p.refunds.length > 0 && <Card title="Refunds" flush><Table head={['Number', 'Date', 'Method', 'Reason', 'By', ['Amount', 'right']]}>{p.refunds.map((r: Row) => <tr key={r.id}><td>{r.refund_number}</td><td>{fdate(r.refund_date)}</td><td>{label(r.refund_method)}</td><td>{r.reason}</td><td>{r.processed_by_name}</td><td className="num text-right">{pkr(r.amount)}</td></tr>)}</Table></Card>}</div>
      <Card title="Details"><Details items={[['Account', <Link key="a" className="text-brand hover:underline" href={p.doctor_id ? `/doctors/${p.doctor_id}` : `/patients/${p.patient_id}`}>{p.payer_name}</Link>], ['Received from', p.received_from], ['Reference', p.reference_number], ['Received by', p.received_by_name], ['Notes', p.notes]]} /></Card></div>
    {modal === 'allocate' && <Allocate p={p} onClose={() => setModal('')} />}
    {modal === 'refund' && <FormModal danger title="Refund payment" submitLabel="Refund" done="Refund recorded" path={`/payments/${id}/refund`} onClose={() => setModal('')} initial={{ amount: String(refundable) }} fields={[{ name: 'amount', label: `Amount (up to ${pkr(refundable)})`, type: 'money', required: true, half: true }, { name: 'refund_method', label: 'Method', type: 'method', half: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]}><p>Money held as an advance is returned first. Anything beyond that is taken back from the invoices, which become unpaid again.</p></FormModal>}</>;
}
