'use client';
import { Plus, Printer, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, qs, Row, useGet } from '@/lib/api';
import { fdate, label, lineAmount, pkr, sum, today } from '@/lib/format';
import { Field, MethodSelect, Picker, SubmitError, useSubmit } from './form';
import { useSaved } from './saved';
import { countTeeth, FULL, TeethPicker } from './teeth';
import { Button, Modal, Table } from './ui';

export interface LineRow { key: number; /** work not in the price list yet */ added?: boolean; /** typed as work, but not chosen from the list */ typed?: string; /** one price for all the teeth together */ whole?: boolean; service_id: string | null; description: string; tooth?: string; quantity: string; unit_price: string; discount: string }
let n = 0;
export const newLine = (x: Partial<LineRow> = {}): LineRow => ({ key: ++n, service_id: null, description: '', quantity: '1', unit_price: '', discount: '', ...x });
export const linesTotal = (ls: LineRow[]) => sum(ls.map((l) => lineAmount(l.quantity, l.unit_price, l.discount)));

/** Units follow the teeth chosen, until someone sets a different number. */
function withTeeth(l: LineRow, t: string): Partial<LineRow> {
  const was = countTeeth(l.tooth) || 1, now = countTeeth(t), whole = FULL.includes(t);
  return { tooth: t, ...(whole || l.whole ? { quantity: '1' } : now && Number(l.quantity) === was ? { quantity: String(now) } : {}) };
}
/** The work of a laboratory order: the work and its price, then the teeth. The amount works itself out. canAdd: new work can be typed in. */
export function OrderWork({ value, onChange, canAdd }: { value: LineRow[]; onChange: (v: LineRow[]) => void; canAdd?: boolean }) {
  const [cut, setCut] = useState<number[]>([]);
  const set = (k: number, x: Partial<LineRow>) => onChange(value.map((l) => (l.key === k ? { ...l, ...x } : l)));
  const number = (l: LineRow, i: number, k: 'quantity' | 'unit_price', text: string, name: string) => <Field label={text} required={k === 'unit_price'}>{(p) => <input {...p} aria-label={`${name}, line ${i + 1}`} type="number" inputMode="decimal" min="0" step="0.01" className="control num" placeholder={k === 'quantity' ? undefined : 'Rs.'} value={l[k]} onChange={(e) => set(l.key, { [k]: e.target.value })} />}</Field>;
  return <div className="space-y-3">{value.map((l, i) => {
    const teeth = countTeeth(l.tooth), n = Number(l.quantity) || 0, off = cut.includes(l.key) || !!l.discount, byTooth = teeth > 0 && (l.whole ? n === 1 : n === teeth), unit = teeth && teeth === n ? (n === 1 ? 'tooth' : 'teeth') : n === 1 ? 'piece' : 'pieces';
    return <section key={l.key} aria-label={`Work ${i + 1}`} className="space-y-3 border-t border-line pt-4">
      {value.length > 1 && <div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-brand">Work {i + 1}</h3><Button small variant="ghost" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(value.filter((x) => x.key !== l.key))}><Trash2 size={15} />Remove</Button></div>}
      <div className="grid grid-cols-2 items-start gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1fr)_130px_150px]">
        <div className="col-span-2 sm:col-span-1"><Field label="Work (optional)" hint={l.added ? 'New work. Its price is saved for next time.' : undefined}>{(p) => <Picker {...p} key={l.service_id ?? 'none'} kind="labService" placeholder={canAdd ? 'Choose, or type a new one' : 'Choose the work'} aria-label={`Service, line ${i + 1}`} value={l.service_id ?? (l.added ? 'new' : null)} text={l.description} onAdd={canAdd ? (name) => set(l.key, { service_id: null, added: true, typed: undefined, description: name }) : undefined}
          onLeave={(typed) => set(l.key, { typed })} onPick={(r) => set(l.key, r ? { added: false, typed: undefined, service_id: r.id, description: r.service_name, unit_price: String(Number(r.default_unit_price)) } : { service_id: null, added: false, typed: undefined, description: '' })} />}</Field>
          {l.typed && <p className="mt-1 text-[13px] text-warn">“{l.typed}” was not chosen from the list. Choose it, or <button type="button" className="font-semibold underline" onClick={() => set(l.key, { typed: undefined })}>save without a work name</button>.</p>}</div>
        {number(l, i, 'unit_price', 'Price', 'Price')}
        {byTooth ? <Field label="Price is for">{(p) => <select {...p} aria-label={`Price is for, line ${i + 1}`} className="control" value={l.whole ? 'whole' : 'each'} onChange={(e) => set(l.key, e.target.value === 'whole' ? { whole: true, quantity: '1' } : { whole: false, quantity: String(teeth) })}><option value="each">Each tooth</option><option value="whole">Whole work</option></select>}</Field> : number(l, i, 'quantity', 'How many', 'Qty')}
      </div>
      <TeethPicker value={l.tooth} onChange={(t) => set(l.key, withTeeth(l, t))} name={`, line ${i + 1}`} />
      {(off || Number(l.unit_price) > 0) && <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-x-4 gap-y-2"><p className="num text-muted">{l.whole && teeth > 1 ? `Whole work, ${teeth} teeth` : `${n} ${unit} × ${pkr(l.unit_price)}`}{Number(l.discount) > 0 && `, less ${pkr(l.discount)}`}</p><div className="flex items-center gap-3">{off ? <label className="flex items-center gap-2"><span className="text-[13px] text-muted">Discount</span><input aria-label={`Discount, line ${i + 1}`} type="number" inputMode="decimal" min="0" step="0.01" placeholder="Rs." className="control num !w-28" value={l.discount} onChange={(e) => set(l.key, { discount: e.target.value })} /></label> : <Button small variant="ghost" onClick={() => setCut([...cut, l.key])}>Add discount</Button>}<b className="num text-base font-bold text-brand">{pkr(lineAmount(l.quantity, l.unit_price, l.discount))}</b></div></div>}
    </section>; })}
    <Button small variant="ghost" onClick={() => onChange([...value, newLine()])}><Plus size={15} />Add another work</Button>
  </div>;
}

/** Item editor for treatments and invoices, as a table. With tooth, each line also has the teeth to click. */
export function Lines({ kind, value, onChange, tooth, serviceOnly }: { kind: 'labService' | 'clinicService'; value: LineRow[]; onChange: (v: LineRow[]) => void; tooth?: boolean; serviceOnly?: boolean }) {
  const set = (k: number, x: Partial<LineRow>) => onChange(value.map((l) => (l.key === k ? { ...l, ...x } : l)));
  const setTeeth = (l: LineRow, t: string) => set(l.key, withTeeth(l, t));
  const COLS = 'md:grid-cols-[34px_minmax(110px,1.6fr)_minmax(100px,1.4fr)_64px_92px_80px_100px_36px]', cell = 'min-w-0 md:border-r md:border-line md:p-1.5';
  return (
    <div className="rounded-xl border border-line">
      <div aria-hidden className={`hidden rounded-t-[11px] bg-brand text-[13px] font-semibold text-white md:grid ${COLS} [&>*]:border-r [&>*]:border-white/20 [&>*]:px-2 [&>*]:py-2 [&>*:last-child]:border-0`}><span className="text-center">No.</span><span>Service</span><span>Description</span><span className="text-right">Qty</span><span className="text-right">Price</span><span className="text-right">Discount</span><span className="text-right">Amount</span><span /></div>
      {value.map((l, i) => (
        <div key={l.key} className="border-b border-line">
          <div className={`grid grid-cols-6 items-end gap-2 p-3 md:items-stretch md:gap-0 md:p-0 ${COLS}`}>
            <span className="num col-span-6 text-[13px] font-semibold text-brand md:col-span-1 md:grid md:place-items-center md:border-r md:border-line"><span className="md:hidden">Item </span>{i + 1}</span>
            <div className={`col-span-6 md:col-span-1 ${cell}`}><Small>Service</Small><Picker kind={kind} aria-label={`Service, line ${i + 1}`} value={l.service_id} text={l.description} onPick={(r) => set(l.key, r ? { service_id: r.id, description: r.service_name, unit_price: String(Number(r.default_unit_price)) } : { service_id: null })} /></div>
            <div className={`col-span-6 md:col-span-1 ${cell}`}><Small>Description</Small><input aria-label={`Description, line ${i + 1}`} className="control" disabled={serviceOnly} value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} /></div>
            {([['quantity', 'Qty'], ['unit_price', 'Price'], ['discount', 'Discount']] as const).map(([k, t]) => <div key={k} className={`col-span-2 md:col-span-1 ${cell}`}><Small>{t}</Small><input aria-label={`${t}, line ${i + 1}`} type="number" inputMode="decimal" min="0" step="0.01" className="control num !px-2 text-right" placeholder={k === 'discount' ? '0' : undefined} value={l[k]} onChange={(e) => set(l.key, { [k]: e.target.value })} /></div>)}
            <div className="num col-span-5 self-center font-semibold md:col-span-1 md:flex md:h-full md:items-center md:justify-end md:border-r md:border-line md:px-2 md:text-right"><span className="font-normal text-muted md:hidden">Amount </span>{pkr(lineAmount(l.quantity, l.unit_price, l.discount))}</div>
            <button type="button" aria-label={`Remove line ${i + 1}`} title="Remove" disabled={value.length === 1} onClick={() => onChange(value.filter((x) => x.key !== l.key))} className="col-span-1 grid place-items-center justify-self-end rounded-lg p-2 text-muted hover:bg-bad-soft hover:text-bad disabled:opacity-30 md:m-0.5 md:justify-self-stretch md:p-0"><Trash2 size={16} /></button>
          </div>
          {tooth && <div className="border-t border-dashed border-line bg-canvas/60 p-3"><TeethPicker value={l.tooth} onChange={(t) => setTeeth(l, t)} name={`, line ${i + 1}`} /></div>}
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 rounded-b-[11px] bg-brand-soft px-3 py-2"><Button small variant="ghost" className="hover:!bg-surface" onClick={() => onChange([...value, newLine()])}><Plus size={15} />Add line</Button><span className="num font-semibold md:pr-[37px]"><span className="mr-3 font-normal text-muted">{value.length === 1 ? '1 item' : `${value.length} items`}</span>{pkr(linesTotal(value))}</span></div>
    </div>
  );
}
const Small = ({ children }: { children: string }) => <span className="mb-1 block text-xs text-muted md:hidden">{children}</span>;

/** Receives money: against one invoice, or from a payer across several invoices, with any excess held as an advance. */
export function ReceivePayment({ invoice, payer, onClose }: { invoice?: Row; payer?: { type: 'DOCTOR' | 'PATIENT'; id: string; name: string }; onClose: () => void }) {
  const saved = useSaved();
  const [who, setWho] = useState(payer ?? (invoice ? { type: invoice.invoice_type === 'LAB' ? 'DOCTOR' as const : 'PATIENT' as const, id: invoice.invoice_type === 'LAB' ? invoice.doctor_id : invoice.patient_id, name: invoice.invoice_type === 'LAB' ? invoice.doctor_name : invoice.patient_name } : { type: 'DOCTOR' as const, id: '', name: '' }));
  const [f, setF] = useState({ amount: invoice ? String(Number(invoice.balance)) : '', payment_method: '', payment_date: today(), reference_number: '', received_from: '', notes: '' });
  const [alloc, setAlloc] = useState<Record<string, string>>({}), [manual, setManual] = useState(false);
  const { data: open } = useGet<Row[]>(!invoice && who.id ? `/invoices/outstanding${qs({ payer_type: who.type, payer_id: who.id, limit: 100 })}` : null);
  useEffect(() => { // oldest first, until the person edits a figure
    if (manual || !open) return;
    let left = Math.round(Number(f.amount || 0) * 100); const a: Record<string, string> = {};
    for (const i of open) { const t = Math.min(left, Math.round(Number(i.balance) * 100)); if (t > 0) a[i.id] = String(t / 100); left -= t; }
    setAlloc(a);
  }, [open, f.amount, manual]);
  const used = invoice ? Math.min(Number(f.amount || 0), Number(invoice.balance)) : sum(Object.values(alloc)), rest = sum([f.amount]) - used;
  const s = useSubmit((_, key) => api.post('/payments', {
    ...f, [who.type === 'DOCTOR' ? 'doctor_id' : 'patient_id']: who.id,
    allocations: invoice ? [{ invoice_id: invoice.id, amount: used }] : Object.entries(alloc).filter(([, a]) => Number(a) > 0).map(([invoice_id, amount]) => ({ invoice_id, amount })),
  }, key), (r) => { onClose(); saved({ title: 'Payment received', name: r.payer_name, amount: pkr(r.amount), lines: [['Receipt no.', r.payment_number], ['Date', fdate(r.payment_date)], ['Method', label(r.payment_method)], ['Reference', r.reference_number], ['Used for invoices', pkr(r.allocated_amount)], ['Held as advance', Number(r.unallocated_amount) ? pkr(r.unallocated_amount) : null]], actions: [{ label: 'Print receipt', icon: Printer, file: `/payments/${r.id}/receipt` }] }); });
  const inp = (k: keyof typeof f, t: string, p: object = {}) => <Field label={t} error={s.error?.field(k)}>{(a) => <input {...a} className="control" value={f[k]} onChange={(e) => { const v = e.target.value; setF((o) => ({ ...o, [k]: v })); }} {...p} />}</Field>;
  return (
    <Modal title="Receive payment" onClose={onClose} wide={!invoice}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.submit(); }}>
        {invoice || payer ? <p>From <b className="font-semibold">{who.name}</b>{invoice && <> for invoice {invoice.invoice_number}. Balance {pkr(invoice.balance)}.</>}</p> : (
          <div className="grid gap-4 sm:grid-cols-[150px_1fr]"><Field label="Paid by">{(p) => <select {...p} className="control" value={who.type} onChange={(e) => { setWho({ type: e.target.value as 'DOCTOR', id: '', name: '' }); setAlloc({}); }}><option value="DOCTOR">Doctor (lab)</option><option value="PATIENT">Patient (clinic)</option></select>}</Field>
            <Field label={who.type === 'DOCTOR' ? 'Doctor' : 'Patient'} required>{(p) => <Picker {...p} key={who.type} kind={who.type === 'DOCTOR' ? 'doctor' : 'patient'} value={who.id} text={who.name} onPick={(r) => { setWho({ ...who, id: r?.id ?? '', name: r?.full_name ?? '' }); setAlloc({}); setManual(false); }} />}</Field></div>)}
        <div className="grid gap-4 sm:grid-cols-2">{inp('amount', 'Amount (Rs.)', { type: 'number', min: '0.01', step: '0.01', required: true, inputMode: 'decimal' })}<Field label="Method">{(p) => <MethodSelect id={p.id} value={f.payment_method} onChange={(v) => setF((o) => ({ ...o, payment_method: v }))} />}</Field>{inp('payment_date', 'Date', { type: 'date', max: today(), required: true })}{inp('reference_number', 'Reference no.')}</div>
        {!invoice && who.id && (open?.length ? <div className="rounded-lg border border-line"><Table head={['Invoice', 'Date', ['Balance', 'right'], ['Apply', 'right']]}>{open.map((i) => <tr key={i.id}><td>{i.invoice_number}<div className="text-xs text-muted">{i.patient_name}</div></td><td>{fdate(i.invoice_date)}</td><td className="num text-right">{pkr(i.balance)}</td><td className="text-right"><input aria-label={`Amount for ${i.invoice_number}`} type="number" min="0" step="0.01" max={i.balance} className="control num !w-28 text-right" value={alloc[i.id] ?? ''} onChange={(e) => { setManual(true); setAlloc({ ...alloc, [i.id]: e.target.value }); }} /></td></tr>)}</Table></div> : open && <p className="text-muted">No unpaid invoices. The payment will be held as an advance.</p>)}
        {rest > 0 && <p className="text-muted">{pkr(rest)} will be held as an advance.</p>}{rest < 0 && <p className="text-bad">The invoices add up to {pkr(-rest)} more than the payment.</p>}
        <SubmitError s={s} />
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={s.busy || !who.id || rest < 0}>{s.busy ? 'Saving…' : 'Receive payment'}</Button></div>
      </form>
    </Modal>
  );
}
