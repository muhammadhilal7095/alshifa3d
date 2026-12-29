'use client';
import { CalendarDays, Coins, FlaskConical, UserPlus, UserRound, Users, Wallet } from 'lucide-react';
import { useGet } from '@/lib/api';
import { pkr } from '@/lib/format';
import { useMe } from '@/lib/me';
import { Stat, Stats } from './ui';

/** The same figures as the dashboard; nothing is shown to a person who may not open it. */
const useFigures = () => { const { can } = useMe(); return useGet(can('dashboard.view') ? '/reports/dashboard' : null).data; };
export function DoctorFigures() {
  const d = useFigures(); if (!d) return null;
  const c = d.counts, f = d.financial;
  return <Stats className={`mb-5 grid-cols-2 ${f ? 'lg:grid-cols-4' : ''}`}><Stat icon={UserRound} name="Active doctors" value={c.doctors} sub="Sending work or treating" /><Stat icon={FlaskConical} name="Orders this month" value={c.cases_month} sub={`${c.cases} in total`} />
    {f && <><Stat icon={Wallet} name="Doctors owe you" value={pkr(f.lab_owed)} tone={Number(f.lab_owed) > 0 ? 'bad' : undefined} sub="Laboratory invoices not yet paid" /><Stat icon={Coins} name="Laboratory work billed" value={pkr(d.charts.revenue.at(-1)?.lab)} sub="This month" /></>}</Stats>;
}
export function PatientFigures() {
  const d = useFigures(); if (!d) return null;
  const c = d.counts, f = d.financial, owed = f && Number(f.outstanding) - Number(f.lab_owed);
  return <Stats className={`mb-5 grid-cols-2 ${f ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}><Stat icon={Users} name="Active patients" value={c.patients} sub="On your register" /><Stat icon={UserPlus} name="New this month" value={c.patients_month} sub="Registered since the 1st" /><Stat icon={CalendarDays} name="Appointments today" value={c.appointments_today} sub="Not counting cancelled ones" />
    {f && <Stat icon={Wallet} name="Patients owe you" value={pkr(owed)} tone={owed > 0 ? 'bad' : undefined} sub="Clinic invoices not yet paid" />}</Stats>;
}
