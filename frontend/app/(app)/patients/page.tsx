'use client';
import { Plus, Printer } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { FieldDef, FormModal } from '@/components/form';
import { ListView, Person } from '@/components/list';
import { PATIENT } from '@/components/people';
import { PatientFigures } from '@/components/figures';
import { useSaved } from '@/components/saved';
import { Badge, Button, PageHeader } from '@/components/ui';
import { Row } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
const PAID: FieldDef[] = [{ name: 'payment.amount', label: 'Amount received (Rs.)', type: 'money', half: true, hint: 'Leave empty if nothing was paid' }, { name: 'payment.payment_method', label: 'Paid by', type: 'method', half: true, show: (v) => Number(v['payment.amount']) > 0 }];
/** The amount goes along with the patient as a payment, so both are saved together. */
const withPayment = ({ 'payment.amount': amount, 'payment.payment_method': payment_method, ...v }: Row): Row => (Number(amount) > 0 ? { ...v, payment: { amount, payment_method } } : v);
export default function Patients() {
  const { can } = useMe(), router = useRouter(), saved = useSaved(), [open, setOpen] = useState(useSearchParams().get('new') === '1');
  return <><PageHeader title="Patients" sub="Everyone treated at the clinic or through a doctor. Open a patient to see visits, invoices and balance.">{can('patients.create') && <Button onClick={() => setOpen(true)}><Plus size={17} />Register patient</Button>}</PageHeader><PatientFigures /><ListView path="/patients" href={(r) => `/patients/${r.id}`} empty="No patients yet." filters={[{ name: 'status', label: 'Status', options: ['ACTIVE', 'INACTIVE'] }, { name: 'from', label: 'Registered from', date: true }, { name: 'to', label: 'To', date: true }]}
    columns={[{ head: 'Patient', cell: (r) => <Person name={r.full_name} sub={r.patient_code} /> }, { head: 'Father’s name', cell: (r) => r.father_name }, { head: 'Gender', cell: (r) => label(r.gender) }, { head: 'Phone', cell: (r) => r.phone }, { head: 'Referring doctor', cell: (r) => r.primary_doctor }, { head: 'Registered', cell: (r) => fdate(r.registration_date) }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }]} />
    {open && <FormModal title="Register patient" path="/patients" done="" submitLabel="Register" fields={[...PATIENT, { name: 'doctor_id', label: 'Referring doctor', type: 'pick', pick: 'doctor' }, ...(can('payments.record') ? PAID : [])]} transform={withPayment} onClose={() => setOpen(false)} onDone={(r) => { saved({ title: 'Patient registered', name: r.full_name, amount: r.payment && pkr(r.payment.amount), lines: [['Patient code', r.patient_code], ['Father’s name', r.father_name], ['Phone', r.phone], ['Gender', r.gender && label(r.gender)], ['Registered', fdate(r.registration_date)], ['Receipt no.', r.payment?.payment_number], ['Paid by', r.payment && label(r.payment.payment_method)]], actions: [{ label: 'Register another', icon: Plus, href: '/patients?new=1' }, ...(r.payment ? [{ label: 'Print receipt', icon: Printer, file: `/payments/${r.payment.id}/receipt` }] : [])] }); router.push(`/patients/${r.id}`); }} />}</>;
}
