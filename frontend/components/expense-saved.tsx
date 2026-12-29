'use client';
import { Plus } from 'lucide-react';
import { Row } from '@/lib/api';
import { fdate, label, pkr } from '@/lib/format';
import { Category } from './category';
import { SavedPopup } from './saved';
export function ExpenseSaved({ expense: x, edited, dayTotal, onAnother, onClose }: { expense: Row; edited?: boolean; dayTotal?: string; onAnother: () => void; onClose: () => void }) {
  return <SavedPopup onClose={onClose} saved={{ title: edited ? 'Expense updated' : 'Expense saved', name: x.description, amount: pkr(x.amount), total: dayTotal ? ['Total for this day', dayTotal] : undefined,
    lines: [['Category', <Category key="c" name={x.category_name} />], ['Date', fdate(x.expense_date)], ['Department', label(x.department)], ['Paid by', label(x.payment_method)], ['Vendor', x.vendor_name], ['Expense no.', x.expense_number]],
    actions: edited ? [] : [{ label: 'Add another', icon: Plus, onClick: onAnother }] }} />;
}
