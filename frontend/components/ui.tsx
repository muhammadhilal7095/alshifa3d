'use client';
import { ArrowLeft, Check, CircleAlert, Ellipsis, Inbox, LucideIcon, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ButtonHTMLAttributes, createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { label } from '@/lib/format';
import { placeOf } from './nav';

const VARIANT = { primary: 'bg-brand text-white shadow-sm hover:bg-brand-dark', outline: 'border border-[#b9cbce] bg-surface text-brand hover:border-brand hover:bg-brand-soft', danger: 'bg-bad text-white hover:brightness-90', ghost: 'text-brand hover:bg-brand-soft' };
const btn = (v: keyof typeof VARIANT, sm?: boolean) => `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition duration-200 active:scale-[0.98] disabled:opacity-50 ${sm ? 'min-h-8 px-2.5 text-[13px]' : 'min-h-[38px] px-4'} ${VARIANT[v]}`;
export function Button({ variant = 'primary', small, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT; small?: boolean }) {
  return <button type="button" {...p} className={`${btn(variant, small)} ${className}`} />;
}
export function LinkButton({ href, variant = 'outline', small, external, children }: { href: string; variant?: keyof typeof VARIANT; small?: boolean; external?: boolean; children: ReactNode }) {
  return external ? <a href={href} target="_blank" rel="noreferrer" className={btn(variant, small)}>{children}</a> : <Link href={href} className={btn(variant, small)}>{children}</Link>;
}

const TONE: Record<string, string> = {
  good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', info: 'bg-info-soft text-info', none: 'bg-canvas text-muted',
};
const STATUS: Record<string, string> = {
  PAID: 'good', APPROVED: 'good', ACTIVE: 'good', COMPLETED: 'good', DELIVERED: 'good', POSTED: 'good', SETTLED: 'good', PARTIAL: 'warn', PENDING: 'warn', ON_HOLD: 'warn', PARTIALLY_REFUNDED: 'warn', HIGH: 'warn', ON_LEAVE: 'warn', OPEN: 'warn',
  ISSUED: 'bad', UNPAID: 'bad', URGENT: 'bad', NO_SHOW: 'bad', REFUNDED: 'bad', READY: 'info', IN_PROGRESS: 'info', TRIAL: 'info', CONFIRMED: 'info', CHECKED_IN: 'info',
};
export function Badge({ value, tone, children }: { value?: string | null; tone?: string; children?: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[tone ?? STATUS[value ?? ''] ?? 'none']}`}>{children ?? (value === 'VOID' ? 'Deleted' : label(value))}</span>;
}
export function Card({ title, sub, icon: Icon, action, children, flush, className = '' }: { title?: ReactNode; sub?: ReactNode; icon?: LucideIcon; action?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`raised min-w-0 rounded-xl border border-line bg-surface ${className}`}>
      {title && <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-1.5"><div className="flex min-w-0 items-center gap-3">{Icon && <span aria-hidden className="tile hue-teal my-1 size-9 rounded-lg"><Icon size={18} strokeWidth={1.9} /></span>}<div className="min-w-0"><h2 className="text-[15px] font-semibold leading-snug">{title}</h2>{sub && <p className="text-xs text-muted">{sub}</p>}</div></div>{action}</header>}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}
export function PageHeader({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  const path = usePathname(), place = placeOf(path), Icon = place?.icon, inside = place?.listed && path !== place.href;
  return <>{inside && <Link href={place.href} className="-ml-1 mb-3 inline-flex items-center gap-1.5 rounded-lg px-1 text-[13px] font-semibold text-muted hover:text-brand"><ArrowLeft size={15} />Back to {place.text.toLowerCase()}</Link>}<div className="band raised mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5"><div className="flex min-w-0 items-center gap-3.5">{Icon && <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-xl bg-[linear-gradient(145deg,#12868d,#07505a)] text-white shadow-md max-sm:hidden"><Icon size={24} strokeWidth={1.8} /></span>}<div className="min-w-0"><h1 className="text-2xl font-bold leading-tight tracking-tight">{title}</h1>{sub && <div className="mt-0.5 text-muted">{sub}</div>}</div></div><div className="flex flex-wrap items-center gap-2">{children}</div></div></>;
}
export interface MenuItem { text: string; icon: LucideIcon; onClick?: () => void; href?: string; file?: string; danger?: boolean }
/** The less common actions of a page, so that the common ones stand out. */
export function More({ items }: { items: (MenuItem | false | null | undefined)[] }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), shown = items.filter((x): x is MenuItem => !!x);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', out); document.addEventListener('focusin', out); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('focusin', out); document.removeEventListener('keydown', key); };
  }, [open]);
  if (!shown.length) return null;
  const line = (x: MenuItem) => `flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left font-medium hover:bg-brand-soft/70 ${x.danger ? 'text-bad' : ''}`;
  return <div ref={box} className="relative"><Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}><Ellipsis size={17} />More</Button>
    {open && <div className="drop absolute left-0 z-30 mt-1.5 w-max min-w-48 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-xl sm:left-auto sm:right-0">{shown.map((x) => { const body = <><x.icon size={17} className={x.danger ? '' : 'text-brand'} />{x.text}</>; return x.file ? <a key={x.text} href={x.file} target="_blank" rel="noreferrer" className={line(x)} onClick={() => setOpen(false)}>{body}</a> : x.href ? <Link key={x.text} href={x.href} className={line(x)}>{body}</Link> : <button key={x.text} type="button" className={line(x)} onClick={() => { setOpen(false); x.onClick?.(); }}>{body}</button>; })}</div>}</div>;
}
/** Figures in a row of cards. Each card takes the next picture colour. */
export const Stats = ({ className = 'grid-cols-2 lg:grid-cols-4', children }: { className?: string; children: ReactNode }) => <div className={`hues grid gap-3 ${className}`}>{children}</div>;
export function Stat({ name, value, sub, tone, icon: Icon }: { name: string; value: ReactNode; sub?: ReactNode; tone?: 'bad' | 'good'; icon?: LucideIcon }) {
  return <div className={`figure raised min-w-0 rounded-xl border border-line p-4 ${tone === 'bad' ? 'hue-alert' : ''}`}><div className="flex min-h-10 items-start justify-between gap-2 font-medium text-muted">{name}{Icon && <span aria-hidden className="tile size-10 rounded-lg"><Icon size={20} /></span>}</div><div className={`num mt-1 truncate font-bold leading-tight sm:text-2xl ${typeof value === 'string' && value.length > 11 ? (value.length > 14 ? 'text-base' : 'text-lg') : 'text-[22px]'} ${tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : ''}`}>{value}</div>{sub && <div className="mt-1 text-xs text-muted">{sub}</div>}</div>;
}
export const Note = ({ tone = 'bad', children }: { tone?: 'bad' | 'warn' | 'info' | 'good'; children: ReactNode }) => <div role={tone === 'bad' ? 'alert' : undefined} className={`rounded-lg px-3.5 py-2.5 ${TONE[tone]}`}>{children}</div>;
export const Loading = () => <div className="soon space-y-3 p-5" aria-live="polite"><span className="sr-only">Loading…</span>{['w-1/3', 'w-full', 'w-11/12', 'w-2/3'].map((w) => <div key={w} aria-hidden className={`wait h-4 ${w}`} />)}</div>;
export const Empty = ({ icon: Icon = Inbox, small, children }: { icon?: LucideIcon; small?: boolean; children: ReactNode }) => <div className={`flex flex-col items-center gap-3 px-4 text-center text-muted ${small ? 'py-8' : 'py-14'}`}><span aria-hidden className="tile hue-teal size-14 rounded-full ring-8 ring-brand-soft/50"><Icon size={26} strokeWidth={1.7} /></span><div className="max-w-md">{children}</div></div>;
/** Facts about a record, one per line. Empty ones are only named at the end, so what is known stands out. */
export function Details({ items }: { items: [string, ReactNode][] }) {
  const blank = (v: ReactNode) => v === null || v === undefined || v === '' || v === '-', known = items.filter(([, v]) => !blank(v)), empty = items.filter(([, v]) => blank(v)).map(([k]) => k);
  return <><dl className="-my-2 divide-y divide-line">{known.map(([k, v]) => <div key={k} className="grid grid-cols-[minmax(96px,34%)_1fr] gap-x-4 py-2"><dt className="text-muted">{k}</dt><dd className="min-w-0 whitespace-pre-line break-words font-medium">{v}</dd></div>)}</dl>
    {empty.length > 0 && <p className={`text-[13px] text-muted ${known.length ? 'mt-3.5 border-t border-line pt-3' : ''}`}>Not filled in: {empty.map((k, i) => (i ? k.charAt(0).toLowerCase() + k.slice(1) : k)).join(', ')}.</p>}</>;
}
export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line" role="tablist">{tabs.map(([k, t]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={`-mb-px whitespace-nowrap border-b-2 px-3.5 py-2 font-semibold ${value === k ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'}`}>{t}</button>)}</div>;
}
/** Draws a long list in parts, so the page stays quick. `newest` keeps the end of the list in view instead of its start. */
export function useParts<T>(rows: T[] | undefined, newest = false, first = 200) {
  const [shown, setShown] = useState(first), all = rows ?? [], left = Math.max(0, all.length - shown);
  useEffect(() => setShown(first), [rows, first]);
  const more = left > 0 ? <div className="flex flex-wrap items-center justify-center gap-3 p-3 text-[13px] text-muted">{left.toLocaleString('en')} more. The print has all of them.<Button small variant="outline" onClick={() => setShown(shown + 500)}>{newest ? 'Show earlier' : 'Show more'}</Button></div> : null;
  return { part: left ? (newest ? all.slice(-shown) : all.slice(0, shown)) : all, more };
}
export function Table({ head, children }: { head: (string | [string, 'right'])[]; children: ReactNode }) {
  return <div className="overflow-x-auto rounded-b-[11px]"><table className="book w-full text-left"><thead><tr className="border-b border-line text-[13px]">{head.map((h, i) => <th key={i} scope="col" className={`whitespace-nowrap px-4 py-2 font-semibold ${Array.isArray(h) ? 'text-right' : ''}`}>{Array.isArray(h) ? h[0] : h}</th>)}</tr></thead><tbody className="[&>tr:last-child]:border-0 [&>tr]:border-b [&>tr]:border-line [&_td]:px-4 [&_td]:py-2.5">{children}</tbody></table></div>;
}
export function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} className={`popup m-auto max-h-[92dvh] w-[calc(100%-24px)] rounded-2xl bg-surface p-0 text-ink shadow-xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-3.5"><h2 className="text-base font-semibold">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-muted hover:bg-canvas"><X size={18} /></button></header>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

const ToastContext = createContext<(message: string, tone?: 'good' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ message: string; tone: 'good' | 'bad'; id: number } | null>(null);
  const show = useCallback((message: string, tone: 'good' | 'bad' = 'good') => setT({ message, tone, id: Date.now() }), []);
  useEffect(() => { if (!t) return; const h = setTimeout(() => setT(null), t.tone === 'bad' ? 8000 : 3500); return () => clearTimeout(h); }, [t]);
  return <ToastContext.Provider value={show}>{children}{t && <div role={t.tone === 'bad' ? 'alert' : 'status'} key={t.id} className="drop fixed inset-x-0 top-5 z-50 mx-auto flex w-fit min-w-72 max-w-[90vw] items-center gap-3 rounded-xl border border-line bg-surface py-3 pl-3.5 pr-2.5 font-semibold shadow-2xl"><span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-full text-white ${t.tone === 'bad' ? 'bg-bad' : 'bg-good'}`}>{t.tone === 'bad' ? <CircleAlert size={20} /> : <Check size={20} strokeWidth={3} />}</span><span className="min-w-0 flex-1">{t.message}</span><button type="button" aria-label="Close message" className="rounded-lg p-1.5 text-muted hover:bg-canvas" onClick={() => setT(null)}><X size={16} /></button></div>}</ToastContext.Provider>;
}
/** Runs an action with busy state, a toast on either outcome, and a refresh of on-screen data. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); const { refresh } = await import('@/lib/api'); await refresh(); if (done) toast(done); return true; }
    catch (e) { toast((e as Error).message, 'bad'); return false; } finally { setBusy(false); }
  };
  return { busy, run };
}
