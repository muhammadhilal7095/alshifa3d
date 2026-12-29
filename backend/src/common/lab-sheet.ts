import { existsSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { Row } from '../database/db';
import { filePath } from './files';
import { EDGE, INK, MUTED, PAPER, SHADE } from './ink';
import { cents, pkr } from './money';
import { ARCH, DENTURE, Shape, TOOTH } from './sheet-art';

export interface SheetRow { date: string; case_number?: string | null; units?: string; particulars: string; teeth?: string | null; patient?: string; unit_price?: string; price?: string; received?: string; balance: string }
export interface Sheet {
  doctor: { id: string; name: string; code: string }; month: string; month_label: string; printed_on: string; first_invoice: string | null; last_invoice: string | null;
  opening_balance: string; total_work: string; total_received: string; closing_balance: string; rows: SheetRow[]; unbilled: { id: string; case_number: string }[];
}
const TITLE_FONT = path.resolve(__dirname, '../../../assets/anton.ttf');
const COLS: [string, number][] = [['DATE', 0.085], ['CASE\nNO', 0.09], ['UNITS', 0.06], ['PARTICULARS', 0.185], ['PATIENT NAME', 0.16], ['UNIT PRICE', 0.1], ['PER CASE\nPRICE', 0.105], ['RECEIVED', 0.1], ['TOTAL\nBALANCE', 0.115]];
// The chart as printed on the form: the patient's right side is on the left.
const CHART = [[[18, 17, 16, 15, 14, 13, 12, 11], [21, 22, 23, 24, 25, 26, 27, 28]], [[48, 47, 46, 45, 44, 43, 42, 41], [31, 32, 33, 34, 35, 36, 37, 38]]];
const VALID = new Set(CHART.flat(2));

/** Two-digit tooth numbers (11-48), or null when the text is a description such as "full upper". */
export function parseTeeth(s?: string | null): Set<number> | null {
  const parts = (s ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  return parts.length && parts.every((n) => VALID.has(n)) ? new Set(parts) : null;
}
const amt = (v?: string) => (v === undefined ? '' : pkr(v).replace('Rs. ', ''));
const dmy = (d: string) => d && `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

/** The empty form, for writing by hand. */
export const BLANK: Sheet = { doctor: { id: '', name: '', code: '' }, month: '', month_label: '', printed_on: '', first_invoice: null, last_invoice: null, opening_balance: '0', total_work: '0', total_received: '0', closing_balance: '0', rows: [], unbilled: [] };

export function renderSheet(s: Sheet, biz: Row): Promise<Buffer> {
  const blank = s === BLANK;
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: blank ? 'Blank monthly sheet' : `${s.doctor.name} ${s.month_label}` } });
  const L = 26, W = doc.page.width - 52, BOTTOM = doc.page.height - 28, H = 25;
  const xs = COLS.reduce<number[]>((a, [, w]) => [...a, a[a.length - 1] + w * W], [L]);
  const cw = (i: number) => xs[i + 1] - xs[i];
  let y = 0;
  doc.registerFont('title', TITLE_FONT);

  const cell = (t: string, i: number, h: number, o: { align?: 'left' | 'right' | 'center'; bold?: boolean; size?: number; color?: string } = {}) => {
    if (!t) return;
    let size = o.size ?? 8;
    doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica');
    const width = cw(i) - 6;
    while (size > 5 && (doc.fontSize(size).heightOfString(t, { width }) > h - 3 || t.split(/\s/).some((x) => doc.widthOfString(x) > width))) size -= 0.5;
    doc.fontSize(size).fillColor(o.color ?? INK).text(t, xs[i] + 3, y + (h - doc.heightOfString(t, { width })) / 2 + 0.5, { width, align: o.align, height: h, ellipsis: true });
  };
  const lines = (h: number, cols = true) => {
    doc.lineWidth(0.6).strokeColor(EDGE).moveTo(L, y + h).lineTo(L + W, y + h).stroke();
    for (const x of cols ? xs : [xs[0], xs[9]]) doc.moveTo(x, y).lineTo(x, y + h).stroke();
  };
  const field = (label: string, value: string, x: number, fy: number, w: number) => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(label, x, fy, { lineBreak: false });
    const lx = x + doc.widthOfString(label) + 2;
    doc.lineWidth(0.6).strokeColor(INK).moveTo(lx, fy + 10).lineTo(x + w, fy + 10).stroke();
    let size = 9; doc.font('Helvetica');
    while (size > 5.5 && doc.fontSize(size).widthOfString(value) > x + w - lx - 2) size -= 0.5;
    doc.fillColor(INK).text(value, lx + 2, fy + (9 - size) * 0.7, { lineBreak: false });
  };
  const art = (shapes: Shape[], x: number, ay: number, width: number) => {
    doc.save().translate(x, ay).scale(width / 100);
    for (const [d, fill, stroke, w] of shapes) { doc.path(d); if (stroke) doc.lineWidth(w).fillAndStroke(fill, stroke); else doc.fill(fill); }
    doc.restore();
  };
  const watermark = () => {
    const cx = doc.page.width / 2, cy = 500, R = 168, words = 'AL-SHIFA DENTAL LAB';
    doc.save().opacity(0.05).save().translate(cx - 108, cy - 112).scale(9).path(TOOTH).fill(INK).restore();
    doc.font('title').fontSize(34).fillColor(INK).strokeColor(INK);
    const gap = 5, total = [...words].reduce((n, ch) => n + doc.widthOfString(ch) + gap, -gap); let at = -total / 2;
    for (const ch of words) { // each letter takes its own width along the arc
      const w = doc.widthOfString(ch), deg = ((at + w / 2) / R) * (180 / Math.PI);
      doc.save().translate(cx, cy).rotate(deg).text(ch, -w / 2, -R - 24, { lineBreak: false }).restore(); at += w + gap;
    }
    for (let deg = -84; deg <= 84; deg += 12) doc.save().translate(cx, cy).rotate(deg).moveTo(0, -R - 44).lineTo(0, -R - 68).lineWidth(3.5).lineCap('round').stroke().restore();
    doc.restore().lineCap('butt');
  };
  const header = () => {
    watermark();
    doc.rect(0, 0, doc.page.width, 4).fill(INK);
    const logo = biz.logo_key && filePath(biz.logo_key);
    if (logo && existsSync(logo)) doc.image(logo, L, 20, { fit: [72, 50], align: 'center', valign: 'center' }); else art(DENTURE, L, 21, 72);
    const room = W - 82; let size = 34; doc.font('title');
    while (size > 12 && doc.fontSize(size).widthOfString(biz.lab_name) > room) size -= 0.5;
    doc.fillColor(INK).text(biz.lab_name, L + 82, 16 + (34 - size) * 0.75, { width: room + 2, align: 'center', lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(9).text(biz.lab_address ?? '', L + 82, 63, { width: room, align: 'center', height: 12, ellipsis: true });
    art(ARCH, L + W - 72, 66, 72);
    field('Customer Dr.', s.doctor.name, L, 84, 300);
    const fy = 107, gap = 6, w = [0.17, 0.2, 0.2, 0.18, 0.25].map((f) => f * W - gap);
    const vals: [string, string][] = [['Dr.Code:', s.doctor.code], ['InvoiceNo:', s.first_invoice ?? ''], ['InvoiceNo:', s.last_invoice ?? ''], ['Date:', dmy(s.printed_on)], ['Month:', s.month_label]];
    let x = L; vals.forEach(([l, val], i) => { field(l, val, x, fy, w[i]); x += w[i] + gap; });
    y = 126;
    doc.rect(L, y, W, 27).fill(SHADE);
    doc.lineWidth(0.6).strokeColor(EDGE).moveTo(L, y).lineTo(L + W, y).stroke();
    COLS.forEach(([t], i) => cell(t, i, 27, { align: 'center', bold: true }));
    lines(27); y += 27;
  };
  const chart = (teeth: Set<number>, cy: number) => {
    const step = (cw(3) - 6) / 16.6;
    CHART.forEach((jaw, r) => jaw.forEach((side, k) => side.forEach((n, i) => {
      const x = xs[3] + 3 + (k * 8.6 + i) * step, on = teeth.has(n), ty = cy + r * 8.5;
      if (on) doc.rect(x, ty - 0.4, step, 8).fill(INK);
      doc.font(on ? 'Helvetica-Bold' : 'Helvetica').fontSize(6.5).fillColor(on ? PAPER : MUTED).text(String(n % 10), x, ty + 0.9, { width: step, align: 'center', lineBreak: false });
    })));
    const mid = xs[3] + 3 + 8.3 * step;
    doc.lineWidth(0.5).strokeColor(EDGE).moveTo(mid, cy - 0.5).lineTo(mid, cy + 16.5).stroke().moveTo(xs[3] + 3, cy + 8).lineTo(xs[4] - 3, cy + 8).stroke();
  };
  const row = (r: SheetRow) => {
    const teeth = parseTeeth(r.teeth);
    const label = teeth || !r.teeth ? r.particulars : `${r.particulars} (${r.teeth})`;
    const h = teeth ? 32 : H;
    if (y + h > BOTTOM) { doc.addPage(); header(); }
    cell(dmy(r.date), 0, h, { align: 'center' }); cell(r.case_number ?? '', 1, h, { align: 'center', size: 7.5 }); cell(r.units ?? '', 2, h, { align: 'center' });
    if (teeth) { cell(label, 3, 13, { size: 7.5 }); chart(teeth, y + 13.5); } else cell(label, 3, h);
    cell(r.patient ?? '', 4, h); cell(amt(r.unit_price), 5, h, { align: 'right' }); cell(amt(r.price), 6, h, { align: 'right' }); cell(amt(r.received), 7, h, { align: 'right' }); cell(amt(r.balance), 8, h, { align: 'right', bold: true });
    lines(h); y += h;
  };
  header();
  if (cents(s.opening_balance)) row({ date: `${s.month}-01`, particulars: 'Previous balance', balance: s.opening_balance });
  s.rows.forEach(row);
  if (y + H * 2 > BOTTOM) { doc.addPage(); header(); }
  if (blank) { chart(new Set(), y + 4.5); lines(H); y += H; }
  while (y + H * 3 <= BOTTOM) { lines(H); y += H; } // empty lines, as on the paper form
  doc.rect(L, y, W, H).fill(SHADE);
  cell('TOTAL', 6, H, { align: 'center', bold: true, size: 9, color: INK }); if (!blank) { cell(amt(s.total_received), 7, H, { align: 'right', bold: true }); cell(amt(s.closing_balance), 8, H, { align: 'right', bold: true }); }
  lines(H); y += H;
  if (!blank) doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(`Previous balance ${amt(s.opening_balance)}     +  Work this month ${amt(s.total_work)}     -  Received ${amt(s.total_received)}     =  Balance ${pkr(s.closing_balance)}`, L + 6, y + 8, { width: W - 12, align: 'center' });
  lines(H, false);
  return new Promise((ok, no) => { const out: Buffer[] = []; doc.on('data', (d: Buffer) => out.push(d)); doc.on('end', () => ok(Buffer.concat(out))); doc.on('error', no); doc.end(); });
}
