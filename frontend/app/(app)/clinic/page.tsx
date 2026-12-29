'use client';
import { toothText } from '@/components/teeth';
import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ListView, Two } from '@/components/list';
import { DeleteDialog, Doomed, doomed, RowActions } from '@/components/record-actions';
import { TreatmentCopy, TreatmentForm } from '@/components/treatment';
import { Badge, Button, PageHeader } from '@/components/ui';
import { Row } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Clinic() {
  const { can } = useMe(), router = useRouter(), url = useSearchParams(), appt = url.get('appointment'), [open, setOpen] = useState(!!appt), [copy, setCopy] = useState(''), [del, setDel] = useState<Doomed | null>(null);
  return <><PageHeader title="Clinic treatments" sub="Treatments done at the clinic. Record one, then create the invoice.">{can('treatments.manage') && <Button onClick={() => setOpen(true)}><Plus size={17} />Record treatment</Button>}</PageHeader>
    <ListView path="/treatments" href={(r) => `/clinic/${r.id}`} empty="No treatments recorded yet." filters={[{ name: 'status', label: 'Status', options: ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] }, { name: 'from', label: 'From', date: true }, { name: 'to', label: 'To', date: true }]}
      columns={[{ head: 'Date', cell: (r) => fdate(r.treatment_date) }, { head: 'Patient', cell: (r) => <Two a={r.patient_name} b={r.patient_code} /> }, { head: 'Treatment', cell: (r) => <Two a={r.treatment_name} b={toothText(r.tooth_number)} /> }, { head: 'Dentist', cell: (r) => r.doctor_name }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }, { head: 'Value', right: true, cell: (r) => <Two a={pkr(r.total)} b={r.invoiced ? 'Invoiced' : Number(r.total) ? 'Not invoiced' : undefined} /> }, ...(can('treatments.manage') ? [{ head: 'Actions', cell: (r: Row) => <RowActions name={r.treatment_name} onCopy={() => setCopy(r.id)} onDelete={() => setDel(doomed.treatment(r))} /> }] : [])]} />
    {copy && <TreatmentCopy id={copy} onClose={() => setCopy('')} />}{del && <DeleteDialog item={del} onClose={() => setDel(null)} />}
    {open && <TreatmentForm appointmentId={appt} onClose={() => { setOpen(false); if (appt) router.replace('/clinic'); }} />}</>;
}
