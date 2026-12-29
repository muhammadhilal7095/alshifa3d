'use client';
import { FileMinus, FileText, HandCoins, Pencil, Printer, ReceiptText, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ReceivePayment } from '@/components/billing';
import { FormModal } from '@/components/form';
import { CopyButton, DeleteButton, DeleteDialog, doomed } from '@/components/record-actions';
import { invoiceLines, useSaved } from '@/components/saved';
import { Badge, Button, Card, Details, LinkButton, Loading, More, Note, PageHeader, Stat, Stats, Table, useAction } from '@/components/ui';
import { api, fileUrl, Row, useGet } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Invoice() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), { busy, run } = useAction(), saved = useSaved(), router = useRouter();
  const { data: i, error } = useGet<Row>(`/invoices/${id}`); const [modal, setModal] = useState('');
  if (error) return <Note>{error.message}</Note>; if (!i) return <Loading />;
  const live = !['DRAFT', 'VOID'].includes(i.status), owes = Number(i.balance) > 0;
  return <>
    <PageHeader title={<>{i.invoice_number ?? 'Draft invoice'} <Badge value={i.status} /></>} sub={`${label(i.invoice_type)}, ${fdate(i.invoice_date)}`}>
      {i.status === 'DRAFT' && can('invoices.create') && <LinkButton href={`/pos?edit=${id}`}><Pencil size={15} />Edit</LinkButton>}
      <LinkButton external href={fileUrl(`/invoices/${id}/pdf`)}><Printer size={16} />Print invoice</LinkButton>
      {can('invoices.create') && <CopyButton onClick={() => router.push(`/pos?copy=${id}`)} />}{i.status !== 'VOID' && can('invoices.void') && <DeleteButton onClick={() => setModal('delete')} />}
      <More items={[{ text: 'Print small slip', icon: ReceiptText, file: fileUrl(`/invoices/${id}/print?layout=THERMAL`) }, live && owes && can('invoices.credit') && { text: 'Add credit note', icon: FileMinus, onClick: () => setModal('credit') }]} />
      {i.status === 'DRAFT' && can('invoices.approve') && <Button disabled={busy} onClick={() => run(async () => { const r = await api.post(`/invoices/${id}/issue`); saved({ title: 'Invoice issued', name: r.invoice_type === 'LAB' ? r.doctor_name : r.patient_name, amount: pkr(r.total_amount), lines: invoiceLines(r), total: ['Balance due', pkr(r.balance)], actions: [{ label: 'Print invoice', icon: Printer, file: `/invoices/${id}/pdf` }] }); })}>Issue invoice</Button>}
      {live && owes && can('payments.record') && <Button onClick={() => setModal('pay')}><HandCoins size={17} />Receive payment</Button>}
    </PageHeader>
    {i.status === 'VOID' && <div className="mb-4"><Note tone="warn">Deleted on {fdate(i.voided_at)}: {i.void_reason}</Note></div>}
    <Stats className="mb-4 grid-cols-2 lg:grid-cols-4"><Stat icon={FileText} name="Total" value={pkr(i.total_amount)} /><Stat icon={HandCoins} name="Paid" value={pkr(i.paid_amount)} /><Stat icon={Undo2} name="Credited" value={pkr(i.credited_amount)} /><Stat icon={Wallet} name="Balance" value={i.status === 'DRAFT' ? 'Not issued' : pkr(i.balance)} tone={owes ? 'bad' : undefined} /></Stats>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]"><div className="min-w-0 space-y-4">
      <Card title="Items" flush><Table head={['Description', ['Qty', 'right'], ['Price', 'right'], ['Discount', 'right'], ['Amount', 'right']]}>{i.items.map((x: Row) => <tr key={x.id}><td>{x.description}</td><td className="num text-right">{Number(x.quantity)}</td><td className="num text-right">{pkr(x.unit_price)}</td><td className="num text-right">{Number(x.discount_amount) ? pkr(x.discount_amount) : '-'}</td><td className="num text-right">{pkr(x.line_total)}</td></tr>)}</Table>
        <div className="border-t border-line"><dl className="num ml-auto w-full border-line py-1.5 sm:max-w-xs sm:border-l">{([['Subtotal', pkr(i.subtotal)], ...(Number(i.discount_amount) > 0 ? [['Discount', `- ${pkr(i.discount_amount)}`]] : []), ['Total', pkr(i.total_amount), 1], ...(live ? [['Paid', pkr(i.paid_amount)], ...(Number(i.credited_amount) > 0 ? [['Credited', pkr(i.credited_amount)]] : []), ['Balance due', pkr(i.balance), 2]] : [])] as [string, string, number?][]).map(([k, v, strong]) => <div key={k} className={`flex justify-between gap-6 px-4 py-1.5 ${strong === 2 ? 'mx-1.5 mt-1 rounded-lg bg-brand !px-2.5 py-2 text-base font-bold text-white' : strong ? 'font-semibold' : ''}`}><dt className={strong ? '' : 'text-muted'}>{k}</dt><dd>{v}</dd></div>)}</dl></div></Card>
      {i.payments.length > 0 && <Card title="Payments" flush><Table head={['Receipt', 'Date', 'Method', 'Received by', ['Applied here', 'right']]}>{i.payments.map((p: Row, n: number) => <tr key={n}><td><Link className="text-brand hover:underline" href={`/payments/${p.payment_id}`}>{p.payment_number}</Link></td><td>{fdate(p.payment_date)}</td><td>{label(p.payment_method)}</td><td>{p.received_by_name}</td><td className="num text-right">{pkr(p.net_amount)}{p.net_amount !== p.allocated_amount && <div className="text-xs text-muted">of {pkr(p.allocated_amount)}, rest refunded</div>}</td></tr>)}</Table></Card>}
      {i.credit_notes.length > 0 && <Card title="Credit notes" flush><Table head={['Number', 'Date', 'Reason', 'Approved by', ['Amount', 'right']]}>{i.credit_notes.map((c: Row) => <tr key={c.id}><td>{c.credit_note_number}</td><td>{fdate(c.credit_date)}</td><td>{c.reason}</td><td>{c.approved_by_name}</td><td className="num text-right">{pkr(c.amount)}</td></tr>)}</Table></Card>}
    </div>
      <Card title="Details"><Details items={[['Billed to', i.invoice_type === 'LAB' ? <Link className="text-brand hover:underline" href={`/doctors/${i.doctor_id}`}>{i.doctor_name}</Link> : <Link className="text-brand hover:underline" href={`/patients/${i.patient_id}`}>{i.patient_name}</Link>], ['Patient', i.patient_name], ['Doctor', i.doctor_name], ...(i.case_id ? [['Case', <Link key="c" className="text-brand hover:underline" href={`/laboratory/${i.case_id}`}>{i.case_number}</Link>] as [string, any]] : []), ...(i.treatment_id ? [['Treatment', <Link key="t" className="text-brand hover:underline" href={`/clinic/${i.treatment_id}`}>Open treatment</Link>] as [string, any]] : []), ['Created by', i.created_by_name], ['Notes', i.notes]]} /></Card>
    </div>
    {modal === 'pay' && <ReceivePayment invoice={i} onClose={() => setModal('')} />}
    {modal === 'delete' && <DeleteDialog item={doomed.invoice(i, '/invoices')} onClose={() => setModal('')} />}
    {modal === 'credit' && <FormModal title="Credit note" submitLabel="Approve credit" done="Credit note added" path={`/invoices/${id}/credit-notes`} onClose={() => setModal('')} fields={[{ name: 'amount', label: `Amount (up to ${pkr(i.balance)})`, type: 'money', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]} />}
  </>;
}
