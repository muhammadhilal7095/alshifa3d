'use client';
import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { FormModal } from '@/components/form';
import { ListView, Two, Person } from '@/components/list';
import { DOCTOR } from '@/components/people';
import { DoctorFigures } from '@/components/figures';
import { useSaved } from '@/components/saved';
import { Badge, Button, LinkButton, PageHeader } from '@/components/ui';
import { Row } from '@/lib/api';
import { fdate, today } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Doctors() {
  const { can } = useMe(), router = useRouter(), saved = useSaved(), [open, setOpen] = useState(useSearchParams().get('new') === '1');
  return <><PageHeader title="Doctors" sub="Doctors who send work to the laboratory, and the clinic’s dentists.">{can('doctors.manage') && <Button onClick={() => setOpen(true)}><Plus size={17} />Add doctor</Button>}</PageHeader><DoctorFigures /><ListView path="/doctors" href={(r) => `/doctors/${r.id}`} empty="No doctors yet." filters={[{ name: 'status', label: 'Status', options: ['ACTIVE', 'INACTIVE'] }]}
    columns={[{ head: 'Doctor', cell: (r) => <Person name={r.full_name} sub={r.doctor_code} /> }, { head: 'Clinic', cell: (r) => <Two a={r.clinic_name ?? '-'} b={r.city} /> }, { head: 'Phone', cell: (r) => r.phone }, { head: 'Affiliated', cell: (r) => fdate(r.affiliation_date) }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }, ...(can('cases.manage') ? [{ head: 'Order', cell: (r: Row) => r.status === 'ACTIVE' ? <LinkButton small href={`/doctors/${r.id}?order=1`}><Plus size={15} />Add new order</LinkButton> : '-' }] : [])]} />
    {open && <FormModal title="Add doctor" path="/doctors" done="" fields={DOCTOR} initial={{ affiliation_date: today() }} onClose={() => setOpen(false)} onDone={(r) => { saved({ title: 'Doctor added', name: r.full_name, lines: [['Doctor code', r.doctor_code], ['Clinic', r.clinic_name], ['City', r.city], ['Phone', r.phone]], actions: [{ label: 'Add another', icon: Plus, href: '/doctors?new=1' }, ...(can('cases.manage') ? [{ label: 'Add new order', icon: Plus, href: `/doctors/${r.id}?order=1` }] : [])] }); router.push(`/doctors/${r.id}`); }} />}</>;
}
