'use client';
import { Plus, Printer, Receipt } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, Row, useGet } from '@/lib/api';
import { fdate, pkr, sum, today } from '@/lib/format';
import { useMe } from '@/lib/me';
import { LineRow, linesTotal, newLine, OrderWork } from './billing';
import { Field, Input, MethodSelect, Picker, SubmitError, useSubmit } from './form';
import { useSaved } from './saved';
import { countTeeth, toothText } from './teeth';
import { Badge, Button, Modal, Note } from './ui';

/** Shown only when there is something to say: cancelled, or a priority other than normal. */
export const CaseTags = ({ r }: { r: Row }) => <>{r.status === 'CANCELLED' && <Badge value={r.status} />}{r.priority && r.priority !== 'NORMAL' && <Badge value={r.priority} />}</>;
/** The new case form; `copyOf` fills it in from another case. With `doctor` it is that doctor's order form, and stays on their page. */
export function NewCase({ copyOf, doctor, onClose }: { copyOf?: string; doctor?: Row; onClose: () => void }) {
  const { data, error } = useGet<Row>(copyOf ? `/cases/${copyOf}` : null);
  if (error) return <Modal title={doctor ? 'New order' : 'New laboratory case'} onClose={onClose}><Note>{error.message}</Note></Modal>;
  return copyOf && !data ? null : <Form from={data} doctor={doctor} onClose={onClose} />;
}
function Form({ from: c0, doctor, onClose }: { from?: Row; doctor?: Row; onClose: () => void }) {
  const router = useRouter(), saved = useSaved(), { can } = useMe(), word = doctor ? 'order' : 'case';
  const [f, setF] = useState<Row>({ patient_id: c0?.patient_id ?? '', doctor_id: doctor?.id ?? c0?.doctor_id ?? '', received_date: today(), expected_delivery_date: '', priority: c0?.priority ?? 'NORMAL', case_type: c0?.case_type ?? '', instructions: c0?.instructions ?? '' }), [lines, setLines] = useState<LineRow[]>(() => c0?.items.length ? c0.items.map((i: Row) => newLine({ service_id: i.service_id, description: i.service_id ? i.particulars : '', tooth: i.tooth_number ?? '', whole: countTeeth(i.tooth_number) > 1 && Number(i.units) === 1, quantity: String(Number(i.units)), unit_price: String(Number(i.unit_price)), discount: Number(i.discount) ? String(Number(i.discount)) : '' })) : [newLine()]);
  const canBill = can('invoices.create') && can('invoices.approve'), [bill, setBill] = useState(canBill), [paid, setPaid] = useState({ received: '', payment_method: '' });
  const [fresh, setFresh] = useState<{ full_name: string; phone: string } | null>(null); // a patient who is not registered yet
  const s = useSubmit((extra, key) => api.post('/cases', { ...f, ...extra, account: bill ? paid : null, new_patient: fresh, items: lines.map((l) => ({ service_id: l.service_id, new_service: l.added ? l.description : null, tooth_number: l.tooth, units: l.quantity, unit_price: l.unit_price, discount: l.discount })) }, key), (c) => {
    onClose();
    saved({ title: doctor ? 'Order saved' : 'Laboratory case created', name: c.items_summary, amount: pkr(c.total), lines: [[doctor ? 'Order no.' : 'Case no.', c.case_number], ['Doctor', c.doctor_name], ['Patient', c.patient_name], ['Teeth', toothText(c.teeth)], ['Date', fdate(c.received_date)], ['Delivery due', c.expected_delivery_date && fdate(c.expected_delivery_date)], ...(c.bill ? [['Invoice no.', c.bill.numbers], ['Received', Number(paid.received) > 0 ? pkr(paid.received) : 'Nothing yet'], ['Balance of this order', pkr(c.bill.balance)]] as [string, string][] : [])],
      actions: [doctor ? { label: 'Add another', icon: Plus, href: `/doctors/${doctor.id}?order=1` } : { label: 'New case', icon: Plus, href: '/laboratory?new=1' }, ...(can('invoices.create') && !c.bill ? [{ label: 'Create invoice', icon: Receipt, href: `/pos?case=${c.id}` }] : []), { label: 'Print order', icon: Printer, file: `/cases/${c.id}/print` }] });
    if (!doctor) router.push(`/laboratory/${c.id}`);
  });
  const set = (k: string) => (v: any) => setF((o) => ({ ...o, [k]: v }));
  const missing = [!f.doctor_id && 'the doctor', !f.patient_id && !fresh && 'the patient', lines.some((l) => l.typed) && 'the work you typed', lines.some((l) => l.unit_price === '') && 'the price'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
  return <Modal title={doctor ? 'New order' : 'New laboratory case'} wide onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.submit(); }}>
    {c0 && <Note tone="info">Copied from {c0.case_number}. Check the details, then save the new {word}.</Note>}
    <div className="grid items-start gap-x-4 gap-y-3 sm:grid-cols-2">
      {doctor ? <div className="min-w-0"><span className="mb-1 block text-[13px] font-medium">Doctor</span><div className="flex min-h-[38px] items-center justify-between gap-3 rounded-lg border border-line bg-brand-soft px-2.5 py-1.5"><b className="min-w-0 break-words font-semibold">{doctor.full_name}</b><span className="shrink-0 text-[13px] text-muted">{doctor.doctor_code}</span></div></div>
        : <Field label="Doctor" required>{(p) => <Picker {...p} kind="doctor" value={f.doctor_id} text={c0?.doctor_name} onPick={(r) => set('doctor_id')(r?.id ?? '')} />}</Field>}
      <div className="space-y-2"><Field label="Patient" required>{(p) => <Picker {...p} kind="patient" placeholder={can('patients.create') ? 'Choose, or type a new name' : undefined} value={fresh ? 'new' : f.patient_id} text={c0?.patient_name} onAdd={can('patients.create') ? (full_name) => { setFresh({ full_name, phone: fresh?.phone ?? '' }); set('patient_id')(''); } : undefined} onPick={(r) => { setFresh(null); set('patient_id')(r?.id ?? ''); }} />}</Field>
        {fresh && <><input aria-label="Patient’s phone" type="tel" autoComplete="off" className="control" placeholder="New patient’s phone (optional)" value={fresh.phone} aria-invalid={s.error?.field('new_patient.phone') ? true : undefined} onChange={(e) => setFresh({ ...fresh, phone: e.target.value })} />{s.error?.field('new_patient.phone') && <p className="text-xs text-bad">{s.error.field('new_patient.phone')}</p>}</>}</div>
      <Input f={{ name: 'r', label: 'Date', type: 'date', required: true }} value={f.received_date} onChange={set('received_date')} /><Input f={{ name: 'd', label: 'Delivery date', type: 'date' }} value={f.expected_delivery_date} onChange={set('expected_delivery_date')} /></div>
    <OrderWork canAdd={can('services.manage')} value={lines} onChange={setLines} />
    {canBill && <Account doctorId={f.doctor_id} lines={lines} on={bill} setOn={setBill} paid={paid} setPaid={setPaid} />}
    <div className="space-y-3 border-t border-line pt-4"><Field label="Shade and instructions">{(p) => <textarea {...p} rows={2} className="control" placeholder="For example shade A2" value={f.instructions} onChange={(e) => set('instructions')(e.target.value)} />}</Field>
      <label className="flex w-fit items-center gap-2"><input type="checkbox" className="size-4 accent-brand" checked={f.priority === 'URGENT'} onChange={(e) => set('priority')(e.target.checked ? 'URGENT' : 'NORMAL')} />This {word} is urgent</label></div>
    <div className="sticky bottom-0 z-10 -mx-5 !-mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line bg-surface px-5 py-3">{s.error && <div className="w-full"><SubmitError s={s} /></div>}<div className="min-w-0"><span className="text-muted">Total </span><b className="num text-lg font-bold text-brand">{pkr(linesTotal(lines))}</b>{missing && <div className="text-[13px] text-muted">Still needed: {missing}</div>}</div>
      <div className="flex gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={s.busy || !!missing}>{s.busy ? 'Saving…' : doctor ? 'Save order' : 'Create case'}</Button></div></div></form></Modal>;
}

const Box = ({ name, value, strong }: { name: string; value: string; strong?: boolean }) => <div className="min-w-0"><span className="mb-1 block text-[13px] font-medium">{name}</span><div className={`num flex min-h-[38px] items-center rounded-lg border border-line px-2.5 ${strong ? 'bg-brand-soft font-bold text-brand' : 'bg-canvas'}`}>{value}</div></div>;
interface Paid { received: string; payment_method: string }
/** The last columns of the paper sheet: units, price of the case, money received and the doctor's balance. */
function Account({ doctorId, lines, on, setOn, paid, setPaid }: { doctorId: string; lines: LineRow[]; on: boolean; setOn: (v: boolean) => void; paid: Paid; setPaid: (change: (now: Paid) => Paid) => void }) {
  const { can } = useMe(), { data } = useGet<Row>(doctorId && can('ledgers.view') ? `/doctors/${doctorId}/summary` : null);
  const price = linesTotal(lines), got = Number(paid.received) || 0, before = data ? Number(data.balance) : null, balance = sum([before ?? 0, price, -got]);
  return <section aria-label="Account" className="space-y-3 border-t border-line pt-4">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h3 className="font-semibold text-brand">Account</h3><label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand" checked={on} onChange={(e) => setOn(e.target.checked)} />Make the invoice now, for the monthly sheet</label></div>
    {on ? <><div className="grid grid-cols-2 items-start gap-x-4 gap-y-3 sm:grid-cols-4">
      <Box name="Units" value={String(sum(lines.map((l) => l.quantity)))} /><Box name="Case price" value={pkr(price)} />
      {can('payments.record') ? <Field label="Received">{(p) => <input {...p} type="number" inputMode="decimal" min="0" step="0.01" className="control num" placeholder="Rs." value={paid.received} onChange={(e) => { const received = e.target.value; setPaid((now) => ({ ...now, received })); }} />}</Field> : <Box name="Received" value={pkr(0)} />}
      <Box strong name={balance < 0 ? 'Held in advance' : before === null ? 'Balance of this order' : 'Total balance'} value={pkr(Math.abs(balance))} />
    </div>
      {got > 0 && <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-4"><Field label="Paid by">{(p) => <MethodSelect id={p.id} value={paid.payment_method} onChange={(payment_method) => setPaid((now) => ({ ...now, payment_method }))} />}</Field></div>}
      {before !== null && <p className="num text-[13px] text-muted">{before < 0 ? 'Held in advance before' : 'Previous balance'} {pkr(Math.abs(before))} + this order {pkr(price)} − received {pkr(got)}</p>}</>
      : <p className="text-muted">The order is saved without an invoice. You can make the invoice later.</p>}
  </section>;
}
