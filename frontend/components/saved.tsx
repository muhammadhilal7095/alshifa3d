'use client';
import { Check, LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { fileUrl, Row } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { Button } from './ui';

export interface SavedAction { label: string; icon?: LucideIcon; /** a page of the app */ href?: string; /** a PDF, opened in a new tab */ file?: string; onClick?: () => void }
export interface Saved { title: string; name?: ReactNode; amount?: string; lines: [string, ReactNode][]; total?: [string, string]; actions?: SavedAction[] }

/** Shown after something is saved, so the person can check what was recorded. The last action is the main one. */
export function SavedPopup({ saved: s, onClose }: { saved: Saved; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), router = useRouter(), actions = s.actions ?? [];
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLButtonElement>('[data-main]')?.focus(); return () => d.close(); }, []);
  const run = (a: SavedAction) => { if (a.file) { window.open(fileUrl(a.file), '_blank', 'noreferrer'); return; } onClose(); a.onClick?.(); if (a.href) router.push(a.href); };
  return (
    <dialog ref={ref} aria-labelledby="saved-title" onCancel={(e) => { e.preventDefault(); onClose(); }} className="popup m-auto max-h-[92dvh] w-[calc(100%-24px)] max-w-md rounded-2xl bg-surface p-0 text-ink shadow-2xl">
      <div className="px-6 pb-5 pt-7 text-center">
        <span aria-hidden className="mx-auto grid size-16 place-items-center rounded-full bg-good text-white ring-8 ring-good-soft"><Check size={34} strokeWidth={3} /></span>
        <h2 id="saved-title" className="mt-5 text-xl font-bold tracking-tight">{s.title}</h2>
        {s.name && <p className={`mt-1 line-clamp-2 break-words ${s.amount ? 'text-muted' : 'text-lg font-semibold text-brand'}`}>{s.name}</p>}
        {s.amount && <p className="num mt-2 text-[32px] font-bold leading-tight text-brand">{s.amount}</p>}
      </div>
      <dl className="mx-6 overflow-hidden rounded-xl border border-line">{s.lines.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => <div key={k} className="flex min-h-10 items-center justify-between gap-4 border-b border-line px-4 py-1.5 last:border-0"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 break-words text-right font-medium">{v}</dd></div>)}
        {s.total && <div className="flex items-center justify-between gap-4 bg-brand-soft px-4 py-2.5 font-bold"><dt>{s.total[0]}</dt><dd className="num">{s.total[1]}</dd></div>}</dl>
      <div className="flex flex-wrap gap-3 p-6"><Button data-main={actions.length ? undefined : ''} variant={actions.length ? 'outline' : 'primary'} className="flex-1" onClick={onClose}>Done</Button>{actions.map((a, i) => { const main = i === actions.length - 1; return <Button key={a.label} data-main={main ? '' : undefined} variant={main ? 'primary' : 'outline'} className="flex-1" onClick={() => run(a)}>{a.icon && <a.icon size={17} />}{a.label}</Button>; })}</div>
    </dialog>
  );
}
const Context = createContext<(s: Saved) => void>(() => {});
/** Shows the popup over whatever page is open, also when saving moves on to another page. */
export const useSaved = () => useContext(Context);
export function SavedProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<{ s: Saved; id: number } | null>(null), show = useCallback((x: Saved) => setS({ s: x, id: Date.now() }), []);
  return <Context.Provider value={show}>{children}{s && <SavedPopup key={s.id} saved={s.s} onClose={() => setS(null)} />}</Context.Provider>;
}
export const invoiceLines = (i: Row): Saved['lines'] => [['Invoice no.', i.invoice_number ?? 'Not issued yet'], ['Date', fdate(i.invoice_date)], ['Department', label(i.invoice_type)], ['Patient', i.invoice_type === 'LAB' ? i.patient_name : null], ['Paid', i.status === 'DRAFT' ? null : pkr(i.paid_amount)]];
