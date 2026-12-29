'use client';
import { HandCoins, Pencil, Power } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ReceivePayment } from '@/components/billing';
import { Files } from '@/components/files';
import { FormModal } from '@/components/form';
import { Ledger } from '@/components/ledger';
import { ListView, Two } from '@/components/list';
import { PATIENT } from '@/components/people';
import { DeleteButton, DeleteDialog, doomed } from '@/components/record-actions';
import { toothText } from '@/components/teeth';
import { Badge, Button, Card, Details, Empty, Loading, More, Note, PageHeader, Tabs, useAction } from '@/components/ui';
import { api, Row, useGet } from '@/lib/api';
import { CaseTags } from '@/components/new-case';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
const LINK: Record<string, string> = { TREATMENT: '/clinic', CASE: '/laboratory', INVOICE: '/invoices', PAYMENT: '/payments' };
export default function Patient() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), { busy, run } = useAction(), [tab, setTab] = useState('profile'), [m, setM] = useState('');
  const { data: p, error } = useGet<Row>(`/patients/${id}`), { data: history } = useGet<Row[]>(tab === 'history' ? `/patients/${id}/history` : null), { data: files } = useGet<Row[]>(`/documents/PATIENT/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!p) return <Loading />; const edit = can('patients.update');
  const tabs = ([['profile', 'Profile', true], ['history', 'History', true], ['treatments', 'Treatments', can('treatments.view')], ['cases', 'Lab cases', can('cases.view')], ['invoices', 'Invoices', can('invoices.view')], ['payments', 'Payments', can('payments.view')], ['ledger', 'Ledger', can('ledgers.view')]] as [string, string, boolean][]).filter((t) => t[2]).map(([a, b]): [string, string] => [a, b]);
  return <><PageHeader title={<>{p.full_name} <Badge value={p.status} /></>} sub={[p.patient_code, p.phone].filter(Boolean).join(', ')}>{edit && <><Button variant="outline" onClick={() => setM('edit')}><Pencil size={15} />Edit</Button><DeleteButton onClick={() => setM('delete')} /><More items={[{ text: p.status === 'ACTIVE' ? 'Deactivate' : 'Activate', icon: Power, onClick: () => { if (!busy) run(() => api.patch(`/patients/${id}`, { status: p.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }), 'Status updated'); } }]} /></>}{can('payments.record') && <Button onClick={() => setM('pay')}><HandCoins size={17} />Receive payment</Button>}</PageHeader>
    {p.medical_notes && <div className="mb-4"><Note tone="warn"><b className="font-semibold">Medical notes:</b> {p.medical_notes}</Note></div>}<Tabs tabs={tabs} value={tab} onChange={setTab} />
    {tab === 'profile' && <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Details"><Details items={[['Father’s name', p.father_name], ['Gender', label(p.gender)], ['Date of birth', fdate(p.date_of_birth)], ['Phone', p.phone], ['Address', p.address], ['Registered', fdate(p.registration_date)]]} /></Card><div className="space-y-4"><Card title="Referring doctors" action={edit && <Button small variant="ghost" onClick={() => setM('link')}>Link doctor</Button>}>{p.doctors.length ? <ul className="space-y-2.5">{p.doctors.map((d: Row) => <li key={d.id} className="flex items-start justify-between gap-3"><Two a={<>{d.full_name} {d.is_primary && <Badge tone="info">Primary</Badge>}</>} b={`${fdate(d.start_date)} to ${d.end_date ? fdate(d.end_date) : 'now'}`} />{edit && !d.end_date && <Button small variant="ghost" disabled={busy} onClick={() => run(() => api.del(`/patients/${id}/doctors/${d.doctor_id}`), 'Link ended')}>End</Button>}</li>)}</ul> : <p className="text-muted">None linked.</p>}</Card><Files files={files} view="/documents/files" upload={edit ? `/documents/PATIENT/${id}` : undefined} /></div></div>}
    {tab === 'history' && <Card>{!history ? <Loading /> : history.length ? <ol className="space-y-3">{history.map((h) => { const body = <><div className="font-medium">{h.title}{h.reference && <span className="font-normal text-muted"> {h.kind === 'TREATMENT' ? toothText(h.reference) : h.reference}</span>}</div><div className="flex flex-wrap items-center gap-2 text-muted">{fdate(h.date)}{(h.kind !== 'CASE' || h.status === 'CANCELLED') && <Badge value={h.status} />}{h.amount && <span className="num">{pkr(h.amount)}</span>}</div></>; return <li key={h.kind + h.id} className="border-l-2 border-line pl-3">{LINK[h.kind] ? <Link href={`${LINK[h.kind]}/${h.id}`} className="block hover:text-brand">{body}</Link> : body}</li>; })}</ol> : <Empty>No history yet.</Empty>}</Card>}
    {tab === 'treatments' && <ListView path={`/patients/${id}/treatments`} search={false} href={(r) => `/clinic/${r.id}`} columns={[{ head: 'Date', cell: (r) => fdate(r.treatment_date) }, { head: 'Treatment', cell: (r) => r.treatment_name }, { head: 'Teeth', cell: (r) => toothText(r.tooth_number) }, { head: 'Dentist', cell: (r) => r.doctor_name }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }]} />}
    {tab === 'cases' && <ListView path={`/patients/${id}/cases`} search={false} href={(r) => `/laboratory/${r.id}`} columns={[{ head: 'Case', cell: (r) => <>{r.case_number} <CaseTags r={r} /></> }, { head: 'Received', cell: (r) => fdate(r.received_date) }, { head: 'Doctor', cell: (r) => r.doctor_name }]} />}
    {tab === 'invoices' && <ListView path={`/patients/${id}/invoices`} search={false} href={(r) => `/invoices/${r.id}`} columns={[{ head: 'Invoice', cell: (r) => <Two a={r.invoice_number ?? 'Draft'} b={label(r.invoice_type)} /> }, { head: 'Date', cell: (r) => fdate(r.invoice_date) }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }, { head: 'Total', right: true, cell: (r) => pkr(r.total_amount) }, { head: 'Balance', right: true, cell: (r) => pkr(r.balance) }]} />}
    {tab === 'payments' && <ListView path={`/patients/${id}/payments`} search={false} href={(r) => `/payments/${r.id}`} columns={[{ head: 'Receipt', cell: (r) => r.payment_number }, { head: 'Date', cell: (r) => fdate(r.payment_date) }, { head: 'Method', cell: (r) => label(r.payment_method) }, { head: 'Amount', right: true, cell: (r) => pkr(r.amount) }]} />}
    {tab === 'ledger' && <Ledger base={`/patients/${id}`} />}
    {m === 'delete' && <DeleteDialog item={doomed.patient(p, '/patients')} onClose={() => setM('')} />}{m === 'edit' && <FormModal title="Edit patient" path={`/patients/${id}`} method="patch" fields={PATIENT} initial={p} onClose={() => setM('')} />}{m === 'link' && <FormModal title="Link referring doctor" path={`/patients/${id}/doctors`} onClose={() => setM('')} fields={[{ name: 'doctor_id', label: 'Doctor', type: 'pick', pick: 'doctor', required: true }, { name: 'is_primary', label: 'Primary doctor', type: 'check' }]} />}{m === 'pay' && <ReceivePayment payer={{ type: 'PATIENT', id, name: p.full_name }} onClose={() => setM('')} />}</>;
}
