'use client';
import { plainText } from '@/components/teeth';
import { Check, FilePlus2, FlaskConical, Printer, Save, Stethoscope } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LineRow, Lines, linesTotal, newLine } from '@/components/billing';
import { Field, MethodSelect, Picker, SubmitError, useSubmit } from '@/components/form';
import { invoiceLines, useSaved } from '@/components/saved';
import { Button, Card, Loading, Note, PageHeader, useToast } from '@/components/ui';
import { api, Row, useGet } from '@/lib/api';
import { pkr, sum, today } from '@/lib/format';
import { useMe } from '@/lib/me';

/** New invoice, optionally from ?case= or ?treatment=, a copy of an invoice with ?copy=, or an existing draft with ?edit=. */
const Step = ({ n, children }: { n: number; children: string }) => <span className="flex items-center gap-2.5"><span className="num grid size-6 place-items-center rounded-full bg-brand text-xs font-bold text-white">{n}</span>{children}</span>;
export default function Pos() {
  const url = useSearchParams(), router = useRouter(), toast = useToast(), showSaved = useSaved(), { can } = useMe();
  const [caseId, treatmentId, editId, copyId] = [url.get('case'), url.get('treatment'), url.get('edit'), url.get('copy')];
  const src = useGet<Row>(editId || copyId ? `/invoices/${editId ?? copyId}` : caseId ? `/cases/${caseId}` : treatmentId ? `/treatments/${treatmentId}` : null);
  const [type, setType] = useState<'LAB' | 'CLINIC'>(caseId ? 'LAB' : 'CLINIC');
  const [who, setWho] = useState<Row>({ patient_id: '', doctor_id: '' }), [date, setDate] = useState(today()), [lines, setLines] = useState<LineRow[]>([newLine()]), [discount, setDiscount] = useState(''), [notes, setNotes] = useState('');
  const [take, setTake] = useState(false), [pay, setPay] = useState({ amount: '', payment_method: '', reference_number: '' });
  const loaded = useRef(false), mode = useRef<'draft' | 'issue'>('issue'), saved = useRef<string | null>(editId), issued = useRef(false);
  useEffect(() => {
    const d = src.data; if (!d || loaded.current) return; loaded.current = true;
    setWho({ patient_id: d.patient_id, patient: d.patient_name, doctor_id: d.doctor_id ?? '', doctor: d.doctor_name });
    if (editId || copyId) { setType(d.invoice_type); if (editId) setDate(d.invoice_date); setDiscount(Number(d.discount_amount) ? String(Number(d.discount_amount)) : ''); setNotes(d.notes ?? ''); }
    if (d.items?.length) setLines(d.items.map((i: Row) => newLine({ service_id: i.service_id, description: plainText(i.description ?? i.particulars ?? i.service_name ?? '', i.tooth_number), tooth: i.tooth_number ?? '', quantity: String(Number(i.quantity ?? i.units)), unit_price: String(Number(i.unit_price)), discount: Number(i.discount_amount ?? i.discount) ? String(Number(i.discount_amount ?? i.discount)) : '' })));
  }, [src.data, editId, copyId]);
  const linked = !!(caseId || treatmentId || (editId && (src.data?.case_id || src.data?.treatment_id)));
  const subtotal = linesTotal(lines), total = sum([subtotal, -Number(discount || 0)]);
  const s = useSubmit(async (extra, key) => {
    const body = { patient_id: who.patient_id, doctor_id: who.doctor_id, invoice_date: date, notes, discount_amount: discount || 0, items: lines.map(({ service_id, description, tooth, quantity, unit_price, discount }) => ({ service_id, description, tooth_number: type === 'LAB' ? tooth : null, quantity, unit_price, discount_amount: discount || 0 })) };
    // Each step is remembered, so trying again after a failure continues instead of creating a second invoice.
    if (!issued.current) {
      if (saved.current) await api.patch(`/invoices/${saved.current}`, body);
      else saved.current = (await api.post('/invoices', { ...body, invoice_type: type, case_id: caseId, treatment_id: treatmentId, ...extra })).id;
    }
    const id = saved.current!;
    if (mode.current === 'draft') return { id, msg: 'Draft saved' };
    if (!issued.current) { await api.post(`/invoices/${id}/issue`); issued.current = true; }
    if (take && Number(pay.amount) > 0) { await api.post('/payments', { ...pay, allocations: [{ invoice_id: id, amount: pay.amount }] }, key); return { id, msg: 'Invoice issued and payment received' }; }
    return { id, msg: 'Invoice issued' };
  }, async (r) => {
    router.push(`/invoices/${r.id}`);
    const i: Row | null = await api.get(`/invoices/${r.id}`).catch(() => null);
    if (!i) return toast(r.msg);
    const draft = i.status === 'DRAFT';
    showSaved({ title: r.msg, name: i.invoice_type === 'LAB' ? i.doctor_name : i.patient_name, amount: pkr(i.total_amount), lines: invoiceLines(i), total: draft ? undefined : ['Balance due', pkr(i.balance)], actions: [{ label: 'New invoice', icon: FilePlus2, href: '/pos' }, ...(draft ? [] : [{ label: 'Print invoice', icon: Printer, file: `/invoices/${r.id}/pdf` }])] });
  });
  if (src.error) return <Note>{src.error.message}</Note>;
  if ((editId || copyId || caseId || treatmentId) && !src.data) return <Loading />;
  if (editId && src.data!.status !== 'DRAFT') return <Note>This invoice has been issued and can no longer be edited.</Note>;
  const lock = issued.current;
  return (
    <form onSubmit={(e) => { e.preventDefault(); s.submit(); }}>
      <PageHeader title={editId ? 'Edit draft invoice' : 'New invoice'} sub={copyId ? `Copied from ${src.data!.invoice_number ?? 'a draft'}, with today’s date. Check it, then issue it as a new invoice.` : src.data?.case_number ? `For case ${src.data.case_number}` : treatmentId ? `For ${src.data?.treatment_name}` : 'Choose who pays, add the work, then issue the invoice.'} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <fieldset disabled={lock} className="min-w-0 space-y-4">
          <Card title={<Step n={1}>Who is the invoice for?</Step>}>
            {!linked && !editId && <div className="mb-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Department">{([['LAB', 'Laboratory work', 'The doctor pays', FlaskConical, 'hue-teal'], ['CLINIC', 'Clinic treatment', 'The patient pays', Stethoscope, 'hue-blue']] as const).map(([k, t, sub, Icon, hue]) => { const on = type === k; return <button key={k} type="button" role="radio" aria-checked={on} onClick={() => { if (on) return; setType(k); setLines([newLine()]); }} className={`flex items-center gap-3 rounded-xl border-2 p-3 text-left transition-colors ${on ? 'border-brand bg-brand-soft/60' : 'border-line hover:border-[#b9cbce]'}`}><span aria-hidden className={`tile size-10 rounded-lg ${hue}`}><Icon size={20} /></span><span className="min-w-0 flex-1"><span className="block font-semibold">{t}</span><span className="block text-[13px] text-muted">{sub}</span></span><span aria-hidden className={`grid size-5 place-items-center rounded-full border-2 ${on ? 'border-brand bg-brand text-white' : 'border-[#b9cbce]'}`}>{on && <Check size={12} strokeWidth={4} />}</span></button>; })}</div>}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Patient" required error={s.error?.field('patient_id')}>{(p) => <Picker {...p} kind="patient" disabled={linked} value={who.patient_id} text={who.patient} onPick={(r) => setWho({ ...who, patient_id: r?.id ?? '', patient: r?.full_name })} />}</Field>
              <Field label={type === 'LAB' ? 'Doctor (billed)' : 'Dentist'} required={type === 'LAB'}>{(p) => <Picker {...p} kind="doctor" disabled={linked} value={who.doctor_id} text={who.doctor} onPick={(r) => setWho({ ...who, doctor_id: r?.id ?? '', doctor: r?.full_name })} />}</Field>
              <Field label="Invoice date">{(p) => <input {...p} type="date" max={today()} required className="control" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
            </div>
            <p className="mt-3 text-[13px] text-muted">{type === 'LAB' ? 'Laboratory invoices are added to the doctor’s account.' : 'Clinic invoices are added to the patient’s account.'}</p>
          </Card>
          <Card title={<Step n={2}>Work done</Step>}><Lines kind={type === 'LAB' ? 'labService' : 'clinicService'} tooth={type === 'LAB'} value={lines} onChange={setLines} /></Card>
          <Card title={<Step n={3}>Notes</Step>}><textarea aria-label="Notes" rows={2} className="control" placeholder="Printed on the invoice" value={notes} onChange={(e) => setNotes(e.target.value)} /></Card>
        </fieldset>
        <div className="space-y-4 xl:sticky xl:top-20"><Card title={<Step n={4}>Total and save</Step>}>
          <div className="space-y-3">
            <div className="flex justify-between px-3"><span className="text-muted">Subtotal</span><span className="num font-medium">{pkr(subtotal)}</span></div>
            <label className="flex items-center justify-between gap-3 pl-3"><span className="text-muted">Discount</span><input type="number" min="0" step="0.01" disabled={lock} className="control num !w-32 !pr-3 text-right" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-brand px-3 py-3 font-bold text-white"><span>Total</span><span className="num text-xl">{pkr(total)}</span></div>
            {can('payments.record') && can('invoices.approve') && <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3 py-2.5 font-medium"><input type="checkbox" className="size-4 accent-brand" checked={take} onChange={(e) => { setTake(e.target.checked); if (e.target.checked) setPay({ ...pay, amount: String(total) }); }} />Receive payment now</label>}
            {take && <><Field label="Amount received" error={Number(pay.amount) > total ? 'More than the invoice total' : undefined}>{(p) => <input {...p} type="number" min="0.01" step="0.01" max={total} required className="control num" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />}</Field><Field label="Method">{(p) => <MethodSelect id={p.id} value={pay.payment_method} onChange={(v) => setPay((o) => ({ ...o, payment_method: v }))} />}</Field><Field label="Reference no.">{(p) => <input {...p} className="control" value={pay.reference_number} onChange={(e) => setPay({ ...pay, reference_number: e.target.value })} />}</Field></>}
            {lock && s.error && <Note tone="info">The invoice is issued. Only the payment still needs to go through.</Note>}
            <SubmitError s={s} />
            {can('invoices.approve') && <Button type="submit" className="w-full" disabled={s.busy || !who.patient_id || total < 0} onClick={() => { mode.current = 'issue'; }}>{s.busy ? 'Saving…' : <><Check size={17} />{take ? 'Issue and receive payment' : 'Issue invoice'}</>}</Button>}
            {!lock && <Button type="submit" variant="outline" className="w-full" disabled={s.busy || !who.patient_id || total < 0} onClick={() => { mode.current = 'draft'; }}><Save size={16} />Save as draft</Button>}
          </div>
        </Card></div>
      </div>
    </form>
  );
}
