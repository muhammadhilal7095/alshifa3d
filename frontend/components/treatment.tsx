'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, Row, useGet } from '@/lib/api';
import { fdate, label, pkr, today } from '@/lib/format';
import { LineRow, Lines, newLine } from './billing';
import { Field, Input, Picker, SubmitError, useSubmit } from './form';
import { useSaved } from './saved';
import { toothText } from './teeth';
import { Button, Modal, Note, useToast } from './ui';
/** The treatment form, filled in from another treatment. */
export function TreatmentCopy({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useGet<Row>(`/treatments/${id}`);
  if (error) return <Modal title="Record treatment" onClose={onClose}><Note>{error.message}</Note></Modal>;
  return data ? <TreatmentForm copy={data} onClose={onClose} /> : null;
}
export function TreatmentForm({ existing, copy, appointmentId, onClose }: { existing?: Row; copy?: Row; appointmentId?: string | null; onClose: () => void }) {
  const from = existing ?? copy;
  const router = useRouter(), toast = useToast(), saved = useSaved(); const { data: a } = useGet<Row>(appointmentId ? `/appointments/${appointmentId}` : null);
  const [f, setF] = useState<Row>(copy ? { ...copy, appointment_id: undefined, treatment_date: today() } : existing ?? { patient_id: '', doctor_id: '', treatment_date: today(), treatment_name: '', tooth_number: '', description: '', status: 'COMPLETED' });
  const [lines, setLines] = useState<LineRow[]>(from?.items.length ? from.items.map((i: Row) => newLine({ service_id: i.service_id, description: i.service_name, quantity: String(Number(i.quantity)), unit_price: String(Number(i.unit_price)), discount: Number(i.discount) ? String(Number(i.discount)) : '' })) : [newLine()]);
  useEffect(() => { if (a) setF((o) => ({ ...o, patient_id: a.patient_id, patient_name: a.patient_name, doctor_id: a.doctor_id ?? '', doctor_name: a.doctor_name, appointment_id: a.id, treatment_name: o.treatment_name || a.appointment_type })); }, [a]);
  const s = useSubmit(() => {
    const { patient_id, doctor_id, appointment_id, treatment_date, treatment_name, tooth_number, description, status } = f;
    const b: Row = { doctor_id, appointment_id, treatment_date, treatment_name, tooth_number, description, status };
    if (!existing?.invoiced) b.items = lines.filter((l) => l.service_id).map((l) => ({ service_id: l.service_id, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount }));
    return existing ? api.patch(`/treatments/${existing.id}`, b) : api.post('/treatments', { ...b, patient_id });
  }, (t) => { onClose(); if (existing) toast('Treatment saved'); else { saved({ title: 'Treatment saved', name: t.treatment_name, amount: Number(t.total) ? pkr(t.total) : undefined, lines: [['Patient', t.patient_name], ['Dentist', t.doctor_name], ['Teeth', toothText(t.tooth_number)], ['Date', fdate(t.treatment_date)], ['Status', label(t.status)]] }); router.push(`/clinic/${t.id}`); } });
  const set = (k: string) => (v: any) => setF((o) => ({ ...o, [k]: v }));
  return <Modal wide title={existing ? 'Edit treatment' : 'Record treatment'} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.submit(); }}>{copy && <Note tone="info">Copied from the treatment on {fdate(copy.treatment_date)}. Check the details, then save the new one.</Note>}<div className="grid gap-4 sm:grid-cols-2">
    <Field label="Patient" required>{(p) => <Picker {...p} kind="patient" disabled={!!existing || !!appointmentId} value={f.patient_id} text={f.patient_name} onPick={(r) => setF({ ...f, patient_id: r?.id ?? '', patient_name: r?.full_name })} />}</Field><Field label="Dentist" required>{(p) => <Picker {...p} kind="doctor" value={f.doctor_id} text={f.doctor_name} onPick={(r) => setF({ ...f, doctor_id: r?.id ?? '', doctor_name: r?.full_name })} />}</Field>
    <Input f={{ name: 't', label: 'Treatment', required: true }} value={f.treatment_name} onChange={set('treatment_name')} /><Input f={{ name: 'd', label: 'Date', type: 'date', required: true }} value={f.treatment_date} onChange={set('treatment_date')} /><Input f={{ name: 's', label: 'Status', type: 'select', required: true, options: ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] }} value={f.status} onChange={set('status')} /></div>
    <Input f={{ name: 'n', label: 'Teeth', type: 'teeth' }} value={f.tooth_number} onChange={set('tooth_number')} />
    <Input f={{ name: 'x', label: 'Clinical description', type: 'textarea' }} value={f.description} onChange={set('description')} />{existing?.invoiced ? <p className="text-muted">Billed services are locked because this treatment is invoiced.</p> : <div><h3 className="mb-2 font-semibold">Services to bill</h3><Lines kind="clinicService" serviceOnly value={lines} onChange={setLines} /></div>}
    <SubmitError s={s} /><div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={s.busy || !f.patient_id || !f.doctor_id}>{s.busy ? 'Saving…' : 'Save treatment'}</Button></div></form></Modal>;
}
