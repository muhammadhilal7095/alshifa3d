'use client';
import { toothText } from '@/components/teeth';
import { FileText, FlaskConical, HandCoins, Pencil, Plus, Power, Wallet } from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReceivePayment } from '@/components/billing';
import { Files } from '@/components/files';
import { FormModal } from '@/components/form';
import { LabSheet } from '@/components/lab-sheet';
import { Ledger } from '@/components/ledger';
import { ListView, Two } from '@/components/list';
import { CaseTags, NewCase } from '@/components/new-case';
import { DOCTOR } from '@/components/people';
import { PrintBar } from '@/components/print-bar';
import { DeleteButton, DeleteDialog, Doomed, doomed, RowActions } from '@/components/record-actions';
import { Badge, Button, Card, Details, Loading, More, Note, PageHeader, Stat, Stats, Tabs, useAction } from '@/components/ui';
import { api, Row, useGet } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Doctor() {
  const { id } = useParams<{ id: string }>(), url = useSearchParams(), { can } = useMe(), { busy, run } = useAction(), router = useRouter(), [tab, setTab] = useState(url.get('tab') ?? (can('cases.view') ? 'orders' : 'profile')), [m, setM] = useState(''), [copy, setCopy] = useState(''), [del, setDel] = useState<Doomed | null>(null);
  const ask = url.get('order') === '1' && can('cases.manage'), order = () => { setCopy(''); setM('order'); };
  useEffect(() => { if (!ask) return; setTab('orders'); order(); router.replace(`/doctors/${id}`, { scroll: false }); }, [ask]); // eslint-disable-line
  const { data: d, error } = useGet<Row>(`/doctors/${id}`), { data: sum } = useGet<Row>(can('ledgers.view') ? `/doctors/${id}/summary` : null), { data: files } = useGet<Row[]>(`/documents/DOCTOR/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!d) return <Loading />; const manage = can('doctors.manage'), canOrder = can('cases.manage') && d.status === 'ACTIVE';
  const tabs = ([['orders', 'Orders', can('cases.view')], ['profile', 'Profile', true], ['patients', 'Patients', can('patients.view')], ['invoices', 'Invoices', can('invoices.view')], ['sheet', 'Monthly sheet', can('ledgers.view')], ['ledger', 'Ledger', can('ledgers.view')]] as [string, string, boolean][]).filter((t) => t[2]).map(([a, b]): [string, string] => [a, b]);
  return <><PageHeader title={<>{d.full_name} <Badge value={d.status} /></>} sub={[d.doctor_code, d.clinic_name].filter(Boolean).join(', ')}>{manage && <><Button variant="outline" onClick={() => setM('edit')}><Pencil size={15} />Edit</Button><DeleteButton onClick={() => setM('delete')} /><More items={[{ text: d.status === 'ACTIVE' ? 'Deactivate' : 'Activate', icon: Power, onClick: () => { if (!busy) run(() => api.patch(`/doctors/${id}/status`, { status: d.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }), 'Status updated'); } }]} /></>}{can('payments.record') && <Button variant={canOrder ? 'outline' : 'primary'} onClick={() => setM('pay')}><HandCoins size={17} />Receive payment</Button>}{canOrder && <Button onClick={order}><Plus size={17} />Add new order</Button>}</PageHeader>
    {sum && <Stats className="mb-5 grid-cols-2 lg:grid-cols-4"><Stat icon={FileText} name="Charged" value={pkr(sum.total_charged)} /><Stat icon={HandCoins} name="Paid" value={pkr(sum.total_paid)} /><Stat icon={Wallet} name={Number(sum.balance) < 0 ? 'Held in advance' : 'Balance owed'} value={pkr(Math.abs(Number(sum.balance)))} tone={Number(sum.balance) > 0 ? 'bad' : undefined} /><Stat icon={FlaskConical} name="Orders" value={sum.total_cases} sub={`${sum.cases_month} this month`} /></Stats>}
    <Tabs tabs={tabs} value={tab} onChange={setTab} />
    {tab === 'profile' && <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Contact"><Details items={[['Phone', d.phone], ['WhatsApp', d.whatsapp], ['Email', d.email], ['City', d.city], ['Address', d.address], ['Affiliated', fdate(d.affiliation_date)], ['Notes', d.notes]]} /></Card><div className="space-y-4"><Card title="Other clinics" action={manage && <Button small variant="ghost" onClick={() => setM('clinic')}>Add clinic</Button>}>{d.clinics.length ? <ul className="space-y-2">{d.clinics.map((c: Row) => <li key={c.id} className="flex justify-between gap-3"><Two a={c.clinic_name} b={[c.phone, c.address].filter(Boolean).join(', ')} />{manage && <Button small variant="ghost" disabled={busy} onClick={() => run(() => api.del(`/doctors/${id}/clinics/${c.id}`), 'Clinic removed')}>Remove</Button>}</li>)}</ul> : <p className="text-muted">None recorded.</p>}</Card><Files files={files} view="/documents/files" upload={manage ? `/documents/DOCTOR/${id}` : undefined} /></div></div>}
    {tab === 'orders' && <ListView path="/cases" params={{ doctor_id: id }} href={(r) => `/laboratory/${r.id}`} quickDates empty={canOrder ? 'No orders from this doctor yet. Press Add new order to enter the first one.' : 'No orders from this doctor yet.'} actions={(f, total) => <PrintBar filters={f} total={total} url="/cases/print" params={{ doctor_id: id }} one="order" many="orders" />}
      filters={[{ name: 'from', label: 'Received from', date: true }, { name: 'to', label: 'To', date: true }]}
      columns={[{ head: 'Order', cell: (r) => <><Two a={r.case_number} b={fdate(r.received_date)} /><div className="flex flex-wrap gap-1"><CaseTags r={r} /></div></> }, { head: 'Patient', cell: (r) => r.patient_name }, { head: 'Work', cell: (r) => <Two a={<span className="line-clamp-2 max-w-56 font-normal">{r.items_summary}</span>} b={toothText(r.teeth)} /> }, { head: 'Delivery date', cell: (r) => fdate(r.expected_delivery_date) }, { head: 'Value', right: true, cell: (r) => <Two a={pkr(r.total)} b={r.invoiced ? 'Invoiced' : r.status === 'CANCELLED' ? undefined : 'Not invoiced'} /> }, ...(can('cases.manage') ? [{ head: 'Actions', cell: (r: Row) => <RowActions name={r.case_number} print={`/cases/${r.id}/print`} onCopy={() => { setCopy(r.id); setM('order'); }} onDelete={() => setDel(doomed.case(r))} /> }] : [])]} />}
    {tab === 'patients' && <ListView path={`/doctors/${id}/patients`} href={(r) => `/patients/${r.id}`} columns={[{ head: 'Patient', cell: (r) => <Two a={r.full_name} b={r.patient_code} /> }, { head: 'Phone', cell: (r) => r.phone }, { head: 'Since', cell: (r) => fdate(r.start_date) }, { head: 'Until', cell: (r) => (r.end_date ? fdate(r.end_date) : 'Current') }]} />}
    {tab === 'invoices' && <ListView path="/invoices" params={{ doctor_id: id }} href={(r) => `/invoices/${r.id}`} columns={[{ head: 'Invoice', cell: (r) => <Two a={r.invoice_number ?? 'Draft'} b={fdate(r.invoice_date)} /> }, { head: 'Patient', cell: (r) => r.patient_name }, { head: 'Status', cell: (r) => <Badge value={r.status} /> }, { head: 'Total', right: true, cell: (r) => pkr(r.total_amount) }, { head: 'Balance', right: true, cell: (r) => pkr(r.balance) }]} />}
    {tab === 'sheet' && <LabSheet doctorId={id} />}
    {tab === 'ledger' && <Ledger base={`/doctors/${id}`} />}
    {m === 'order' && canOrder && <NewCase key={copy} doctor={d} copyOf={copy || undefined} onClose={() => setM('')} />}{del && <DeleteDialog item={del} onClose={() => setDel(null)} />}
    {m === 'delete' && <DeleteDialog item={doomed.doctor(d, '/doctors')} onClose={() => setM('')} />}{m === 'edit' && <FormModal title="Edit doctor" path={`/doctors/${id}`} method="patch" fields={DOCTOR} initial={d} onClose={() => setM('')} />}{m === 'clinic' && <FormModal title="Add clinic" path={`/doctors/${id}/clinics`} onClose={() => setM('')} fields={[{ name: 'clinic_name', label: 'Clinic name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', type: 'textarea' }]} />}{m === 'pay' && <ReceivePayment payer={{ type: 'DOCTOR', id, name: d.full_name }} onClose={() => setM('')} />}</>;
}
