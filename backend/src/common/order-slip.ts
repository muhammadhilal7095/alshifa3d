import { existsSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { Row } from '../database/db';
import { filePath } from './files';
import { EDGE, INK, LINE, MUTED, PAPER, SHADE } from './ink';
import { cents, pkr } from './money';
import { DENTURE } from './sheet-art';
import { ALL, JAWS, toothText } from './teeth';

// The layout and tooth outlines of the order form on screen (frontend/components/teeth.tsx), in black and white.
const SHAPE = {
  incisor: ['M8 14C8 8 10 2 12 2s4 6 4 12c2 6 2 14 1 17q-5 2-10 0C6 28 6 20 8 14Z', 'M7.4 16.5q4.6-3 9.2 0'], canine: ['M8 14C8 8 10 2 12 2s4 6 4 12c2 6 2 12 .5 14L12 33l-4.5-5C6 26 6 20 8 14Z', 'M7.4 16.5q4.6-3 9.2 0'],
  premolar: ['M7 15C7 8 9 2 12 2s5 6 5 13c3 5 3 12 1 16q-3 2-6-1-3 3-6 1C4 27 4 20 7 15Z', 'M6.2 17q5.8-3 11.6 0'], molar: ['M4 16C3 9 4 2 7 2s3 7 5 9c2-2 2-9 5-9s4 7 3 14c3 5 3 12 0 15q-4 2-8-1-4 3-8 1C1 28 1 21 4 16Z', 'M3.4 17.5q8.6-4 17.2 0'],
};
const shape = (n: number) => SHAPE[n % 10 < 3 ? 'incisor' : n % 10 === 3 ? 'canine' : n % 10 < 6 ? 'premolar' : 'molar'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d?: string | null) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? ''); return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '-'; };

/** The teeth named in an item: numbers, or a whole jaw written as words. */
export function chosenTeeth(s?: string | null): number[] {
  const t = (s ?? '').trim().toLowerCase();
  if (t === 'full mouth') return ALL;
  if (t === 'full upper' || t === 'full lower') return ALL.slice(t === 'full upper' ? 0 : 16, t === 'full upper' ? 16 : 32);
  const parts = t.split(/[\s,]+/).filter(Boolean).map(Number);
  return parts.every((n) => ALL.includes(n)) ? ALL.filter((n) => parts.includes(n)) : [];
}
/** How the price was worked out, in the words of the form. */
export function priceText(i: Row): string {
  const n = Number(i.units), teeth = /^full/i.test(i.tooth_number ?? '') ? 0 : chosenTeeth(i.tooth_number).length, less = cents(i.discount) > 0n ? `, less ${pkr(i.discount)}` : '';
  if (teeth > 1 && n === 1) return `${pkr(i.unit_price)} for the whole work${less}`;
  return `${n} ${teeth === n ? (n === 1 ? 'tooth' : 'teeth') : n === 1 ? 'piece' : 'pieces'} x ${pkr(i.unit_price)}${less}`;
}

/** One order on paper, laid out like the order form: who, when, each work with its teeth, the total. */
export function renderOrder(c: Row, biz: Row): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: `Order ${c.case_number}`, Author: biz.business_name } });
  doc.registerFont('title', path.resolve(__dirname, '../../../assets/anton.ttf'));
  const L = 40, W = doc.page.width - 80, R = L + W, bottom = doc.page.height - 50; let y = 0;
  const line = (t: string, x: number, top: number, w: number, o: { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center'; font?: string } = {}) => {
    let size = o.size ?? 9.5; doc.font(o.font ?? (o.bold ? 'Helvetica-Bold' : 'Helvetica'));
    while (size > 6 && doc.fontSize(size).widthOfString(t) > w) size -= 0.25;
    const tw = doc.fontSize(size).widthOfString(t); doc.fillColor(o.color ?? INK).text(t, o.align === 'right' ? x + w - tw : o.align === 'center' ? x + (w - tw) / 2 : x, top, { lineBreak: false });
  };
  const box = (x: number, top: number, w: number, h: number, fill?: string) => { doc.roundedRect(x, top, w, h, 6).lineWidth(0.8); if (fill) doc.fillAndStroke(fill, LINE); else doc.strokeColor(LINE).stroke(); };
  const need = (h: number) => { if (y + h <= bottom) return; doc.addPage(); line(`Order ${c.case_number}`, L, 30, W, { bold: true, color: INK }); line('continued', L, 30, W, { color: MUTED, align: 'right' }); y = 52; };

  const logo = biz.logo_key && filePath(biz.logo_key); let x = L;
  if (logo && existsSync(logo)) { doc.image(logo, L, 32, { fit: [64, 46], valign: 'center' }); x += 76; }
  else { doc.save().translate(L, 34).scale(0.62); for (const [d, fill, stroke, w] of DENTURE) { doc.path(d); if (stroke) doc.lineWidth(w).fillAndStroke(fill, stroke); else doc.fill(fill); } doc.restore(); x += 74; }
  const nameW = R - 150 - x, contacts = [biz.lab_address || biz.address, [biz.phone, biz.whatsapp && `WhatsApp ${biz.whatsapp}`].filter(Boolean).join('   ')].filter(Boolean) as string[];
  line(biz.lab_name || biz.business_name, x, contacts.length ? 28 : 40, nameW, { font: 'title', size: 21, color: INK });
  doc.y = 58; for (const t of contacts) doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(t, x, doc.y + 1, { width: nameW });
  line('ORDER', R - 140, 28, 140, { font: 'title', size: 21, align: 'right' }); line(c.case_number, R - 140, 57, 140, { bold: true, size: 11, color: INK, align: 'right' });
  y = Math.max(doc.y, 78) + 9; doc.moveTo(L, y).lineTo(R, y).lineWidth(1.6).strokeColor(INK).stroke(); y += 13;

  const half = (W - 12) / 2, field = (name: string, value: string, sub: string, px: number, fill?: string, alert?: boolean) => { line(name, px, y, half, { size: 8.5, color: MUTED }); box(px, y + 12, half, 27, fill); const sw = sub ? Math.min(half * 0.45, doc.font(alert ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).widthOfString(sub)) : 0; line(value, px + 10, y + 20.5, half - 24 - sw, { bold: true, size: 10.5 }); if (sub) line(sub, px + half - 10 - sw, y + 21.5, sw, { size: 8.5, bold: alert, color: alert ? INK : MUTED, align: 'right' }); };
  field('Doctor', c.doctor_name, c.clinic_name || c.doctor_code, L); field('Patient', c.patient_name, c.patient_phone || c.patient_code, L + half + 12); y += 47;
  field('Received', day(c.received_date), '', L); field('Delivery date', c.expected_delivery_date ? day(c.expected_delivery_date) : 'Not set', c.priority === 'URGENT' ? 'URGENT' : '', L + half + 12, undefined, true); y += 53;

  for (const [n, i] of (c.items as Row[]).entries()) {
    const on = chosenTeeth(i.tooth_number), chart = on.length > 0, H = 64, h = 32 + (chart ? H * 2 : 0) + 25;
    need(h + 10); box(L, y, W, h);
    doc.save().roundedRect(L, y, W, h, 6).clip().rect(L, y, W, 32).fill(SHADE).restore(); box(L, y, W, h);
    line(c.items.length > 1 ? `${n + 1}.  ${i.particulars}` : i.particulars, L + 12, y + 11, W * 0.5, { bold: true, size: 11.5 }); line(priceText(i), L + W * 0.5, y + 12, W * 0.5 - 12, { align: 'right', color: MUTED });
    if (chart) JAWS.forEach(([jaw, right, left], r) => [right, left].forEach((side, k) => {
      const qx = L + (k * W) / 2, qy = y + 32 + r * H, cw = (W / 2 - 16) / 8;
      line(`${jaw} ${k ? 'left' : 'right'}`, qx + 10, qy + 5, W / 2 - 20, { size: 7.5, color: MUTED, align: k ? 'right' : 'left' });
      side.forEach((t, m) => {
        const cx = qx + 8 + m * cw, sel = on.includes(t), [outline, neck] = shape(t);
        if (sel) doc.roundedRect(cx + 1, qy + 14, cw - 2, 46, 4).fill(SHADE);
        doc.save().translate(cx + cw / 2 - 10.2, r ? qy + 58 : qy + 16); doc.scale(0.85, r ? -0.85 : 0.85);
        doc.path(outline).lineWidth(1.2).lineJoin('round').fillAndStroke(sel ? INK : PAPER, sel ? INK : EDGE); doc.path(neck).lineWidth(0.9).strokeColor(sel ? PAPER : LINE).stroke(); doc.restore();
        line(String(t % 10), cx, r ? qy + 17.5 : qy + 48, cw, { size: 9.5, bold: sel, color: sel ? INK : MUTED, align: 'center' });
      });
    }));
    const by = y + h - 25; if (chart) { const mid = L + W / 2; doc.lineWidth(0.8).strokeColor(LINE).moveTo(mid, y + 32).lineTo(mid, by).moveTo(L, y + 32 + H).lineTo(R, y + 32 + H).moveTo(L, by).lineTo(R, by).stroke(); }
    line(i.tooth_number ? `Teeth: ${toothText(i.tooth_number)}` : 'No teeth chosen', L + 12, by + 8.5, W * 0.8 - 20, { bold: !!i.tooth_number, color: i.tooth_number ? INK : MUTED }); line(pkr(i.line_total), L + W * 0.8, by + 7.5, W * 0.2 - 12, { bold: true, size: 11, color: INK, align: 'right' });
    y += h + 10;
  }
  need(40); doc.roundedRect(L, y, W, 30, 6).lineWidth(1.4).strokeColor(INK).stroke(); line('Order total', L + 12, y + 10.5, 200, { bold: true, size: 11 }); line(pkr(c.total), L + 200, y + 9, W - 212, { bold: true, size: 13, color: INK, align: 'right' }); y += 42;
  if (c.bill) { // the last columns of the paper sheet
    need(48); const cw = W / 4; box(L, y, W, 36);
    [['Invoice no', c.bill.numbers], ['Invoice total', pkr(c.bill.total)], ['Received', pkr(c.bill.received)], ['Balance of this order', pkr(c.bill.balance)]].forEach(([t, val], n) => { const cx = L + n * cw; if (n) doc.moveTo(cx, y).lineTo(cx, y + 36).lineWidth(0.8).strokeColor(LINE).stroke(); line(t, cx + 10, y + 6, cw - 20, { size: 8, color: MUTED }); line(val, cx + 10, y + 18.5, cw - 20, { bold: true, size: 10.5 }); });
    y += 48;
  }
  const notes = c.instructions || ''; doc.font('Helvetica').fontSize(9.5);
  const nh = Math.max(44, Math.min(bottom - 140, doc.heightOfString(notes, { width: W - 24 }) + 16)); need(nh + 14);
  line('Shade and instructions', L, y, W, { size: 8.5, color: MUTED }); box(L, y + 12, W, nh); if (notes) doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(notes, L + 12, y + 20, { width: W - 24, height: nh - 10, ellipsis: true }); y += nh + 22;

  need(52); const sy = bottom - 22; [['Doctor’s signature', L], [biz.signature_label, R - 170]].forEach(([t, sx]) => { doc.moveTo(sx, sy).lineTo(sx + 170, sy).lineWidth(0.8).strokeColor(MUTED).stroke(); line(t, sx, sy + 5, 170, { size: 8.5, color: MUTED, align: 'center' }); });
  const pages = doc.bufferedPageRange().count;
  for (let p = 0; p < pages; p++) { doc.switchToPage(p); doc.page.margins.bottom = 0; doc.rect(0, 0, doc.page.width, 4).fill(INK); if (pages > 1) line(`Page ${p + 1} of ${pages}`, L, doc.page.height - 26, W, { size: 8, color: MUTED, align: 'right' }); }
  return new Promise((ok, no) => { const out: Buffer[] = []; doc.on('data', (d: Buffer) => out.push(d)); doc.on('end', () => ok(Buffer.concat(out))); doc.on('error', no); doc.end(); });
}
