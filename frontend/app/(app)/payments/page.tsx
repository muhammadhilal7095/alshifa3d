'use client';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ReceivePayment } from '@/components/billing';
import { ListView, Two } from '@/components/list';
import { PrintBar } from '@/components/print-bar';
import { Badge, Button, PageHeader } from '@/components/ui';
import { useGet } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Payments() {
  const { can } = useMe(), [open, setOpen] = useState(useSearchParams().get('new') === '1'); const { data: m } = useGet<string[]>('/payments/methods');
  return <><PageHeader title="Payments" sub="Money received from doctors and patients. Open a payment to print its receipt.">{can('payments.record') && <Button onClick={() => setOpen(true)}><Plus size={17} />Receive payment</Button>}</PageHeader>
    <ListView path="/payments" href={(r) => `/payments/${r.id}`} empty="No payments yet." quickDates actions={(f, total) => <PrintBar filters={f} total={total} url="/payments/print" one="payment" many="payments" />} filters={[{ name: 'payment_method', label: 'Method', options: m ?? [] }, { name: 'doctor_id', label: 'Doctor', pick: 'doctor' }, { name: 'patient_id', label: 'Patient', pick: 'patient' }, { name: 'from', label: 'From', date: true }, { name: 'to', label: 'To', date: true }]}
      columns={[{ head: 'Receipt', cell: (r) => <Two a={r.payment_number} b={r.reference_number} /> }, { head: 'Date', cell: (r) => fdate(r.payment_date) }, { head: 'Received from', cell: (r) => <Two a={r.payer_name} b={r.payer_type === 'DOCTOR' ? 'Doctor' : 'Patient'} /> }, { head: 'Method', cell: (r) => label(r.payment_method) }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }, { head: 'Advance left', right: true, cell: (r) => (Number(r.unallocated_amount) ? pkr(r.unallocated_amount) : '-') }, { head: 'Amount', right: true, cell: (r) => pkr(r.amount) }]} />
    {open && <ReceivePayment onClose={() => setOpen(false)} />}</>;
}
