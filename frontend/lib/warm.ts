import { mutate } from 'swr';
import { load } from './api';
import { today } from './format';

/** What each menu page asks for first. Fetched ahead, so that a click shows the page at once. The page itself still asks again for the newest figures. */
const FIRST: Record<string, () => [path: string, permission: string][]> = {
  '/dashboard': () => [['/reports/dashboard', 'dashboard.view']],
  '/expenses': () => { const t = today(), m = t.slice(0, 7); return [['/payments/methods', 'expenses.view'], ['/expense-categories', 'expenses.view'], [`/expenses?from=${t}&to=${t}&limit=100`, 'expenses.view'], [`/expenses/daily?month=${m}`, 'expenses.view'], [`/expenses/by-category?month=${m}`, 'expenses.view']]; },
  '/doctors': () => [['/doctors?page=1&limit=20', 'doctors.view']],
  '/patients': () => [['/patients?page=1&limit=20', 'patients.view']],
  '/payroll': () => [[`/payroll/month?month=${today().slice(0, 7)}`, 'salary.view'], ['/payments/methods', 'salary.view']],
  '/reports': () => { const t = today(), [y, m] = t.split('-').map(Number); return [[`/reports/full?from=${t.slice(0, 7)}-01&to=${new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)}`, 'reports.financial']]; },
  '/settings': () => [['/services?page=1&limit=20', 'services.view']],
};
const fetched = new Map<string, number>();
/** Fetches the first data of a page, unless that was done in the last seconds. A failure is left for the page to show. */
export async function warm(href: string, permissions: string[], seconds = 15) {
  await Promise.all((FIRST[href]?.() ?? []).map(async ([path, permission]) => {
    if (!permissions.includes(permission) || Date.now() - (fetched.get(path) ?? 0) < seconds * 1000) return;
    fetched.set(path, Date.now());
    try { const data = await load(path); await mutate(path, data, { revalidate: false }); } catch { fetched.delete(path); }
  }));
}
/** All menu pages, one after the other, so the page on screen is not slowed down. */
export async function warmAll(hrefs: string[], permissions: string[]) { for (const h of hrefs) await warm(h, permissions, 60); }
