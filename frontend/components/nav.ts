import { Banknote, BarChart3, CalendarDays, ClipboardList, FileText, FlaskConical, HandCoins, LayoutDashboard, LucideIcon, Receipt, Settings, Stethoscope, UserRound, Users, Wallet } from 'lucide-react';
export type Item = [href: string, text: string, icon: LucideIcon, permissions: string[]];
export const NAV: [string, Item[]][] = [
  ['', [['/dashboard', 'Dashboard', LayoutDashboard, ['dashboard.view']]]],
  ['Daily work', [['/expenses', 'Daily expenses', Banknote, ['expenses.view']]]],
  ['People', [['/doctors', 'Doctors', UserRound, ['doctors.view']], ['/patients', 'Patients', Users, ['patients.view']]]],
  ['Money', [['/payroll', 'Salaries', Wallet, ['salary.view']]]],
  ['Manage', [['/reports', 'Reports', BarChart3, ['reports.financial', 'reports.operational', 'salary.view']], ['/settings', 'Settings', Settings, ['settings.manage', 'users.manage', 'roles.manage', 'services.view', 'audit.view']]]],
];
/** Taken out of the menu at the clinic's request. The pages still open from the dashboard, a doctor or a patient. To bring one back, move it into NAV. */
const OFF_MENU: [string, Item[]][] = [
  ['Daily work', [
    ['/pos', 'New invoice', Receipt, ['invoices.create']],
    ['/laboratory', 'Laboratory cases', FlaskConical, ['cases.view']],
    ['/monthly-sheet', 'Monthly doctor sheet', ClipboardList, ['ledgers.view']],
    ['/clinic', 'Clinic treatments', Stethoscope, ['treatments.view']],
    ['/appointments', 'Appointments', CalendarDays, ['appointments.view']]]],
  ['Money', [['/invoices', 'Invoices', FileText, ['invoices.view']], ['/payments', 'Payments', HandCoins, ['payments.view']]]],
];
export const isAt = (path: string, href: string) => path === href || path.startsWith(`${href}/`);
/** The menu entry a page belongs to, with the name of its group. */
export function placeOf(path: string) {
  for (const [group, items] of NAV) for (const item of items) if (isAt(path, item[0])) return { group, href: item[0], text: item[1], icon: item[2], listed: true };
  for (const [group, items] of OFF_MENU) for (const item of items) if (isAt(path, item[0])) return { group, href: item[0], text: item[1], icon: item[2], listed: false };
}
