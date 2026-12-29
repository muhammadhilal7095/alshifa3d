'use client';
import { toothText } from '@/components/teeth';
import { Pencil, Receipt } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Files } from '@/components/files';
import { FormModal } from '@/components/form';
import { CopyButton, DeleteButton, DeleteDialog, doomed } from '@/components/record-actions';
import { TreatmentForm } from '@/components/treatment';
import { Badge, Button, Card, Details, Empty, LinkButton, Loading, Note, PageHeader, Table } from '@/components/ui';
import { Row, useGet } from '@/lib/api';
import { fdate, fdatetime, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Treatment() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), [m, setM] = useState(''); const { data: t, error } = useGet<Row>(`/treatments/${id}`), { data: files } = useGet<Row[]>(`/documents/TREATMENT/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!t) return <Loading />; const manage = can('treatments.manage');
  return <><PageHeader title={<>{t.treatment_name} <Badge value={t.status} /></>} sub={`${t.patient_name}, ${fdate(t.treatment_date)}`}>{manage && <Button variant="outline" onClick={() => setM('edit')}><Pencil size={15} />Edit</Button>}{manage && <><CopyButton onClick={() => setM('copy')} /><DeleteButton onClick={() => setM('delete')} /></>}{can('invoices.create') && !t.invoiced && t.items.length > 0 && t.status !== 'CANCELLED' && <LinkButton variant="primary" href={`/pos?treatment=${id}`}><Receipt size={16} />Create invoice</LinkButton>}</PageHeader>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]"><div className="min-w-0 space-y-4"><Card title="Clinical notes" action={manage && <Button small variant="ghost" onClick={() => setM('note')}>Add note</Button>}>{t.description && <p className="mb-3 whitespace-pre-line">{t.description}</p>}{t.clinical_notes.length ? <ul className="space-y-3">{t.clinical_notes.map((n: Row) => <li key={n.id} className="border-l-2 border-brand pl-3"><p className="whitespace-pre-line">{n.note}</p><p className="text-xs text-muted">{n.author}, {fdatetime(n.created_at)}</p></li>)}</ul> : !t.description && <p className="text-muted">No notes yet.</p>}</Card>
      <Card title="Services" flush action={t.invoiced && <Badge tone="good">Invoiced</Badge>}>{t.items.length ? <Table head={['Service', ['Qty', 'right'], ['Price', 'right'], ['Discount', 'right'], ['Amount', 'right']]}>{t.items.map((i: Row) => <tr key={i.id}><td>{i.service_name}</td><td className="num text-right">{Number(i.quantity)}</td><td className="num text-right">{pkr(i.unit_price)}</td><td className="num text-right">{Number(i.discount) ? pkr(i.discount) : '-'}</td><td className="num text-right">{pkr(i.line_total)}</td></tr>)}</Table> : <Empty>No billable services.</Empty>}</Card></div>
      <div className="space-y-4"><Card title="Details"><Details items={[['Patient', <Link key="p" className="text-brand hover:underline" href={`/patients/${t.patient_id}`}>{t.patient_name}</Link>], ['Dentist', t.doctor_name], ['Teeth', toothText(t.tooth_number)], ['Date', fdate(t.treatment_date)]]} /></Card><Files files={files} view="/documents/files" upload={manage ? `/documents/TREATMENT/${id}` : undefined} /></div></div>
    {m === 'copy' && <TreatmentForm copy={t} onClose={() => setM('')} />}{m === 'delete' && <DeleteDialog item={doomed.treatment(t, '/clinic')} onClose={() => setM('')} />}{m === 'edit' && <TreatmentForm existing={t} onClose={() => setM('')} />}{m === 'note' && <FormModal title="Add clinical note" path={`/treatments/${id}/notes`} done="Note added" onClose={() => setM('')} fields={[{ name: 'note', label: 'Note', type: 'textarea', required: true, hint: 'Notes are permanent and carry your name' }]} />}</>;
}
