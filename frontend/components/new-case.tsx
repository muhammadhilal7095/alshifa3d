'use client';
import { Plus, Printer, Receipt } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, Row, useGet } from '@/lib/api';
import { fdate, pkr, today } from '@/lib/format';
import { useMe } from '@/lib/me';
import { LineRow, linesTotal, newLine, OrderWork } from './billing';
import { Field, Input, Picker, SubmitError, useSubmit } from './form';
import { useSaved } from './saved';
import { countTeeth, toothText } from './teeth';
import { Button, Modal, Note } from './ui';

export const CASE_STATUSES = ['NEW', 'IN_PROGRESS', 'TRIAL', 'ON_HOLD', 'READY', 'DELIVERED', 'CANCELLED'];
/** The new case form; `copyOf` fills it in from another case. With `doctor` it is that doctor's order form, and stays on their page. */
export function NewCase({ copyOf, doctor, onClose }: { copyOf?: string; doctor?: Row; onClose: () => void }) {
  const { data, error } = useGet<Row>(copyOf ? `/cases/${copyOf}` : null);
  if (error) return <Modal title={doctor ? 'New order' : 'New laboratory case'} onClose={onClose}><Note>{error.message}</Note></Modal>;
  return copyOf && !data ? null : <Form from={data} doctor={doctor} onClose={onClose} />;
}
function Form({ from: c0, doctor, onClose }: { from?: Row; doctor?: Row; onClose: () => void }) {
  const router = useRouter(), saved = useSaved(), { can } = useMe(), word = doctor ? 'order' : 'case';
  const [f, setF] = useState<Row>({ patient_id: c0?.patient_id ?? '', doctor_id: doctor?.id ?? c0?.doctor_id ?? '', received_date: today(), expected_delivery_date: '', priority: c0?.priority ?? 'NORMAL', case_type: c0?.case_type ?? '', instructions: c0?.instructions ?? '' }), [lines, setLines] = useState<LineRow[]>(() => c0?.items.length ? c0.items.map((i: Row) => newLine({ service_id: i.service_id, description: i.particulars, tooth: i.tooth_number ?? '', whole: countTeeth(i.tooth_number) > 1 && Number(i.units) === 1, quantity: String(Number(i.units)), unit_price: String(Number(i.unit_price)), discount: Number(i.discount) ? String(Number(i.discount)) : '' })) : [newLine()]);
  const [fresh, setFresh] = useState<{ full_name: string; phone: string } | null>(null); // a patient who is not registered yet
  const s = useSubmit((extra) => api.post('/cases', { ...f, ...extra, new_patient: fresh, items: lines.map((l) => ({ service_id: l.service_id, new_service: l.service_id ? null : l.description, tooth_number: l.tooth, units: l.quantity, unit_price: l.unit_price, discount: l.discount })) }), (c) => {
    onClose();
    saved({ title: doctor ? 'Order saved' : 'Laboratory case created', name: c.items_summary, amount: pkr(c.total), lines: [[doctor ? 'Order no.' : 'Case no.', c.case_number], ['Doctor', c.doctor_name], ['Patient', c.patient_name], ['Teeth', toothText(c.teeth)], ['Received', fdate(c.received_date)], ['Delivery due', c.expected_delivery_date && fdate(c.expected_delivery_date)]],
      actions: [doctor ? { label: 'Add another', icon: Plus, href: `/doctors/${doctor.id}?order=1` } : { label: 'New case', icon: Plus, href: '/laboratory?new=1' }, ...(can('invoices.create') ? [{ label: 'Create invoice', icon: Receipt, href: `/pos?case=${c.id}` }] : []), { label: 'Print order', icon: Printer, file: `/cases/${c.id}/print` }] });
    if (!doctor) router.push(`/laboratory/${c.id}`);
  });
  const set = (k: string) => (v: any) => setF((o) => ({ ...o, [k]: v }));
  const missing = [!f.doctor_id && 'the doctor', !f.patient_id && !fresh && 'the patient', lines.some((l) => !l.service_id && !l.added) && 'the work', lines.some((l) => (l.service_id || l.added) && l.unit_price === '') && 'the price'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
  return <Modal title={doctor ? 'New order' : 'New laboratory case'} wide onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.submit(); }}>
    {c0 && <Note tone="info">Copied from {c0.case_number}. Check the details, then save the new {word}.</Note>}
    <div className="grid items-start gap-x-4 gap-y-3 sm:grid-cols-2">
      {doctor ? <div className="min-w-0"><span className="mb-1 block text-[13px] font-medium">Doctor</span><div className="flex min-h-[38px] items-center justify-between gap-3 rounded-lg border border-line bg-brand-soft px-2.5 py-1.5"><b className="min-w-0 break-words font-semibold">{doctor.full_name}</b><span className="shrink-0 text-[13px] text-muted">{doctor.doctor_code}</span></div></div>
        : <Field label="Doctor" required>{(p) => <Picker {...p} kind="doctor" value={f.doctor_id} text={c0?.doctor_name} onPick={(r) => set('doctor_id')(r?.id ?? '')} />}</Field>}
      <div className="space-y-2"><Field label="Patient" required>{(p) => <Picker {...p} kind="patient" placeholder={can('patients.create') ? 'Choose, or type a new name' : undefined} value={fresh ? 'new' : f.patient_id} text={c0?.patient_name} onAdd={can('patients.create') ? (full_name) => { setFresh({ full_name, phone: fresh?.phone ?? '' }); set('patient_id')(''); } : undefined} onPick={(r) => { setFresh(null); set('patient_id')(r?.id ?? ''); }} />}</Field>
        {fresh && <><input aria-label="Patient’s phone" type="tel" autoComplete="off" className="control" placeholder="New patient’s phone (optional)" value={fresh.phone} aria-invalid={s.error?.field('new_patient.phone') ? true : undefined} onChange={(e) => setFresh({ ...fresh, phone: e.target.value })} />{s.error?.field('new_patient.phone') && <p className="text-xs text-bad">{s.error.field('new_patient.phone')}</p>}</>}</div>
      <Input f={{ name: 'r', label: 'Received', type: 'date', required: true }} value={f.received_date} onChange={set('received_date')} /><Input f={{ name: 'd', label: 'Delivery date', type: 'date' }} value={f.expected_delivery_date} onChange={set('expected_delivery_date')} /></div>
    <OrderWork canAdd={can('services.manage')} value={lines} onChange={setLines} />
    <div className="space-y-3 border-t border-line pt-4"><Field label="Shade and instructions">{(p) => <textarea {...p} rows={2} className="control" placeholder="For example shade A2" value={f.instructions} onChange={(e) => set('instructions')(e.target.value)} />}</Field>
      <label className="flex w-fit items-center gap-2"><input type="checkbox" className="size-4 accent-brand" checked={f.priority === 'URGENT'} onChange={(e) => set('priority')(e.target.checked ? 'URGENT' : 'NORMAL')} />This {word} is urgent</label></div><SubmitError s={s} />
    <div className="sticky bottom-0 z-10 -mx-5 !-mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line bg-surface px-5 py-3"><div className="min-w-0"><span className="text-muted">Total </span><b className="num text-lg font-bold text-brand">{pkr(linesTotal(lines))}</b>{missing && <div className="text-[13px] text-muted">Still needed: {missing}</div>}</div>
      <div className="flex gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={s.busy || !!missing}>{s.busy ? 'Saving…' : doctor ? 'Save order' : 'Create case'}</Button></div></div></form></Modal>;
}
