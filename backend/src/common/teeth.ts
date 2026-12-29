/** Teeth are stored by their two-digit number (the first digit is the side) and shown as the side and 1 to 8, as on the paper form. The web app keeps a copy in components/teeth.tsx. */
export const JAWS: [string, number[], number[]][] = [['Upper', [18, 17, 16, 15, 14, 13, 12, 11], [21, 22, 23, 24, 25, 26, 27, 28]], ['Lower', [48, 47, 46, 45, 44, 43, 42, 41], [31, 32, 33, 34, 35, 36, 37, 38]]];
const SIDES = JAWS.flatMap(([jaw, right, left]): [string, number[]][] => [[`${jaw} right`, right], [`${jaw} left`, left]]);
export const ALL = SIDES.flatMap(([, s]) => s);

/** "11, 44, 42" as "Upper right 1 · Lower right 4, 2". Words such as "Full upper" stay as they are. */
export function toothText(s?: string | null): string {
  const parts = (s ?? '').split(',').map((x) => x.trim()).filter(Boolean), known = (x: string) => ALL.includes(Number(x)), on = parts.filter(known).map(Number);
  return [...parts.filter((x) => !known(x)), ...SIDES.map(([name, side]) => { const t = side.filter((n) => on.includes(n)); return t.length === 8 ? `${name} 1 to 8` : t.length ? `${name} ${t.map((n) => n % 10).join(', ')}` : ''; }).filter(Boolean)].join(' · ');
}
/** Adds the teeth to the text of an invoice line, once. */
export const nameTeeth = (text: string, tooth?: string | null) => (tooth ? `${plainText(text, tooth)} (${toothText(tooth)})` : text);
/** The text without its teeth, also as older invoices wrote them. */
export const plainText = (text: string, tooth?: string | null) => (tooth ? text.replace(` (${toothText(tooth)})`, '').replace(` (tooth ${tooth})`, '') : text);
