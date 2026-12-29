import { UnprocessableEntityException } from '@nestjs/common';

/** Money is handled as whole paisa in BigInt; it enters and leaves as a decimal string. */
export function cents(v: string | number | null | undefined): bigint {
  if (v === null || v === undefined || v === '') return 0n;
  const m = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(v));
  if (!m) throw new UnprocessableEntityException(`Invalid amount: ${v}`);
  const n = BigInt(m[2]) * 100n + BigInt((m[3] ?? '').padEnd(2, '0') || '0');
  return m[1] ? -n : n;
}
export function money(c: bigint): string {
  const a = c < 0n ? -c : c;
  return `${c < 0n ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}
export function pkr(v: string | number | null | undefined): string {
  const s = money(cents(v ?? 0));
  const [i, f] = s.replace('-', '').split('.');
  return `${s.startsWith('-') ? '-' : ''}Rs. ${i.replace(/\B(?=(\d{3})+$)/g, ',')}${f === '00' ? '' : `.${f}`}`;
}
/** quantity (2dp) x price (2dp), rounded half-up to the paisa, less a line discount. */
export function lineTotal(qty: string, price: string, discount: string): bigint {
  const total = (cents(qty) * cents(price) + 50n) / 100n - cents(discount);
  if (total < 0n) throw new UnprocessableEntityException('Line discount is larger than the line amount');
  return total;
}
export const minBig = (a: bigint, b: bigint) => (a < b ? a : b);
/** BANK_TRANSFER -> Bank transfer, for printed documents. */
export const words = (code: string) => { const s = code.replaceAll('_', ' ').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const spell = (n: number): string => n < 20 ? ONES[n] : n < 100 ? [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join('-')
  : ([[10_000_000, 'crore'], [100_000, 'lakh'], [1000, 'thousand'], [100, 'hundred']] as const).filter(([size]) => n >= size).slice(0, 1).map(([size, word]) => [spell(Math.floor(n / size)), word, size === 100 && n % size ? 'and' : '', spell(n % size)].filter(Boolean).join(' '))[0];
/** 1250000.50 as "Rupees twelve lakh fifty thousand and fifty paisa only". */
export function inWords(amount: string) {
  const c = cents(amount), paisa = Number(c % 100n);
  return `Rupees ${spell(Number(c / 100n)) || 'zero'}${paisa ? ` and ${spell(paisa)} paisa` : ''} only`;
}
