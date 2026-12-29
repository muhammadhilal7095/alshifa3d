'use client';
import { Files, Printer, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ListView, Two } from '@/components/list';
import { PrintBar } from '@/components/print-bar';
import { DeleteDialog, Doomed, doomed, RowActions } from '@/components/record-actions';
import { Badge, LinkButton, PageHeader, Tabs } from '@/components/ui';
import { fileUrl } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Invoices() {
  const { can } = useMe(); const router = useRouter(), [tab, setTab] = useState('all'), [del, setDel] = useState<Doomed | null>(null);
  return <><PageHeader title="Invoices" sub="Lab invoices are owed by the doctor. Clinic invoices are owed by the patient.">{can('invoices.create') && <LinkButton href="/pos" variant="primary"><Plus size={17} />New invoice</LinkButton>}</PageHeader><Tabs value={tab} onChange={setTab} tabs={[['all', 'All invoices'], ['outstanding', 'Outstanding']]} />
    <ListView key={tab} path={tab === 'all' ? '/invoices' : '/invoices/outstanding'} href={(r) => `/invoices/${r.id}`} empty="No invoices yet." quickDates actions={(f, total) => <PrintBar filters={f} total={total} url="/invoices/print" params={{ view: tab }} one="invoice" many="invoices" all={{ text: 'Print these invoices', icon: Files, params: { format: 'invoices' }, most: 100 }} />}
      filters={[{ name: 'invoice_type', label: 'Department', options: ['CLINIC', 'LAB'] }, ...(tab === 'all' ? [{ name: 'status', label: 'Status', options: ['PAID', 'ISSUED', 'PARTIAL', { value: 'ISSUED,PARTIAL', label: 'Unpaid and partial' }, 'DRAFT', { value: 'VOID', label: 'Deleted' }] }] : []), { name: 'doctor_id', label: 'Doctor', pick: 'doctor' as const }, { name: 'patient_id', label: 'Patient', pick: 'patient' as const }, { name: 'from', label: 'From', date: true }, { name: 'to', label: 'To', date: true }]}
      columns={[{ head: 'Invoice', cell: (r) => <Two a={r.invoice_number ?? 'Draft'} b={label(r.invoice_type)} /> }, { head: 'Date', cell: (r) => <Two a={fdate(r.invoice_date)} b={tab === 'outstanding' ? `${r.days_outstanding} days` : undefined} /> }, { head: 'Billed to', cell: (r) => <Two a={r.invoice_type === 'LAB' ? r.doctor_name : r.patient_name} b={r.invoice_type === 'LAB' ? `Patient: ${r.patient_name}` : r.patient_code} /> }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }, { head: 'Total', right: true, cell: (r) => pkr(r.total_amount) }, { head: 'Balance', right: true, cell: (r) => (r.status === 'DRAFT' ? '-' : pkr(r.balance)) }, { head: 'Actions', cell: (r) => <RowActions name={r.invoice_number ?? 'draft'} onCopy={can('invoices.create') ? () => router.push(`/pos?copy=${r.id}`) : undefined} onDelete={can('invoices.void') && r.status !== 'VOID' ? () => setDel(doomed.invoice(r)) : undefined}><a href={fileUrl(`/invoices/${r.id}/pdf`)} target="_blank" rel="noreferrer" aria-label={`Print ${r.invoice_number ?? 'draft'}`} title="Print this invoice" className="inline-grid size-8 place-items-center rounded-lg text-brand hover:bg-brand-soft"><Printer size={17} /></a></RowActions> }]} />{del && <DeleteDialog item={del} onClose={() => setDel(null)} />}</>;
}
