'use client';
import { FormEvent, useState } from 'react';
import { Field } from '@/components/form';
import { Button, LinkButton, Note } from '@/components/ui';
import { api } from '@/lib/api';
export default function Reset() {
  const [pw, setPw] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState(false);
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(''); try { await api.post('/auth/reset-password', { token: new URLSearchParams(location.hash.slice(1)).get('token') ?? '', new_password: pw }); setOk(true); } catch (x) { setErr((x as Error).message); } };
  return <main className="grid min-h-dvh place-items-center p-4"><form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-7"><h1 className="text-2xl font-semibold">Choose a new password</h1>
    {ok ? <><Note tone="good">Your password is changed.</Note><LinkButton href="/login" variant="primary">Sign in</LinkButton></> : <><Field label="New password" hint="At least 10 characters" required>{(p) => <input {...p} type="password" className="control" required minLength={10} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>{err && <Note>{err}</Note>}<Button type="submit">Save password</Button></>}
  </form></main>;
}
