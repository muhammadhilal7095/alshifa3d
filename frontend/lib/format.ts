export function pkr(v: unknown) {
  const n = Number(v ?? 0), a = Math.abs(n);
  return `${n < 0 ? '-' : ''}Rs. ${a.toLocaleString('en-PK', { minimumFractionDigits: Number.isInteger(a) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
export const compact = (v: unknown) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(v ?? 0));
export function fdate(v?: string | null) {
  if (!v) return '-';
  const d = v.length === 10 ? new Date(`${v}T00:00:00Z`) : new Date(v);
  // Joined with fixed spaces, so a date never breaks over two lines.
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: v.length === 10 ? 'UTC' : 'Asia/Karachi' }).replaceAll(' ', '\u00a0');
}
export const fdatetime = (v?: string | null) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' }) : '-');
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const SPECIAL: Record<string, string> = { EASYPAISA: 'Easypaisa', JAZZCASH: 'JazzCash', LAB: 'Laboratory', ISSUED: 'Unpaid', POSTED: 'Received', PENDING: 'Waiting approval' };
export const label = (s?: string | null) => (!s ? '-' : SPECIAL[s] ?? (s.charAt(0) + s.slice(1).toLowerCase()).replaceAll('_', ' '));
export const hhmm = (t?: string | null) => t?.slice(0, 5) ?? '';
const cents = (v: unknown) => Math.round(Number(v || 0) * 100);
/** On-screen preview only; the server calculates the real total. */
export const lineAmount = (qty: unknown, price: unknown, discount: unknown) => (Math.round((cents(qty) * cents(price)) / 100) - cents(discount)) / 100;
export const sum = (xs: unknown[]) => xs.reduce((s: number, x) => s + cents(x), 0) / 100;
