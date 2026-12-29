'use client';
import { Eye, EyeOff, LockKeyhole, LucideIcon, Mail, UserRound } from 'lucide-react';
import { FormEvent, ReactNode, useState } from 'react';
import { mutate } from 'swr';
import { Entry } from '@/components/entry';
import { Field } from '@/components/form';
import { Button, Note } from '@/components/ui';
import { api } from '@/lib/api';

export default function Login() {
  const [f, setF] = useState({ username: '', password: '' }), [mode, setMode] = useState<'in' | 'forgot'>('in'), [msg, setMsg] = useState<{ tone: 'bad' | 'good'; text: string } | null>(null), [busy, setBusy] = useState(false), [seen, setSeen] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      if (mode === 'in') {
        await api.post('/auth/login', f);
        await mutate(() => true, undefined, { revalidate: false });
        const next = new URLSearchParams(location.search).get('next');
        location.href = next && /^\/(?![/\\])/.test(next) ? next : '/dashboard'; // same-site paths only
        return;
      }
      await api.post('/auth/forgot-password', { email: f.username }); setMsg({ tone: 'good', text: 'If that email belongs to an account, a reset link is on its way.' });
    } catch (x) { setMsg({ tone: 'bad', text: (x as Error).message }); }
    setBusy(false);
  };
  const swap = (to: 'in' | 'forgot') => { setMode(to); setMsg(null); };
  return (
    <Entry>
      <form onSubmit={submit} className="space-y-5 [&_.control]:!min-h-12 [&_.control]:!text-base [&_[type=submit]]:min-h-12 [&_[type=submit]]:text-base">
        <div className="mb-7"><h1 className="text-[28px] font-bold leading-tight tracking-tight">{mode === 'in' ? 'Sign in' : 'Reset your password'}</h1><p className="mt-1.5 text-[15px] text-muted">{mode === 'in' ? 'Use the username and password you were given.' : 'We will email you a link to choose a new one.'}</p></div>
        <Field label={mode === 'in' ? 'Username' : 'Email'}>{(p) => <Inside icon={mode === 'in' ? UserRound : Mail}><input {...p} className="control !pl-11" required autoFocus type={mode === 'in' ? 'text' : 'email'} autoComplete={mode === 'in' ? 'username' : 'email'} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Inside>}</Field>
        {mode === 'in' && <Field label="Password">{(p) => <Inside icon={LockKeyhole}><input {...p} className="control !pl-11 !pr-12" required type={seen ? 'text' : 'password'} autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><button type="button" aria-label={seen ? 'Hide password' : 'Show password'} onClick={() => setSeen(!seen)} className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted hover:text-brand">{seen ? <EyeOff size={18} /> : <Eye size={18} />}</button></Inside>}</Field>}
        {msg && <div role="alert"><Note tone={msg.tone}>{msg.text}</Note></div>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Send reset link'}</Button>
        <button type="button" className="mx-auto block min-h-10 px-3 font-medium text-brand hover:underline" onClick={() => swap(mode === 'in' ? 'forgot' : 'in')}>{mode === 'in' ? 'Forgot password?' : 'Back to sign in'}</button>
      </form>
    </Entry>
  );
}

/** A small picture inside the left of a field. */
const Inside = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => <div className="relative">{children}<Icon size={18} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /></div>;
