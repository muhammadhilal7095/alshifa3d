'use client';
import { Fragment } from 'react';
import { Button } from './ui';

// Laid out as on the paper form: the patient's right side is on the left.
const JAWS = [['Upper', [18, 17, 16, 15, 14, 13, 12, 11], [21, 22, 23, 24, 25, 26, 27, 28]], ['Lower', [48, 47, 46, 45, 44, 43, 42, 41], [31, 32, 33, 34, 35, 36, 37, 38]]] as const;
const ORDER: number[] = JAWS.flatMap(([, a, b]) => [...a, ...b]);

const numbers = (s?: string | null) => (s ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
/** How many teeth the text names so far, also while a number is still being typed. */
export const countTeeth = (s?: string | null) => new Set(numbers(s).filter((n) => ORDER.includes(n))).size;
/** Chosen tooth numbers, or none when the text is a description such as "full upper". */
export function teethOf(s?: string | null): number[] {
  const parts = numbers(s);
  return parts.every((n) => ORDER.includes(n)) ? ORDER.filter((n) => parts.includes(n)) : [];
}
const SIDES = JAWS.flatMap(([jaw, right, left]): [string, readonly number[]][] => [[`${jaw} right`, right], [`${jaw} left`, left]]);
/** Teeth are stored by their two-digit number (the first digit is the side) and shown as the side and 1 to 8: "11, 44, 42" is "Upper right 1 · Lower right 4, 2". The server keeps a copy in common/teeth.ts. */
export function toothText(s?: string | null): string {
  const parts = (s ?? '').split(',').map((x) => x.trim()).filter(Boolean), known = (x: string) => ORDER.includes(Number(x)), on = parts.filter(known).map(Number);
  return [...parts.filter((x) => !known(x)), ...SIDES.map(([name, side]) => { const t = side.filter((n) => on.includes(n)); return t.length === 8 ? `${name} 1 to 8` : t.length ? `${name} ${t.map((n) => n % 10).join(', ')}` : ''; }).filter(Boolean)].join(' · ');
}
/** An invoice line's text without the teeth the server adds to it, also as older invoices wrote them. */
export const plainText = (text: string, tooth?: string | null) => (tooth ? text.replace(` (${toothText(tooth)})`, '').replace(` (tooth ${tooth})`, '') : text);
/** A whole denture is one piece of work, so it is written as words and not as sixteen teeth. */
export const FULL = ['Full upper', 'Full lower', 'Full mouth'];
const fullOf = (s?: string | null) => FULL.find((x) => x.toLowerCase() === s?.trim().toLowerCase());
// Tooth outlines and necks, drawn as upper teeth with the root on top; lower teeth are turned over. The printed order (backend/src/common/order-slip.ts) keeps a copy.
const SHAPE = {
  incisor: ['M8 14C8 8 10 2 12 2s4 6 4 12c2 6 2 14 1 17q-5 2-10 0C6 28 6 20 8 14Z', 'M7.4 16.5q4.6-3 9.2 0'], canine: ['M8 14C8 8 10 2 12 2s4 6 4 12c2 6 2 12 .5 14L12 33l-4.5-5C6 26 6 20 8 14Z', 'M7.4 16.5q4.6-3 9.2 0'],
  premolar: ['M7 15C7 8 9 2 12 2s5 6 5 13c3 5 3 12 1 16q-3 2-6-1-3 3-6 1C4 27 4 20 7 15Z', 'M6.2 17q5.8-3 11.6 0'], molar: ['M4 16C3 9 4 2 7 2s3 7 5 9c2-2 2-9 5-9s4 7 3 14c3 5 3 12 0 15q-4 2-8-1-4 3-8 1C1 28 1 21 4 16Z', 'M3.4 17.5q8.6-4 17.2 0'],
};
const shape = (n: number) => SHAPE[n % 10 < 3 ? 'incisor' : n % 10 === 3 ? 'canine' : n % 10 < 6 ? 'premolar' : 'molar'];

/** With onChange: a picture of the teeth to click. Without: the small chart printed on the monthly sheet. */
export function ToothChart({ value, onChange, name = '' }: { value?: string | null; onChange?: (v: string) => void; name?: string }) {
  const on = teethOf(value), full = fullOf(value);
  if (!onChange) return <div className="w-[176px]" role="group" aria-label={`Teeth ${toothText(value)}`}>
    {JAWS.map(([jaw, right, left], r) => <div key={jaw} className={`grid grid-cols-[repeat(8,minmax(0,1fr))_5px_repeat(8,minmax(0,1fr))] ${r ? '' : 'border-b border-[#8a8a8a]'}`}>
      {[right, left].map((side, k) => <Fragment key={k}>{k === 1 && <span aria-hidden className="mx-auto w-px bg-[#8a8a8a]" />}{side.map((n) => <span key={n} aria-hidden className={`num flex h-[17px] min-w-0 items-center justify-center rounded text-[11px] ${on.includes(n) ? 'bg-brand font-semibold text-white' : 'text-muted'}`}>{n % 10}</span>)}</Fragment>)}</div>)}
  </div>;
  const toggle = (n: number) => onChange(ORDER.filter((x) => (x === n ? !on.includes(n) : on.includes(x))).join(', '));
  return <div className="@container" role="group" aria-label={`Tooth chart${name}`}>
    <div className="grid overflow-hidden rounded-xl border border-line bg-surface @md:grid-cols-2">{JAWS.map(([jaw, right, left], r) => [right, left].map((side, k) => { const whole = full === 'Full mouth' || full === `Full ${jaw.toLowerCase()}`; return <div key={jaw + k} className={`min-w-0 border-line px-2 pb-2 pt-1.5 ${r || k ? 'border-t' : ''} ${k ? '@md:border-l' : ''} ${r ? '' : '@md:border-t-0'}`}>
      <div className={`px-1 text-xs text-muted ${k ? '@md:text-right' : ''}`}>{jaw} {k ? 'left' : 'right'}</div>
      <div className="grid grid-cols-8">{side.map((n) => { const sel = whole || on.includes(n), [outline, neck] = shape(n); return <button key={n} type="button" title={toothText(String(n))} aria-label={`${toothText(String(n))}${name}`} aria-pressed={sel} onClick={() => toggle(n)} className={`flex min-w-0 items-center gap-0.5 rounded-lg py-1.5 ${r ? 'flex-col-reverse' : 'flex-col'} ${sel ? 'bg-brand-soft' : 'hover:bg-canvas'}`}>
        <svg aria-hidden viewBox="0 0 24 34" className={`h-10 w-full max-w-8 ${r ? '-scale-y-100' : ''}`}><path d={outline} strokeWidth="1.2" strokeLinejoin="round" className={sel ? 'fill-brand stroke-brand' : 'fill-white stroke-[#8fa3a7]'} /><path d={neck} fill="none" strokeWidth="0.9" className={sel ? 'stroke-white' : 'stroke-line'} /></svg>
        <span className={`num text-sm leading-4 ${sel ? 'font-bold text-brand' : 'text-muted'}`}>{n % 10}</span></button>; })}</div></div>; }))}</div>
  </div>;
}
/** The teeth to click, with whole dentures as one button. */
export function TeethPicker({ value, onChange, name = '' }: { value?: string | null; onChange: (v: string) => void; name?: string }) {
  const n = countTeeth(value);
  return <div className="space-y-2"><ToothChart value={value} onChange={onChange} name={name} />
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><p aria-live="polite" className="min-h-6 min-w-0 break-words">{value ? <>{n > 0 && <span className="text-muted">{n} {n === 1 ? 'tooth' : 'teeth'}: </span>}<b className="num font-semibold">{toothText(value)}</b><Button small variant="ghost" className="ml-1" onClick={() => onChange('')}>Clear</Button></> : <span className="text-muted">Click each tooth, or choose a full denture.</span>}</p>
      <div className="flex divide-x divide-line overflow-hidden rounded-lg border border-line" role="group" aria-label="Full denture">{FULL.map((x) => <button key={x} type="button" aria-pressed={value === x} onClick={() => onChange(value === x ? '' : x)} className={`min-h-9 px-3 text-[13px] font-medium ${value === x ? 'bg-brand-soft text-brand' : 'bg-surface text-muted hover:bg-canvas'}`}>{x}</button>)}</div></div></div>;
}
