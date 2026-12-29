'use client';
import { Paperclip } from 'lucide-react';
import { api, fileUrl, Row } from '@/lib/api';
import { fdate } from '@/lib/format';
import { Card, useAction } from './ui';
export function Files({ files, upload, view }: { files?: Row[]; upload?: string; view: string }) {
  const { busy, run } = useAction();
  return <Card title="Files" action={upload && <label className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-brand focus-within:outline-2 focus-within:outline-brand hover:bg-brand-soft ${busy ? 'opacity-50' : ''}`}><Paperclip size={15} />{busy ? 'Uploading…' : 'Add file'}<input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(() => api.upload(upload, f), 'File added'); }} /></label>}>
    {files?.length ? <ul className="space-y-2">{files.map((f) => <li key={f.id} className="flex justify-between gap-3"><a className="min-w-0 truncate text-brand underline-offset-2 hover:underline" target="_blank" rel="noreferrer" href={fileUrl(`${view}/${f.id}`)}>{f.file_name}</a><span className="whitespace-nowrap text-muted">{fdate(f.created_at)}</span></li>)}</ul> : <p className="text-muted">No files. Images and PDFs up to 10 MB.</p>}
  </Card>;
}
