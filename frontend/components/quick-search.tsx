'use client';
import { FlaskConical, LucideIcon, Search, UserRound, Users, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { qs, Row, useGet } from '@/lib/api';
import { useMe } from '@/lib/me';
import { NAV } from './nav';

interface Hit { href: string; text: string; sub?: string; icon: LucideIcon }
const FIND: [group: string, path: string, permission: string, hit: (r: Row) => Hit][] = [
  ['Patients', '/patients', 'patients.view', (r) => ({ href: `/patients/${r.id}`, text: r.full_name, sub: [r.patient_code, r.phone].filter(Boolean).join(', '), icon: Users })],
  ['Doctors', '/doctors', 'doctors.view', (r) => ({ href: `/doctors/${r.id}`, text: r.full_name, sub: [r.doctor_code, r.clinic_name].filter(Boolean).join(', '), icon: UserRound })],
  ['Laboratory cases', '/cases', 'cases.view', (r) => ({ href: `/laboratory/${r.id}`, text: r.case_number, sub: `${r.doctor_name}, ${r.patient_name}`, icon: FlaskConical })],
];
function Panel({ onClose }: { onClose: () => void }) {
  const { me, can } = useMe(), router = useRouter(), box = useRef<HTMLDialogElement>(null), [term, setTerm] = useState(''), [q, setQ] = useState(''), [at, setAt] = useState(0);
  useEffect(() => { const d = box.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  useEffect(() => { const h = setTimeout(() => { setQ(term.trim()); setAt(0); }, 200); return () => clearTimeout(h); }, [term]);
  // One call for each kind of record; the list above never changes, so the order of hooks is fixed.
  const found = FIND.map(([group, path, p, hit]) => { const r = useGet<Row[]>(q.length > 1 && can(p) ? path + qs({ search: q, limit: 4 }) : null); return { group, busy: r.loading, hits: q.length > 1 ? (r.data ?? []).map(hit) : [] }; });
  const pages: Hit[] = NAV.flatMap(([, xs]) => xs).filter(([, text, , p]) => p.some((x) => me.permissions.includes(x)) && (!q || text.toLowerCase().includes(q.toLowerCase()))).map(([href, text, icon]) => ({ href, text, icon }));
  const groups = [...found, { group: 'Pages', busy: false, hits: pages }].filter((g) => g.hits.length), all = groups.flatMap((g) => g.hits), go = (h?: Hit) => { if (!h) return; onClose(); router.push(h.href); };
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return <dialog ref={box} aria-label="Search" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} className="popup mx-auto mt-[9dvh] w-[calc(100%-24px)] max-w-xl rounded-2xl bg-surface p-0 text-ink shadow-2xl">
    <div className="flex items-center gap-3 border-b border-line px-4"><Search size={19} className="shrink-0 text-brand" /><input autoFocus role="combobox" aria-expanded aria-controls="search-hits" aria-activedescendant={all[at] ? `hit-${at}` : undefined} aria-label="Search everything" placeholder="Name, phone or case number" className="min-h-14 w-full bg-transparent text-base !outline-none" value={term} onChange={(e) => setTerm(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => (all.length ? (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length : 0)); } if (e.key === 'Enter' && term.trim() === q) { e.preventDefault(); go(all[at]); } }} /><button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-canvas"><X size={18} /></button></div>
    <div id="search-hits" role="listbox" aria-label="Results" className="max-h-[58dvh] overflow-y-auto p-2">{groups.map((g) => <div key={g.group} role="group" aria-label={g.group}><div className="px-3 pb-1 pt-2.5 text-xs font-semibold text-muted">{g.group}</div>{g.hits.map((h) => { const n = all.indexOf(h); return <div key={h.href} id={`hit-${n}`} role="option" aria-selected={n === at} onMouseMove={() => setAt(n)} onClick={() => go(h)} className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ${n === at ? 'bg-brand-soft' : ''}`}><h.icon size={18} className="shrink-0 text-brand" /><span className="min-w-0"><span className="block truncate font-medium">{h.text}</span>{h.sub && <span className="block truncate text-xs text-muted">{h.sub}</span>}</span></div>; })}</div>)}
      {!all.length && <p className="px-4 py-10 text-center text-muted">{found.some((g) => g.busy) ? 'Searching…' : `Nothing found for “${q}”.`}</p>}</div>
  </dialog>;
}
/** Finds a person, case or page from anywhere. Also opens with Ctrl K. */
export function QuickSearch() {
  const [open, setOpen] = useState(false);
  useEffect(() => { const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) { e.preventDefault(); setOpen(true); } }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, []);
  return <><button type="button" aria-label="Search everything" onClick={() => setOpen(true)} className="flex items-center gap-2.5 rounded-lg text-muted max-md:p-2 max-md:text-ink max-md:hover:bg-canvas md:min-h-10 md:w-64 md:border md:border-line md:bg-canvas md:px-3 md:hover:border-brand xl:w-80"><Search size={18} /><span className="max-md:hidden">Search</span><kbd className="ml-auto rounded border border-line bg-surface px-1.5 font-sans text-xs max-md:hidden">Ctrl K</kbd></button>{open && <Panel onClose={() => setOpen(false)} />}</>;
}
