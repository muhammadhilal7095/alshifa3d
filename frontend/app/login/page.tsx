'use client';
import { Eye, EyeOff } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { mutate } from 'swr';
import { Art, Tooth } from '@/components/brand';
import { Field } from '@/components/form';
import { Button, Note } from '@/components/ui';
import { api } from '@/lib/api';
import { DENTURE } from '@/lib/sheet-art';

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
  return (
    <main className="grid min-h-dvh grid-rows-[auto_1fr] bg-surface lg:grid-cols-[1.1fr_1fr] lg:grid-rows-1">
      <section className="relative flex flex-col justify-between gap-8 overflow-hidden bg-brand-dark p-7 text-white lg:p-14">
        <Tooth className="pointer-events-none absolute -bottom-24 -right-24 hidden w-[560px] text-white opacity-[0.06] lg:block" />
        <div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-xl bg-white text-brand"><Tooth className="size-8" /></span><span className="text-xl font-bold tracking-tight">AL SHIFA</span></div>
        <div className="relative hidden lg:block"><div className="mb-8 inline-block rounded-2xl bg-white p-5"><Art shapes={DENTURE} h={66} className="w-44" /></div><p className="font-display text-5xl uppercase leading-[1.15]">Dental clinic and<br />3D digital dental lab</p><p className="mt-4 max-w-md text-lg text-[#cfe6e6]">Cases, invoices, payments and doctor accounts in one place.</p></div>
        <p className="hidden text-[#b5d6d7] lg:block">Mardan, Khyber Pakhtunkhwa</p>
      </section>
      <div className="grid place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 [&_.control]:min-h-11 [&_[type=submit]]:min-h-11">
        <div><h1 className="text-[28px] font-bold tracking-tight">{mode === 'in' ? 'Sign in' : 'Reset your password'}</h1><p className="mt-1 text-muted">{mode === 'in' ? 'Use the username and password you were given.' : 'We will email you a link to choose a new one.'}</p></div>
        <Field label={mode === 'in' ? 'Username' : 'Email'}>{(p) => <input {...p} className="control" required autoFocus type={mode === 'in' ? 'text' : 'email'} autoComplete={mode === 'in' ? 'username' : 'email'} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />}</Field>
        {mode === 'in' && <Field label="Password">{(p) => <div className="relative"><input {...p} className="control !pr-11" required type={seen ? 'text' : 'password'} autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><button type="button" aria-label={seen ? 'Hide password' : 'Show password'} onClick={() => setSeen(!seen)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-brand">{seen ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>}</Field>}
        {msg && <Note tone={msg.tone}>{msg.text}</Note>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Send reset link'}</Button>
        <button type="button" className="font-medium text-brand hover:underline" onClick={() => { setMode(mode === 'in' ? 'forgot' : 'in'); setMsg(null); }}>{mode === 'in' ? 'Forgot password?' : 'Back to sign in'}</button>
      </form></div>
    </main>
  );
}
