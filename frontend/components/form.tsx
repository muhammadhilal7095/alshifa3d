'use client';
import { Plus } from 'lucide-react';
import { FormEvent, ReactNode, useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, qs, refresh, Row, useGet } from '@/lib/api';
import { label } from '@/lib/format';
import { TeethPicker } from './teeth';
import { Button, Modal, Note, useToast } from './ui';

export interface Option { value: string; label: string }
export interface FieldDef {
  name: string; label: string; type?: 'text' | 'textarea' | 'money' | 'number' | 'date' | 'time' | 'select' | 'password' | 'check' | 'pick' | 'method' | 'teeth'; pick?: PickKind;
  options?: (Option | string)[]; required?: boolean; half?: boolean; hint?: string; show?: (v: Row) => boolean;
}
export const opts = (xs: string[]): Option[] => xs.map((x) => ({ value: x, label: label(x) }));

export function Field({ label: text, error, hint, required, children }: { label: string; error?: string; hint?: string; required?: boolean; children: (p: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  return <div className="min-w-0"><label htmlFor={id} className="mb-1 block text-[13px] font-medium">{text}{required && <span className="text-bad"> *</span>}</label>{children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-n` : undefined })}{(error || hint) && <p id={`${id}-n`} className={`mt-1 text-xs ${error ? 'text-bad' : 'text-muted'}`}>{error ?? hint}</p>}</div>;
}

const PICKS = {
  patient: { path: '/patients', extra: { status: 'ACTIVE' }, text: (r: Row) => r.full_name, sub: (r: Row) => [r.patient_code, r.phone].filter(Boolean).join(' · ') },
  doctor: { path: '/doctors', extra: { status: 'ACTIVE' }, text: (r: Row) => r.full_name, sub: (r: Row) => [r.doctor_code, r.clinic_name].filter(Boolean).join(' · ') },
  employee: { path: '/employees', extra: { employment_status: 'ACTIVE,ON_LEAVE' }, text: (r: Row) => r.full_name, sub: (r: Row) => [r.employee_code, r.designation].filter(Boolean).join(' · ') },
  vendor: { path: '/vendors', extra: {}, text: (r: Row) => r.vendor_name, sub: (r: Row) => r.phone ?? '' },
  labService: { path: '/services', extra: { is_active: 'true', department: 'LAB,BOTH' }, text: (r: Row) => r.service_name, sub: (r: Row) => `Rs. ${Number(r.default_unit_price).toLocaleString()}` },
  clinicService: { path: '/services', extra: { is_active: 'true', department: 'CLINIC,BOTH' }, text: (r: Row) => r.service_name, sub: (r: Row) => `Rs. ${Number(r.default_unit_price).toLocaleString()}` },
};
export type PickKind = keyof typeof PICKS;

/** Type-to-search selector for records. With onAdd, a name that is not in the list can be added as a new one. */
/** onLeave gets what was typed when the person leaves without choosing. */
export function Picker({ kind, value, text, onPick, onAdd, onLeave, id, disabled, placeholder, ...aria }: { kind: PickKind; value?: string | null; text?: string | null; onPick: (r: Row | null) => void; onAdd?: (name: string) => void; onLeave?: (typed: string) => void; id?: string; disabled?: boolean; placeholder?: string; 'aria-invalid'?: boolean; 'aria-label'?: string }) {
  const p = PICKS[kind];
  const [open, setOpen] = useState(false), [term, setTerm] = useState(''), [debounced, setDebounced] = useState(''), [active, setActive] = useState(0), [chosen, setChosen] = useState<string | null>(null);
  const list = useId();
  useEffect(() => { const h = setTimeout(() => setDebounced(term), 200); return () => clearTimeout(h); }, [term]);
  const { data, loading } = useGet<Row[]>(open ? p.path + qs({ search: debounced, limit: 12, ...p.extra }) : null);
  const rows = open ? (data ?? []) : [];
  const pick = (r: Row) => { setChosen(p.text(r)); onPick(r); setOpen(false); setTerm(''); };
  const typed = term.trim(), settled = !loading && !!data && debounced === term, canAdd = open && !!onAdd && settled && typed.length > 1 && !(kind.endsWith('Service') && rows.some((r) => p.text(r).toLowerCase() === typed.toLowerCase()));
  const add = () => { setChosen(typed); onAdd!(typed); setOpen(false); setTerm(''); }, last = rows.length - (canAdd ? 0 : 1);
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { if (canAdd && !rows.length) add(); else { if (open && typed) onLeave?.(typed); setOpen(false); setTerm(''); } } }}>
      <input {...aria} id={id} role="combobox" aria-expanded={open} aria-controls={list} aria-activedescendant={open && rows[active] ? `${list}-${active}` : undefined} autoComplete="off" disabled={disabled} className="control" placeholder={placeholder ?? 'Search…'}
        value={open ? term : value ? (chosen ?? text ?? '') : ''} onFocus={() => { setOpen(true); setActive(0); }} onChange={(e) => { setTerm(e.target.value); setOpen(true); setActive(0); if (value && !e.target.value) onPick(null); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, last)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && open) { e.preventDefault(); if (rows[active]) pick(rows[active]); else if (canAdd) add(); }
          else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
        }} />
      {open && <ul id={list} role="listbox" className="drop absolute z-30 mt-1 max-h-60 w-full min-w-60 overflow-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
        {value && !term && <li><button type="button" className="w-full px-3 py-1.5 text-left text-muted hover:bg-canvas" onMouseDown={(e) => { e.preventDefault(); onPick(null); setChosen(null); setOpen(false); }}>Clear selection</button></li>}
        {rows.map((r, i) => <li key={r.id} id={`${list}-${i}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(r); }} className={`cursor-pointer px-3 py-1.5 ${i === active ? 'bg-brand-soft' : ''}`}><div>{p.text(r)}</div><div className="text-xs text-muted">{p.sub(r)}</div></li>)}
        {!rows.length && !canAdd && <li className="px-3 py-2 text-muted">{loading || !data ? 'Searching…' : onAdd ? (typed ? 'Keep typing the name' : 'Type a name to add it') : 'No match'}</li>}
        {canAdd && <li id={`${list}-${rows.length}`} role="option" aria-selected={active >= rows.length} onMouseEnter={() => setActive(rows.length)} onMouseDown={(e) => { e.preventDefault(); add(); }} className={`flex cursor-pointer items-center gap-2 px-3 py-2 font-medium text-brand ${rows.length ? 'border-t border-line' : ''} ${active >= rows.length ? 'bg-brand-soft' : ''}`}><Plus size={16} className="shrink-0" /><span className="min-w-0 break-words">Add “{typed}” as new</span></li>}
      </ul>}
    </div>
  );
}
export function MethodSelect({ value, onChange, ...p }: { value: string; onChange: (v: string) => void; id?: string; 'aria-label'?: string }) {
  const { data } = useGet<string[]>('/payments/methods');
  // After every change, so fast typing in another field cannot leave the first method shown but not chosen.
  useEffect(() => { if (!value && data?.length) onChange(data[0]); }); // eslint-disable-line
  return <select {...p} className="control" value={value} onChange={(e) => onChange(e.target.value)}>{(data ?? []).map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>;
}

export function Input({ f, value, onChange, error, text }: { f: FieldDef; value: any; onChange: (v: any, r?: Row | null) => void; error?: string; text?: string }) {
  if (f.type === 'check') return <label className="flex items-center gap-2 py-1.5"><input type="checkbox" className="size-4 accent-brand" checked={!!value} onChange={(e) => onChange(e.target.checked)} />{f.label}</label>;
  return (
    <Field label={f.label} error={error} hint={f.hint} required={f.required}>
      {(p) => {
        const common = { ...p, required: f.required, className: 'control', value: value ?? '', onChange: (e: any) => onChange(e.target.value) };
        if (f.type === 'textarea') return <textarea {...common} rows={3} />;
        if (f.type === 'pick') return <Picker {...p} kind={f.pick!} value={value} text={text} onPick={(r) => onChange(r?.id ?? null, r)} />;
        if (f.type === 'teeth') return <TeethPicker value={value} onChange={onChange} />;
        if (f.type === 'method') return <MethodSelect id={p.id} value={value ?? ''} onChange={onChange} />;
        if (f.type === 'select') return <select {...common}>{!f.required && <option value="">-</option>}{f.required && !value && <option value="" disabled>Choose…</option>}{f.options!.map((o) => { const x = typeof o === 'string' ? { value: o, label: label(o) } : o; return <option key={x.value} value={x.value}>{x.label}</option>; })}</select>;
        if (f.type === 'money' || f.type === 'number') return <input {...common} type="number" inputMode="decimal" min="0" step={f.type === 'money' ? '0.01' : '1'} />;
        return <input {...common} type={f.type ?? 'text'} autoComplete={f.type === 'password' ? 'new-password' : 'off'} />;
      }}
    </Field>
  );
}

/** The API answers 409 naming one of these fields when the person may choose to go ahead. */
const CONFIRMABLE: Record<string, string> = { allow_duplicate: 'Register anyway', override_conflict: 'Double-book anyway', allow_additional: 'Bill it again' };
const newKey = () => crypto.randomUUID();

/** Submits once per attempt: a retry of the same form reuses its key, so nothing is recorded twice. */
export function useSubmit(send: (extra: Row, key: string) => Promise<any>, onDone: (r: any) => void) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<ApiError | null>(null), key = useRef('');
  const submit = async (extra: Row = {}) => {
    if (busy) return;
    key.current ||= newKey();
    setBusy(true); setError(null);
    try { const r = await send(extra, key.current); key.current = ''; await refresh(); onDone(r); }
    catch (e) { setError(e instanceof ApiError ? e : new ApiError((e as Error).message, 0)); } finally { setBusy(false); }
  };
  const confirm = error?.status === 409 ? error.errors.find((e) => CONFIRMABLE[e.field])?.field : undefined;
  return { busy, error, submit, confirm };
}
export function SubmitError({ s }: { s: ReturnType<typeof useSubmit> }) {
  if (!s.error) return null;
  return <Note tone={s.confirm ? 'warn' : 'bad'}><div>{s.error.message}</div>{s.confirm && <Button small variant="outline" className="mt-2" onClick={() => s.submit({ [s.confirm!]: true })}>{CONFIRMABLE[s.confirm]}</Button>}</Note>;
}

export function FormModal({ title, fields, initial = {}, texts = {}, path, method = 'post', submitLabel = 'Save', done = 'Saved', wide, transform, onClose, onCancel = onClose, onDone, children, danger }: {
  title: string; fields: FieldDef[]; initial?: Row; texts?: Record<string, string | undefined>; path: string; method?: 'post' | 'patch'; submitLabel?: string; done?: string; wide?: boolean; danger?: boolean;
  transform?: (v: Row) => Row; onClose: () => void; onCancel?: () => void; onDone?: (r: any) => void; children?: ReactNode;
}) {
  const toast = useToast();
  const [v, setV] = useState<Row>(() => Object.fromEntries(fields.map((f) => [f.name, initial[f.name] ?? (f.type === 'check' ? false : '')])));
  const s = useSubmit((extra, key) => { const b = { ...(transform ? transform(v) : v), ...extra }; return method === 'patch' ? api.patch(path, b) : api.post(path, b, key); }, (r) => { if (done) toast(done); onDone?.(r); onClose(); });
  return (
    <Modal title={title} onClose={onCancel} wide={wide}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); s.submit(); }} className="space-y-4">
        {children}
        <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">{fields.filter((f) => !f.show || f.show(v)).map((f) => <div key={f.name} className={f.half ? '' : 'sm:col-span-2'}><Input f={f} value={v[f.name]} text={texts[f.name]} error={s.error?.field(f.name)} onChange={(x) => setV((o) => ({ ...o, [f.name]: x }))} /></div>)}</div>
        <SubmitError s={s} />
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onCancel}>Cancel</Button><Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={s.busy}>{s.busy ? 'Saving…' : submitLabel}</Button></div>
      </form>
    </Modal>
  );
}
