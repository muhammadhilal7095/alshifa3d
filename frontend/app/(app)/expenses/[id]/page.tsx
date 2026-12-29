'use client';
import { Pencil } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ExpenseForm } from '@/components/expense';
import { Files } from '@/components/files';
import { CopyButton, DeleteButton, DeleteDialog, doomed } from '@/components/record-actions';
import { Badge, Button, Card, Details, Loading, Note, PageHeader } from '@/components/ui';
import { Row, useGet } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Expense() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), [m, setM] = useState(''), router = useRouter(); const { data: x, error } = useGet<Row>(`/expenses/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!x) return <Loading />; const open = x.status !== 'VOID';
  return <><PageHeader title={<>{x.expense_number} {!open && <Badge value={x.status} />}</>} sub={`${pkr(x.amount)}, ${fdate(x.expense_date)}`}>{open && can('expenses.manage') && <Button variant="outline" onClick={() => setM('edit')}><Pencil size={15} />Edit</Button>}{can('expenses.manage') && <CopyButton onClick={() => setM('copy')} />}{open && can('expenses.approve') && <DeleteButton onClick={() => setM('delete')} />}</PageHeader>
    {x.status === 'VOID' && <div className="mb-4"><Note tone="warn">Deleted on {fdate(x.voided_at)}: {x.void_reason}</Note></div>}
    <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Details"><Details items={[['Description', x.description], ['Amount', pkr(x.amount)], ['Category', x.category_name], ['Department', label(x.department)], ['Vendor', x.vendor_name], ['Method', label(x.payment_method)], ['Reference', x.reference_number], ['Recorded by', x.created_by_name]]} /></Card><Files files={x.attachments} view="/expenses/attachments" upload={can('expenses.manage') && x.status !== 'VOID' ? `/expenses/${id}/attachments` : undefined} /></div>
    {m === 'edit' && <ExpenseForm existing={x} onClose={() => setM('')} />}{m === 'copy' && <ExpenseForm copy={x} onClose={() => setM('')} onDone={(r) => router.push(`/expenses/${r.id}`)} />}{m === 'delete' && <DeleteDialog item={doomed.expense(x, '/expenses')} onClose={() => setM('')} />}</>;
}
