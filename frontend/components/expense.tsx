'use client';
import { Row, useGet } from '@/lib/api';
import { today } from '@/lib/format';
import { FormModal } from './form';
import { Loading } from './ui';
export function ExpenseForm({ existing, copy, date, onClose, onDone, quiet }: { existing?: Row; /** start from this expense */ copy?: Row; date?: string; onClose: () => void; onDone?: (r: Row) => void; quiet?: boolean }) {
  const { data: cats } = useGet<Row[]>('/expense-categories'); if (!cats) return <Loading />;
  return <FormModal title={existing ? 'Edit expense' : copy ? 'Duplicate expense' : 'Add expense'} path={existing ? `/expenses/${existing.id}` : '/expenses'} method={existing ? 'patch' : 'post'} done={quiet ? '' : 'Expense saved'} onClose={onClose} onDone={onDone} initial={existing ? { ...existing, amount: Number(existing.amount) } : copy ? { ...copy, amount: Number(copy.amount), expense_date: date ?? today() } : { expense_date: date ?? today(), department: 'SHARED' }} texts={{ vendor_id: (existing ?? copy)?.vendor_name }}
    fields={[{ name: 'description', label: 'Description', required: true }, { name: 'amount', label: 'Amount', type: 'money', required: true, half: true }, { name: 'expense_date', label: 'Date', type: 'date', required: true, half: true }, { name: 'category_id', label: 'Category', type: 'select', required: true, half: true, options: cats.filter((c) => c.is_active || c.id === existing?.category_id).map((c) => ({ value: c.id, label: c.name })) }, { name: 'department', label: 'Department', type: 'select', required: true, half: true, options: ['CLINIC', 'LAB', 'SHARED'] }, { name: 'payment_method', label: 'Method', type: 'method', half: true }, { name: 'reference_number', label: 'Reference no.', half: true }, { name: 'vendor_id', label: 'Vendor', type: 'pick', pick: 'vendor' }]} />;
}
