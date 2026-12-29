'use client';
import { useParams } from 'next/navigation';
import { MonthSheet } from '@/components/salary';
import { Loading, Note, PageHeader } from '@/components/ui';
import { Row, useGet } from '@/lib/api';
import { fdate } from '@/lib/format';
export default function Period() {
  const { id } = useParams<{ id: string }>(), { data: p, error } = useGet<Row>(`/payroll/periods/${id}`);
  if (error) return <Note>{error.message}</Note>; if (!p) return <Loading />;
  return <><PageHeader title={`${p.period_name} salaries`} sub={`${fdate(p.start_date)} to ${fdate(p.end_date)}`} /><MonthSheet p={p} leave="/payroll?tab=all" /></>;
}
