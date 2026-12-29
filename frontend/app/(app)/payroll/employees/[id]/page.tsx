'use client';
import { HandCoins, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { FormModal } from '@/components/form';
import { EMPLOYEE } from '@/components/people';
import { cutText, GiveAdvance } from '@/components/salary';
import { Badge, Button, Card, Details, Empty, Loading, More, Note, PageHeader, Table } from '@/components/ui';
import { Row, useGet } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
export default function Employee() {
  const { id } = useParams<{ id: string }>(), { can } = useMe(), [m, setM] = useState(''); const { data: e, error } = useGet<Row>(`/employees/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!e) return <Loading />;
  return <><PageHeader title={<>{e.full_name} <Badge value={e.employment_status} /></>} sub={[e.employee_code, e.designation].filter(Boolean).join(', ')}>{can('salary.manage') && <><More items={[{ text: 'Edit details', icon: Pencil, onClick: () => setM('edit') }]} /><Button variant="outline" onClick={() => setM('salary')}>Change salary</Button>{e.employment_status !== 'LEFT' && <Button onClick={() => setM('advance')}><HandCoins size={17} />Give advance</Button>}</>}</PageHeader>
    <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Details"><Details items={[['Monthly salary', pkr(e.basic_salary)], ['Advance owed', pkr(e.advance_balance)], ['Joined', fdate(e.joining_date)], ['Phone', e.phone], ['Father’s name', e.father_name], ['Address', e.address]]} /></Card>
      <Card title="Salary history" flush><Table head={['From', 'To', ['Basic salary', 'right']]}>{e.salaries.map((s: Row) => <tr key={s.id}><td>{fdate(s.effective_from)}</td><td>{s.effective_to ? fdate(s.effective_to) : 'Current'}</td><td className="num text-right">{pkr(s.basic_salary)}</td></tr>)}</Table></Card>
      <Card title="Monthly salaries" flush>{e.records.length ? <Table head={['Month', 'Salary date', ['Net', 'right'], ['Unpaid', 'right'], 'Status']}>{e.records.map((r: Row) => <tr key={r.id}><td><Link href={`/payroll/${r.payroll_period_id}`} className="font-medium text-brand hover:underline">{r.period_name}</Link></td><td>{fdate(r.pay_date)}</td><td className="num text-right">{pkr(r.payable)}</td><td className="num text-right">{Number(r.balance) ? pkr(r.balance) : '-'}</td><td><Badge value={r.payment_status} />{r.paid_on && <div className="mt-0.5 whitespace-nowrap text-xs text-muted">{fdate(r.paid_on)}</div>}</td></tr>)}</Table> : <Empty>No monthly salary yet.</Empty>}</Card>
      <Card title="Advance salary" flush>{e.advances.length ? <Table head={['Advance', 'Cut from salary', ['Given', 'right'], ['Still owed', 'right']]}>{e.advances.map((a: Row) => <tr key={a.id}><td><Link href={`/payroll/advances/${a.id}`} className="font-medium text-brand hover:underline">{a.advance_number}</Link><div className="text-xs text-muted">{fdate(a.advance_date)}</div></td><td>{cutText(a)}</td><td className="num text-right">{pkr(a.amount)}</td><td className="num text-right">{Number(a.remaining_amount) ? pkr(a.remaining_amount) : '-'}</td></tr>)}</Table> : <Empty>No advance salary.</Empty>}</Card></div>
    {m === 'advance' && <GiveAdvance employee={e} onClose={() => setM('')} />}
    {m === 'edit' && <FormModal title="Edit employee" path={`/employees/${id}`} method="patch" onClose={() => setM('')} initial={e} fields={[...EMPLOYEE, { name: 'employment_status', label: 'Status', type: 'select', required: true, options: ['ACTIVE', 'ON_LEAVE', 'LEFT'] }]} />}{m === 'salary' && <FormModal title="Change monthly salary" path={`/employees/${id}/salary`} done="Salary changed" onClose={() => setM('')} fields={[{ name: 'basic_salary', label: 'New monthly salary', type: 'money', required: true, half: true }, { name: 'effective_from', label: 'Starting', type: 'date', required: true, half: true }]} />}</>;
}
