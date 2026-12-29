'use client';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { LabSheet } from '@/components/lab-sheet';
import { ListView, Two } from '@/components/list';
import { CASE_STATUSES, NewCase } from '@/components/new-case';
import { PrintBar } from '@/components/print-bar';
import { DeleteDialog, Doomed, doomed, RowActions } from '@/components/record-actions';
import { Badge, Button, PageHeader, Tabs } from '@/components/ui';
import { Row } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Laboratory() {
  const { can } = useMe(), [open, setOpen] = useState(useSearchParams().get('new') === '1'), [tab, setTab] = useState('/cases'), [copy, setCopy] = useState(''), [del, setDel] = useState<Doomed | null>(null);
  return <><PageHeader title="Laboratory" sub="Work sent by doctors. Create a case, update its progress, then create the invoice.">{can('cases.manage') && <Button onClick={() => setOpen(true)}><Plus size={17} />New case</Button>}</PageHeader><Tabs value={tab} onChange={setTab} tabs={[['/cases', 'All cases'], ['/cases/pending', 'In production'], ['/cases/delivered', 'Delivered'], ...(can('ledgers.view') ? [['sheet', 'Monthly sheet'] as [string, string]] : [])]} />
    {tab === 'sheet' ? <LabSheet /> : <ListView key={tab} path={tab} href={(r) => `/laboratory/${r.id}`} empty="No cases here." quickDates actions={(f, total) => <PrintBar filters={f} total={total} url="/cases/print" params={{ view: tab.split('/')[2] }} one="case" many="cases" />} filters={[...(tab === '/cases' ? [{ name: 'status', label: 'Status', options: CASE_STATUSES }, { name: 'overdue', label: 'Due', options: [{ value: 'true', label: 'Overdue only' }] }] : []), { name: 'priority', label: 'Priority', options: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] }, { name: 'doctor_id', label: 'Doctor', pick: 'doctor' }, { name: 'patient_id', label: 'Patient', pick: 'patient' }, { name: 'from', label: 'Received from', date: true }, { name: 'to', label: 'To', date: true }]}
      columns={[{ head: 'Case', cell: (r) => <Two a={r.case_number} b={fdate(r.received_date)} /> }, { head: 'Doctor', cell: (r) => <Two a={r.doctor_name} b={r.clinic_name} /> }, { head: 'Patient', cell: (r) => r.patient_name }, { head: 'Work', cell: (r) => <span className="line-clamp-2 max-w-56">{r.items_summary}</span> }, { head: 'Status', cell: (r) => <div className="flex flex-wrap gap-1"><Badge value={r.status} />{r.priority !== 'NORMAL' && <Badge value={r.priority} />}</div> }, { head: 'Due', cell: (r) => <Two a={fdate(r.expected_delivery_date)} b={r.overdue ? <span className="font-medium text-bad">Overdue</span> : undefined} /> }, { head: 'Value', right: true, cell: (r) => <Two a={pkr(r.total)} b={r.invoiced ? 'Invoiced' : r.status === 'CANCELLED' ? undefined : 'Not invoiced'} /> }, ...(can('cases.manage') ? [{ head: 'Actions', cell: (r: Row) => <RowActions name={r.case_number} print={`/cases/${r.id}/print`} onCopy={() => setCopy(r.id)} onDelete={() => setDel(doomed.case(r))} /> }] : [])]} />}
    {open && <NewCase onClose={() => setOpen(false)} />}{copy && <NewCase copyOf={copy} onClose={() => setCopy('')} />}{del && <DeleteDialog item={del} onClose={() => setDel(null)} />}</>;
}
