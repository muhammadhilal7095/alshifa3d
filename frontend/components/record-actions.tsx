'use client';
import { Copy, Printer, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { api, fileUrl, refresh, Row } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { Button, Modal, Note, useToast } from './ui';

/** What to delete. Invoices and expenses are money, so the server keeps a copy (`reason` is stored with it); the rest is deleted for good. */
export interface Doomed { what: string; name: ReactNode; path: string; keeps?: boolean; /** where to go afterwards, when the page being shown is the deleted record */ leave?: string }
export const doomed = {
  invoice: (r: Row, leave?: string): Doomed => ({ what: 'invoice', keeps: true, path: `/invoices/${r.id}/void`, name: `${r.invoice_number ?? 'Draft'}, ${r.invoice_type === 'LAB' ? r.doctor_name : r.patient_name}, ${pkr(r.total_amount)}`, leave }),
  expense: (r: Row, leave?: string): Doomed => ({ what: 'expense', keeps: true, path: `/expenses/${r.id}/void`, name: `${r.description}, ${pkr(r.amount)}`, leave }),
  case: (r: Row, leave?: string): Doomed => ({ what: 'case', path: `/cases/${r.id}`, name: `${r.case_number}, ${r.doctor_name}, ${r.patient_name}`, leave }),
  treatment: (r: Row, leave?: string): Doomed => ({ what: 'treatment', path: `/treatments/${r.id}`, name: `${r.treatment_name}, ${r.patient_name}, ${fdate(r.treatment_date)}`, leave }),
  patient: (r: Row, leave?: string): Doomed => ({ what: 'patient', path: `/patients/${r.id}`, name: `${r.full_name}, ${r.patient_code}`, leave }),
  doctor: (r: Row, leave?: string): Doomed => ({ what: 'doctor', path: `/doctors/${r.id}`, name: `${r.full_name}, ${r.doctor_code}`, leave }),
};
export function DeleteDialog({ item: d, onClose }: { item: Doomed; onClose: () => void }) {
  const toast = useToast(), router = useRouter(), [busy, setBusy] = useState(false), [error, setError] = useState(''), [reason, setReason] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try { await (d.keeps ? api.post(d.path, { reason: reason.trim() || 'No reason given' }) : api.del(d.path)); } catch (e) { setError((e as Error).message); setBusy(false); return; }
    toast(`${d.what[0].toUpperCase()}${d.what.slice(1)} deleted`); onClose();
    if (d.leave) router.push(d.leave); else await refresh();
  };
  return <Modal title={`Delete ${d.what}`} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!busy) go(); }}>
    <div className="flex items-start gap-3.5"><span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-bad-soft text-bad"><Trash2 size={21} /></span><div className="min-w-0"><p className="font-semibold">Delete this {d.what}?</p><p className="break-words">{d.name}</p><p className="mt-1.5 text-muted">{d.keeps ? 'It is taken out of your lists and totals. A copy stays under Status: Deleted. This cannot be undone.' : 'It is deleted for good, with any files added to it. This cannot be undone.'}</p></div></div>
    {d.keeps && <label className="block"><span className="mb-1 block font-medium">Reason <span className="font-normal text-muted">(optional)</span></span><input className="control" maxLength={500} placeholder="For example entered twice" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
    {error && <Note>{error}</Note>}
    <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" variant="danger" disabled={busy}><Trash2 size={16} />{busy ? 'Deleting…' : 'Delete'}</Button></div></form></Modal>;
}
const ICON = 'inline-grid size-8 shrink-0 place-items-center rounded-lg';
/** Small Duplicate and Delete buttons for one line of a list. */
export function RowActions({ name, children, print, onCopy, onDelete, wrap }: { name: string; /** the printed copy to open */ print?: string; /** may use two lines, for very narrow columns */ wrap?: boolean; children?: ReactNode; onCopy?: () => void; onDelete?: () => void }) {
  return <span className={`inline-flex items-center ${wrap ? 'flex-wrap justify-center' : ''}`}>{children}
    {print && <a href={fileUrl(print)} target="_blank" rel="noreferrer" aria-label={`Print ${name}`} title="Print" className={`${ICON} text-brand hover:bg-brand-soft`}><Printer size={16} /></a>}
    {onCopy && <button type="button" aria-label={`Duplicate ${name}`} title="Duplicate" className={`${ICON} text-brand hover:bg-brand-soft`} onClick={onCopy}><Copy size={16} /></button>}
    {onDelete && <button type="button" aria-label={`Delete ${name}`} title="Delete" className={`${ICON} text-muted hover:bg-bad-soft hover:text-bad`} onClick={onDelete}><Trash2 size={16} /></button>}</span>;
}
export const CopyButton = ({ onClick }: { onClick: () => void }) => <Button variant="outline" onClick={onClick}><Copy size={16} />Duplicate</Button>;
export const DeleteButton = ({ onClick }: { onClick: () => void }) => <Button variant="outline" className="!text-bad hover:!border-bad hover:!bg-bad-soft" onClick={onClick}><Trash2 size={16} />Delete</Button>;
