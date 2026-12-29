'use client';
import { Bell, ChevronDown, KeyRound, LogOut, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, fileUrl, refresh, Row, useGet } from '@/lib/api';
import { fdatetime } from '@/lib/format';
import { MeContext, User } from '@/lib/me';
import { warm, warmAll } from '@/lib/warm';
import { Tooth } from './brand';
import { FormModal } from './form';
import { isAt, NAV, placeOf } from './nav';
import { QuickSearch } from './quick-search';
import { Button, Loading, Note } from './ui';

function Notifications() {
  const [open, setOpen] = useState(false);
  const { data } = useGet<Row[]>('/notifications?limit=15');
  const router = useRouter();
  const unread = data?.filter((n) => !n.is_read).length ?? 0;
  const go = async (n: Row) => { setOpen(false); if (!n.is_read) { await api.patch(`/notifications/${n.id}/read`, {}); refresh(); } if (n.link) router.push(n.link); };
  return (
    <div className="relative">
      <button aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => setOpen(!open)} className="relative rounded-lg p-2 hover:bg-canvas"><Bell size={19} />{unread > 0 && <span className="absolute right-0.5 top-0.5 grid size-4 place-items-center rounded-full bg-bad text-[10px] font-semibold text-white">{unread}</span>}</button>
      {open && <><div className="fixed inset-0 z-30" onClick={() => setOpen(false)} /><div className="drop absolute right-0 z-40 mt-2 max-h-96 w-80 max-w-[85vw] overflow-auto rounded-xl border border-line bg-surface shadow-lg">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><b className="font-semibold">Notifications</b>{unread > 0 && <button className="text-[13px] text-brand" onClick={() => api.patch('/notifications/read-all', {}).then(refresh)}>Mark all read</button>}</div>
        {!data?.length ? <p className="p-6 text-center text-muted">You are all caught up.</p> : data.map((n) => <button key={n.id} onClick={() => go(n)} className={`block w-full border-b border-line px-4 py-2.5 text-left last:border-0 hover:bg-canvas ${n.is_read ? 'text-muted' : ''}`}><div className="font-medium">{n.title}</div><div>{n.message}</div><div className="text-xs text-muted">{fdatetime(n.created_at)}</div></button>)}
      </div></>}
    </div>
  );
}

function Account({ me, onPassword, onLogout }: { me: User; onPassword: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false), line = 'flex w-full items-center gap-2.5 px-4 py-2.5 text-left font-medium hover:bg-canvas';
  return <div className="relative" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}><button type="button" aria-label={`Account of ${me.name}`} aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-canvas"><span aria-hidden className="grid size-9 place-items-center rounded-full bg-brand font-semibold text-white">{me.name.charAt(0).toUpperCase()}</span><span className="hidden leading-tight sm:block"><span className="block font-semibold">{me.name}</span><span className="block text-xs text-muted">{me.role}</span></span><ChevronDown size={16} className="text-muted max-sm:hidden" /></button>
    {open && <><div className="fixed inset-0 z-30" onClick={() => setOpen(false)} /><div className="drop absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-surface shadow-xl"><div className="border-b border-line px-4 py-3 sm:hidden"><div className="font-semibold">{me.name}</div><div className="text-xs text-muted">{me.role}</div></div><button type="button" className={line} onClick={() => { setOpen(false); onPassword(); }}><KeyRound size={17} className="text-brand" />Change password</button><button type="button" className={`${line} border-t border-line text-bad`} onClick={onLogout}><LogOut size={17} />Sign out</button></div></>}</div>;
}

/** Who was signed in on this computer, so the page can start before the server has answered. The server still checks every request. */
const KEPT = 'me';
const kept = (): User | null => { try { return JSON.parse(localStorage.getItem(KEPT) ?? 'null'); } catch { return null; } };
const keep = (u: User | null) => { try { if (u) localStorage.setItem(KEPT, JSON.stringify(u)); else localStorage.removeItem(KEPT); } catch { /* storage is off */ } };

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { data: answer, error } = useGet<{ user: User }>('/auth/me'), [before, setBefore] = useState<User | null>(null), user = answer?.user ?? before, data = user && { user };
  useLayoutEffect(() => setBefore(kept()), []);
  useEffect(() => { if (answer) keep(answer.user); }, [answer]);
  useEffect(() => { if (error?.status === 401) keep(null); }, [error]);
  const { data: biz } = useGet<Row>(data ? '/settings/business' : null);
  const { data: figures } = useGet<Row>(data?.user.permissions.includes('dashboard.view') && !data.user.must_change_password ? '/reports/dashboard' : null);
  const [menu, setMenu] = useState(false), [pw, setPw] = useState(false), [slim, setSlim] = useState(() => { try { return localStorage.getItem('menu') === 'small'; } catch { return false; } }); // the computer remembers a small menu; nothing of it is drawn on the server
  const resize = () => { setSlim(!slim); try { localStorage.setItem('menu', slim ? 'full' : 'small'); } catch { /* storage is off */ } };
  useEffect(() => setMenu(false), [path]);
  // Each page rises softly into place. It is moved, not rebuilt, so a popup that is open over it stays.
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (!matchMedia('(prefers-reduced-motion: reduce)').matches) page.current?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }); }, [path]);
  // Once this page is ready, the other menu pages are fetched ahead.
  const permissions = answer && !answer.user.must_change_password ? answer.user.permissions : null, allowed = permissions?.join();
  useEffect(() => {
    if (!permissions) return;
    const t = setTimeout(() => void warmAll(NAV.flatMap(([, xs]) => xs).filter(([href, , , p]) => !isAt(path, href) && p.some((x) => permissions.includes(x))).map(([href]) => href), permissions), 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);
  if (error && error.status !== 401) return <div className="mx-auto mt-24 max-w-md p-4"><Note>{error.message}</Note><Button className="mt-3" onClick={() => refresh()}>Try again</Button></div>;
  if (!data) return <Loading />;
  const me = data.user, place = placeOf(path);
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); keep(null); location.href = '/login'; };
  const wide = `transition-opacity duration-200 ${slim ? 'lg:opacity-0' : ''}`, unpaid = figures?.salary ? Number(figures.salary.people) - Number(figures.salary.paid_people) : 0;
  /** Beside an entry: how many there are, or in amber what still has to be done. */
  const notes: Record<string, [string, boolean] | undefined> = figures ? { '/doctors': [figures.counts.doctors, false], '/patients': [figures.counts.patients, false], '/payroll': unpaid > 0 ? [`${unpaid} unpaid`, true] : undefined } : {};
  const groups = NAV.map(([g, xs]) => [g, xs.filter(([, , , p]) => p.some((x) => me.permissions.includes(x)))] as const).filter(([, xs]) => xs.length);
  return (
    <MeContext.Provider value={me}>
      <div className={`lg:grid lg:min-h-dvh lg:transition-[grid-template-columns] lg:duration-300 lg:ease-[cubic-bezier(0.2,0.8,0.2,1)] ${slim ? 'lg:grid-cols-[72px_minmax(0,1fr)]' : 'lg:grid-cols-[256px_minmax(0,1fr)]'}`}>
        <div aria-hidden className={`fixed inset-0 z-30 bg-ink/40 transition-opacity duration-300 lg:hidden ${menu ? '' : 'pointer-events-none opacity-0'}`} onClick={() => setMenu(false)} />
        <aside className={`fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col overflow-y-auto overflow-x-hidden bg-[radial-gradient(120%_42%_at_0%_0%,#14808a_0%,transparent_70%),linear-gradient(#0a4e57,#052b32)] text-white transition-[transform,visibility] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] lg:sticky lg:top-0 lg:h-dvh lg:w-auto lg:translate-x-0 ${menu ? 'translate-x-0' : 'invisible -translate-x-full lg:visible'}`}>
          <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/12 px-4">
            {biz?.has_logo ? <img src={fileUrl('/settings/logo')} alt="" className="size-10 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-md" /> : <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[linear-gradient(145deg,#ffffff,#cfe9e8)] text-brand shadow-md"><Tooth className="size-7" /></span>}
            <div className={`min-w-0 whitespace-nowrap ${wide}`}><div className="truncate text-lg font-bold leading-tight tracking-tight">{biz?.business_name ?? 'AL SHIFA'}</div><div className="text-xs text-[#b5d6d7]">Dental clinic and lab</div></div>
            <button className="ml-auto rounded-lg p-1.5 hover:bg-white/10 lg:hidden" aria-label="Close menu" onClick={() => setMenu(false)}><X size={18} /></button>
          </div>
          <nav aria-label="Main" className="relative z-10 px-3 py-3 [&_:focus-visible]:outline-white">{groups.map(([g, xs], i) => <div key={g} className={i ? 'mt-3' : ''}>{g && <div className="relative flex items-center gap-2.5 overflow-hidden whitespace-nowrap px-2 pb-1.5 text-xs font-semibold text-[#a5cfd0]"><span className={wide}>{g}</span><span aria-hidden className={`h-px flex-1 bg-white/12 ${wide}`} /><span aria-hidden className={`absolute inset-x-2 top-2 h-px bg-white/15 transition-opacity duration-200 max-lg:hidden ${slim ? '' : 'opacity-0'}`} /></div>}{xs.map(([href, text, Icon]) => { const on = isAt(path, href), note = notes[href]; return <Link key={href} href={href} onPointerEnter={() => void warm(href, me.permissions)} title={slim ? text : undefined} aria-current={on ? 'page' : undefined} className={`group mb-1 flex items-center gap-3 overflow-hidden rounded-xl p-1.5 font-medium transition-colors duration-200 ${on ? 'bg-white font-semibold text-brand-dark shadow-lg shadow-black/20' : 'text-[#e3f1f1] hover:bg-white/10 hover:text-white'}`}><span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-lg transition-colors ${on ? 'bg-[linear-gradient(145deg,#12868d,#07505a)] text-white' : 'bg-white/10 group-hover:bg-white/20'}`}><Icon size={18} strokeWidth={1.9} /></span><span className={`min-w-0 flex-1 truncate ${wide}`}>{text}</span>{note && <span className={`num mr-1 shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold ${wide} ${note[1] ? 'bg-[#fdeccb] text-[#7a4a00]' : on ? 'bg-brand-soft text-brand-dark' : 'bg-white/12 text-[#d5eaea]'}`}>{note[0]}</span>}</Link>; })}</div>)}</nav>
          <Tooth className={`pointer-events-none mx-auto mt-auto w-32 shrink-0 text-white transition-opacity duration-200 max-lg:hidden [@media(max-height:760px)]:hidden ${slim ? 'opacity-0' : 'opacity-[0.06]'}`} />
          <div className="mt-auto shrink-0 p-3 pt-2"><div className="flex items-center gap-2.5 overflow-hidden rounded-xl border border-white/12 bg-white/[0.07] p-[5px]">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-white font-bold text-brand">{me.name.charAt(0).toUpperCase()}</span>
            <span className={`min-w-0 flex-1 leading-tight ${wide}`}><span className="block truncate font-semibold">{me.name}</span><span className="block truncate text-xs text-[#b5d6d7]">{me.role}</span></span>
            <button type="button" aria-label="Sign out" title="Sign out" onClick={logout} className={`grid size-9 shrink-0 place-items-center rounded-lg text-[#d5eaea] transition hover:bg-white/15 hover:text-white focus-visible:outline-white ${slim ? 'lg:invisible lg:opacity-0' : ''}`}><LogOut size={18} /></button></div></div>
        </aside>
        <div className="min-w-0">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-line bg-surface px-4 lg:px-6">
            <button className="rounded-lg p-2 hover:bg-canvas lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}><Menu size={20} /></button>
            <button className="-ml-2 rounded-lg p-2 text-muted hover:bg-canvas hover:text-brand max-lg:hidden" aria-label={slim ? 'Show the full menu' : 'Make the menu small'} title={slim ? 'Show the full menu' : 'Make the menu small'} aria-expanded={!slim} onClick={resize}>{slim ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</button>
            {place && <div className="truncate font-semibold">{place.group && <span className="font-normal text-muted max-sm:hidden">{place.group}<span aria-hidden className="mx-2">/</span></span>}{path === place.href ? place.text : <Link href={place.href} className="hover:text-brand">{place.text}</Link>}</div>}
            <div className="ml-auto flex items-center gap-1.5"><QuickSearch /><Notifications /><Account me={me} onPassword={() => setPw(true)} onLogout={logout} /></div>
          </header>
          <main className="mx-auto max-w-[1360px] p-4 lg:p-6">{me.must_change_password ? <Note tone="info">Choose a new password to start using the system. <button className="font-semibold underline" onClick={() => setPw(true)}>Change password</button></Note> : <div ref={page}>{children}</div>}</main>
        </div>
      </div>
      {(pw || me.must_change_password) && <FormModal title={me.must_change_password ? 'Choose a new password' : 'Change password'} path="/auth/change-password" done="Password changed" onClose={() => setPw(false)} onCancel={() => (me.must_change_password ? logout() : setPw(false))}
        fields={[{ name: 'current_password', label: 'Current password', type: 'password', required: true }, { name: 'new_password', label: 'New password', type: 'password', required: true, hint: 'At least 10 characters' }]} />}
    </MeContext.Provider>
  );
}
