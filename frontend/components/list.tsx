'use client';
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { qs, Row, useGet } from '@/lib/api';
import { addDays, label, today } from '@/lib/format';
import { Option, Picker, PickKind } from './form';
import { Button, Empty, Loading, Note } from './ui';

export interface Column { head: string; cell: (r: Row) => ReactNode; right?: boolean }
export interface Filter { name: string; label: string; options?: (string | Option)[]; date?: boolean; pick?: PickKind }

export function ListView({ path, columns, filters = [], search = true, href, onRow, empty = 'Nothing here yet.', params = {}, limit = 20, bare, quickDates, actions }: {
  path: string; columns: Column[]; filters?: Filter[]; search?: boolean; href?: (r: Row) => string; onRow?: (r: Row) => void; empty?: string; params?: Row; limit?: number; bare?: boolean;
  /** Buttons for common date ranges; needs from and to filters. */ quickDates?: boolean; /** Shown under the filters, with the filters in use and how many records match. */ actions?: (filters: Row, total: number) => ReactNode;
}) {
  const url = useSearchParams(), router = useRouter();
  const [f, setF] = useState<Row>(() => Object.fromEntries(filters.map((x) => [x.name, url.get(x.name) ?? ''])));
  const [term, setTerm] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(1), [showF, setShowF] = useState(false);
  useEffect(() => { const h = setTimeout(() => { setQ(term); setPage(1); }, 250); return () => clearTimeout(h); }, [term]);
  const { data, pagination, error, loading } = useGet<Row[]>(path + qs({ page, limit, search: q, ...f, ...params }));
  const open = onRow ?? (href ? (r: Row) => router.push(href(r)) : undefined);
  const change = (x: Row) => { setF((o) => ({ ...o, ...x })); setPage(1); };
  const control = (x: Filter) => x.pick ? <div key={x.name} className="w-44 max-sm:w-full"><Picker kind={x.pick} aria-label={x.label} placeholder={`${x.label}: all`} value={f[x.name]} onPick={(r) => change({ [x.name]: r?.id ?? '' })} /></div> : <label key={x.name} className={`text-xs text-muted ${x.date ? 'max-sm:w-[calc(50%-5px)]' : 'max-sm:min-w-[calc(50%-5px)] max-sm:flex-1'}`}>{x.date && <span className="mb-1 block">{x.label}</span>}{x.date
          ? <input type="date" className="control text-ink sm:!w-auto" value={f[x.name]} onChange={(e) => { setF({ ...f, [x.name]: e.target.value }); setPage(1); }} />
          : <select aria-label={x.label} className="control text-sm text-ink sm:!w-auto" value={f[x.name]} onChange={(e) => { setF({ ...f, [x.name]: e.target.value }); setPage(1); }}><option value="">{x.label}: all</option>{x.options!.map((o) => { const y = typeof o === 'string' ? { value: o, label: label(o) } : o; return <option key={y.value} value={y.value}>{y.label}</option>; })}</select>}</label>;
  const used = Object.values(f).filter(Boolean).length, filtered = q || Object.values(f).some(Boolean);
  return (
    <div className={bare ? '' : 'raised overflow-hidden rounded-xl border border-line bg-surface'}>
      {(search || filters.length > 0) && <div className="flex flex-wrap items-end gap-2.5 border-b border-line p-3">
        {search && <div className="relative min-w-40 flex-1 sm:max-w-xs"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Search" placeholder="Search" className="control !pl-9" value={term} onChange={(e) => setTerm(e.target.value)} /></div>}
        {filters.length > 0 && <Button variant="outline" className="min-h-[42px] !px-3 sm:hidden" aria-expanded={showF} onClick={() => setShowF(!showF)}><SlidersHorizontal size={16} />Filters{used > 0 && ` (${used})`}</Button>}
        <div className={`sm:contents ${showF ? 'max-sm:flex max-sm:w-full max-sm:flex-wrap max-sm:gap-2.5' : 'max-sm:hidden'}`}>
        {filters.filter((x) => !x.date).map(control)}
        {filters.some((x) => x.date) && <div className="flex flex-wrap items-end gap-2.5 max-sm:w-full">{filters.filter((x) => x.date).map(control)}
        {quickDates && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dates">{ranges(f.from).map(([name, from, to]) => { const on = f.from === from && f.to === to; return <button key={name} type="button" aria-pressed={on} onClick={() => change(on ? { from: '', to: '' } : { from, to })} className={`min-h-[38px] rounded-lg border px-3 text-[13px] font-medium ${on ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted hover:bg-canvas'}`}>{name}</button>; })}</div>}</div>}
        {quickDates && filtered && <Button variant="ghost" onClick={() => { setTerm(''); setQ(''); change(Object.fromEntries(filters.map((x) => [x.name, '']))); }}>Clear filters</Button>}</div>
      </div>}
      {actions && !error && pagination && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-[#eef8f7] px-4 py-2.5">{actions({ search: q, ...f }, pagination.total)}</div>}
      {error ? <div className="p-4"><Note>{error.message}</Note></div> : loading && !data ? <Loading /> : !data?.length ? <Empty>{filtered ? 'No records match these filters.' : empty}</Empty> : (
        <div className="overflow-x-auto"><table className="book cards w-full text-left"><thead><tr className="border-b border-line text-[13px]">{columns.map((c) => <th key={c.head} scope="col" className={`whitespace-nowrap px-4 py-2 font-semibold ${c.right ? 'text-right' : ''}`}>{c.head}</th>)}</tr></thead>
          <tbody>{data.map((r) => <tr key={r.id} className={`border-b border-line last:border-0 ${open ? 'cursor-pointer hover:bg-brand-soft/60' : ''}`} tabIndex={open ? 0 : undefined} onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) open?.(r); }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open?.(r); }}>{columns.map((c) => { const x = c.cell(r) ?? '-'; return <td key={c.head} data-head={c.head} data-empty={x === '-' || x === '' ? '' : undefined} className={`px-4 py-2.5 align-middle ${c.right ? 'num whitespace-nowrap text-right' : ''}`}>{x === '-' || x === '' ? <span className="text-[#8fa3a7]">-</span> : x}</td>; })}</tr>)}</tbody></table></div>)}
      {pagination && pagination.pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-muted"><span>{pagination.total} records, page {pagination.page} of {pagination.pages}</span><div className="flex gap-1.5"><Button small variant="outline" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></Button><Button small variant="outline" aria-label="Next page" disabled={page >= pagination.pages} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></Button></div></div>}
    </div>
  );
}
export const Two = ({ a, b }: { a: ReactNode; b?: ReactNode }) => <div className="min-w-0"><div className="font-medium">{a}</div>{b && <div className="text-xs text-muted">{b}</div>}</div>;
const initials = (n: string) => n.replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, '').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const Person = ({ name, sub }: { name: string; sub?: ReactNode }) => <div className="flex items-center gap-3"><span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand">{initials(name)}</span><Two a={name} b={sub} /></div>;
/** Previous and next move on from the month already chosen. */
function ranges(chosen?: string): [string, string, string][] {
  const t = today(), first = `${t.slice(0, 8)}01`, at = chosen && chosen <= t ? `${chosen.slice(0, 8)}01` : first, before = addDays(at, -1), next = `${addDays(at, 32).slice(0, 8)}01`;
  return [['Today', t, t], ['Previous month', `${before.slice(0, 8)}01`, before], ['This month', first, t], ...(next < first ? [['Next month', next, addDays(`${addDays(next, 32).slice(0, 8)}01`, -1)] as [string, string, string]] : [])];
}
