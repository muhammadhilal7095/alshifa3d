'use client';
import { BookOpen, FileText, HandCoins, Wallet } from 'lucide-react';
import { useState } from 'react';
import { fileUrl, qs, useGet } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { Empty, LinkButton, Loading, Note, Stat, Stats, Table, useParts } from './ui';
export function Ledger({ base }: { base: string }) {
  const [r, setR] = useState({ from: '', to: '' });
  const { data: l, error } = useGet(`${base}/ledger${qs(r)}`);
  const { part, more } = useParts<any>(l?.entries, true);
  if (error) return <Note>{error.message}</Note>;
  if (!l) return <Loading />;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">{(['from', 'to'] as const).map((k) => <label key={k} className="text-xs text-muted"><span className="mb-1 block">{k === 'from' ? 'From' : 'To'}</span><input type="date" className="control text-ink" value={r[k]} onChange={(e) => setR({ ...r, [k]: e.target.value })} /></label>)}<LinkButton external href={fileUrl(`${base}/statement${qs(r)}`)}>Print statement</LinkButton></div>
    <Stats className="grid-cols-2 lg:grid-cols-4"><Stat icon={BookOpen} name="Opening balance" value={pkr(l.opening_balance)} /><Stat icon={FileText} name="Charges" value={pkr(l.total_debit)} /><Stat icon={HandCoins} name="Payments and credits" value={pkr(l.total_credit)} /><Stat icon={Wallet} name={Number(l.closing_balance) < 0 ? 'Held in advance' : 'Closing balance'} value={pkr(Math.abs(Number(l.closing_balance)))} tone={Number(l.closing_balance) > 0 ? 'bad' : undefined} /></Stats>
    <div className="raised rounded-xl border border-line bg-surface">{more}{l.entries.length ? <Table head={['Date', 'Details', ['Charge', 'right'], ['Payment / credit', 'right'], ['Balance', 'right']]}>{part.map((e: any) => <tr key={e.id}><td className="whitespace-nowrap">{fdate(e.transaction_date)}</td><td>{e.description}</td><td className="num text-right">{Number(e.debit) ? pkr(e.debit) : ''}</td><td className="num text-right">{Number(e.credit) ? pkr(e.credit) : ''}</td><td className="num text-right font-medium">{pkr(e.balance)}</td></tr>)}</Table> : <Empty>No transactions in this period.</Empty>}</div>
  </div>;
}
