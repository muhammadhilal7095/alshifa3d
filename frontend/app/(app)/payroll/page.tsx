'use client';
import { CalendarDays, Clock, HandCoins, Plus, Undo2, Users } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ListView, Person, Two } from '@/components/list';
import { PrintBar } from '@/components/print-bar';
import { AddEmployee, AdvanceBadge, cutText, GiveAdvance, MonthlySalary } from '@/components/salary';
import { Badge, Button, PageHeader, Stat, Stats, Tabs } from '@/components/ui';
import { Row, useGet } from '@/lib/api';
import { fdate, pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
const TABS: [string, string][] = [['month', 'Monthly salary'], ['advance', 'Advance salary'], ['employees', 'Employees'], ['all', 'All months']];
export default function Payroll() {
  const { can } = useMe(), asked = useSearchParams().get('tab'), [tab, setTab] = useState(TABS.some(([k]) => k === asked) ? asked! : 'month'), [m, setM] = useState(''), manage = can('salary.manage');
  const { data: s } = useGet<Row>(tab === 'advance' ? '/salary-advances/summary' : null), { data: methods } = useGet<string[]>('/payments/methods');
  const change = (t: string) => { setTab(t); history.replaceState(null, '', `/payroll?tab=${t}`); };
  return <><PageHeader title="Salaries" sub="Monthly salaries, advance salaries and your employees.">{manage && (tab === 'employees' ? <Button onClick={() => setM('employee')}><Plus size={17} />Add employee</Button> : tab === 'all' ? <Button variant="outline" onClick={() => change('month')}><CalendarDays size={17} />Open this month</Button> : <Button variant={tab === 'month' ? 'outline' : 'primary'} onClick={() => setM('advance')}><HandCoins size={17} />Give advance</Button>)}</PageHeader><Tabs value={tab} onChange={change} tabs={TABS} />
    {tab === 'month' && <MonthlySalary />}
    {tab === 'advance' && <><Stats className="mb-4 grid-cols-2 lg:grid-cols-4"><Stat icon={Clock} name="Still owed" value={pkr(s?.owed)} /><Stat icon={Users} name="Employees who owe" value={s?.employees ?? 0} /><Stat icon={HandCoins} name="Given this month" value={pkr(s?.given_month)} /><Stat icon={Undo2} name="Paid back this month" value={pkr(s?.recovered_month)} /></Stats>
      <ListView key="a" path="/salary-advances" href={(r) => `/payroll/advances/${r.id}`} empty="No advance salary given yet. Press Give advance to add the first one." quickDates actions={(f, total) => <PrintBar filters={f} total={total} url="/salary-advances/print" one="advance" many="advances" />}
        filters={[{ name: 'employee_id', label: 'Employee', pick: 'employee' }, { name: 'status', label: 'Status', options: [{ value: 'OPEN', label: 'Still owed' }, { value: 'SETTLED', label: 'Paid back' }] }, { name: 'payment_method', label: 'Method', options: methods ?? [] }, { name: 'from', label: 'From', date: true }, { name: 'to', label: 'To', date: true }]}
        columns={[{ head: 'Advance', cell: (r) => <Two a={r.advance_number} b={fdate(r.advance_date)} /> }, { head: 'Employee', cell: (r) => <Two a={r.full_name} b={r.reason ?? r.employee_code} /> }, { head: 'Cut from salary', cell: (r) => cutText(r) }, { head: 'Given', right: true, cell: (r) => pkr(r.amount) }, { head: 'Paid back', right: true, cell: (r) => (Number(r.recovered) ? pkr(r.recovered) : '-') }, { head: 'Still owed', right: true, cell: (r) => (Number(r.remaining_amount) ? <b>{pkr(r.remaining_amount)}</b> : '-') }, { head: 'Status', cell: (r) => <AdvanceBadge a={r} /> }]} /></>}
    {tab === 'employees' && <ListView key="e" path="/employees" href={(r) => `/payroll/employees/${r.id}`} empty="No employees yet." filters={[{ name: 'employment_status', label: 'Status', options: ['ACTIVE', 'ON_LEAVE', 'LEFT'] }]} columns={[{ head: 'Employee', cell: (r) => <Person name={r.full_name} sub={r.employee_code} /> }, { head: 'Designation', cell: (r) => r.designation }, { head: 'Joined', cell: (r) => fdate(r.joining_date) }, { head: 'Monthly salary', right: true, cell: (r) => pkr(r.basic_salary) }, { head: 'Advance owed', right: true, cell: (r) => (Number(r.advance_balance) ? pkr(r.advance_balance) : '-') }, { head: 'Status', cell: (r) => <Badge value={r.employment_status} /> }]} />}
    {tab === 'all' && <ListView key="p" path="/payroll/periods" search={false} href={(r) => `/payroll/${r.id}`} empty="No month prepared yet." columns={[{ head: 'Month', cell: (r) => r.period_name }, { head: 'Salary date', cell: (r) => fdate(r.pay_date) }, { head: 'Employees', right: true, cell: (r) => r.employees }, { head: 'Net salaries', right: true, cell: (r) => pkr(r.payable) }, { head: 'Paid', right: true, cell: (r) => pkr(r.paid_amount) }, { head: 'Unpaid', right: true, cell: (r) => (Number(r.balance) ? pkr(r.balance) : '-') }, { head: 'Status', cell: (r) => (!Number(r.employees) ? <Badge tone="none">Empty</Badge> : Number(r.balance) ? <Badge value={Number(r.paid_amount) ? 'PARTIAL' : 'UNPAID'} /> : <Badge value="PAID" />) }]} />}
    {m === 'employee' && <AddEmployee onClose={() => setM('')} />}{m === 'advance' && <GiveAdvance onClose={() => setM('')} />}</>;
}
