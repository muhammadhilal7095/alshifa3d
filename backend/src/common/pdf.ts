import { StreamableFile } from '@nestjs/common';
import { existsSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { Q, Row } from '../database/db';
import type { Actor } from './auth';
import { filePath } from './files';
import { EDGE, INK, LINE, MUTED, PAPER, SHADE } from './ink';
import { DENTURE, TOOTH } from './sheet-art';

type Doc = PDFKit.PDFDocument;
export interface Column { label: string; width: number; align?: 'left' | 'right'; key: string }
export interface PdfSpec {
  type: string; recordId?: string | null; number?: string;
  title: string;
  stamp?: string;
  lab?: boolean; // the laboratory's letterhead instead of the clinic's
  party?: { label: string; name: string; lines: string[] }; // A4 shows this in place of `left`
  numbered?: boolean; words?: string;
  left?: [string, unknown][];
  right?: [string, unknown][];
  columns?: Column[]; // widths are fractions of the page
  rows?: Row[];
  totals?: [string, string, boolean?][];
  sections?: { title: string; columns: Column[]; rows: Row[]; note?: string | null }[]; // several tables under each other
  file?: string; // file name without .pdf
  notes?: string | null;
  signatures?: string[];
}
const TITLE_FONT = path.resolve(__dirname, '../../../assets/anton.ttf');

function toBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const out: Buffer[] = [];
    doc.on('data', (d: Buffer) => out.push(d)); doc.on('end', () => resolve(Buffer.concat(out))); doc.on('error', reject);
    doc.end();
  });
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const show = (x: unknown) => { if (x === null || x === undefined || x === '') return '-'; const t = String(x), d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t); return d ? `${d[3]} ${MONTHS[Number(d[2]) - 1]} ${d[1]}` : t; };

/** A long print lets other people's work through now and then. */
const breathe = () => new Promise<void>((go) => { setImmediate(go); });

/** One file holding each document in turn, every one starting on its own page. */
async function a4(specs: PdfSpec[], biz: Row): Promise<Buffer> {
  const [s] = specs;
  const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: specs.length > 1 ? `${specs.length} documents` : `${s.title} ${s.number ?? ''}`.trim(), Author: biz.business_name } });
  for (const [i, x] of specs.entries()) { if (i) { doc.addPage(); await breathe(); } await drawA4(doc, { ...x, signatures: x.signatures?.map((l) => (l === '@authorized' ? biz.signature_label : l)) }, biz); }
  return toBuffer(doc);
}
async function drawA4(doc: Doc, s: PdfSpec, biz: Row) {
  const first = doc.bufferedPageRange().count - 1, L = 42, W = doc.page.width - 84, R = L + W, PAD = 8, bottom = doc.page.height - 58;
  let y = 0;
  /** One line of text that shrinks to fit, centred on a row of height h. Every amount uses the same right edge. */
  const line = (t: string, x: number, top: number, w: number, h: number, o: { align?: 'left' | 'right' | 'center'; size?: number; bold?: boolean; color?: string; font?: string } = {}) => {
    let size = o.size ?? 9; doc.font(o.font ?? (o.bold ? 'Helvetica-Bold' : 'Helvetica'));
    while (size > 6 && doc.fontSize(size).widthOfString(t) > w) size -= 0.25;
    const tw = doc.fontSize(size).widthOfString(t), at = o.align === 'right' ? x + w - tw : o.align === 'center' ? x + (w - tw) / 2 : x;
    doc.fillColor(o.color ?? INK).text(t, at, top + (h - doc.currentLineHeight()) / 2 + 0.6, { lineBreak: false });
  };
  /** The size at which the longest word fits, so a word is never cut in two. */
  const fit = (t: string, w: number, font: string) => { let size = 9; doc.font(font); const long = t.split(/\s+/); while (size > 6 && long.some((x) => doc.fontSize(size).widthOfString(x) > w)) size -= 0.25; doc.fontSize(size); return size; };
  const rule = (x1: number, y1: number, x2: number, y2: number, color = LINE, w = 0.6) => doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(w).strokeColor(color).stroke();
  const page = () => {
    doc.rect(0, 0, doc.page.width, 4).fill(INK);
    doc.save().opacity(0.03).translate(doc.page.width / 2 - 156, 300).scale(13).path(TOOTH).fill(INK).restore();
  };
  const next = () => { doc.addPage(); page(); line(`${s.title} ${s.number ?? ''}`.trim(), L, 24, W, 16, { bold: true, color: INK }); line('continued', L, 24, W, 16, { align: 'right', color: MUTED }); y = 48; };
  const need = (h: number) => { if (y + h > bottom) next(); };

  // Letterhead
  doc.registerFont('title', TITLE_FONT); page();
  const name = (s.lab && biz.lab_name) || biz.business_name, titleW = s.lab ? 140 : 170, logo = biz.logo_key && filePath(biz.logo_key);
  let x = L;
  if (logo && existsSync(logo)) { doc.image(logo, L, 30, { fit: [66, 50], valign: 'center' }); x += 78; }
  else if (s.lab) { doc.save().translate(L, 33).scale(0.66); for (const [d, fill, stroke, w] of DENTURE) { doc.path(d); if (stroke) doc.lineWidth(w).fillAndStroke(fill, stroke); else doc.fill(fill); } doc.restore(); x += 78; }
  else { doc.roundedRect(L, 31, 46, 46, 9).fill(INK); doc.save().translate(L + 5, 36).scale(1.5).path(TOOTH).fill(PAPER).restore(); x += 58; }
  const nameW = R - titleW - x - 10, contacts = [s.lab ? biz.lab_address || biz.address : biz.address, [biz.phone, biz.whatsapp && `WhatsApp ${biz.whatsapp}`].filter(Boolean).join('   '), [biz.email, biz.website].filter(Boolean).join('   ')].filter(Boolean) as string[];
  line(name, x, contacts.length ? 27 : 38, nameW, 30, { font: 'title', size: 23, color: INK });
  doc.y = 60;
  for (const t of contacts) doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(t, x, doc.y + 1, { width: nameW });
  const letterBottom = Math.max(doc.y, 80);
  line(s.title.toUpperCase(), R - titleW, 27, titleW, 30, { font: 'title', size: 23, align: 'right' });
  if (s.number) line(s.number, R - titleW, 58, titleW, 14, { align: 'right', size: 11, bold: true, color: INK });
  y = letterBottom + 9; rule(L, y, R, y, INK, 1.6); y += 14;

  // Who it is for, and the facts about it
  const half = (W - 14) / 2, facts = (items: [string, unknown][], px: number, top: number) => {
    let py = top;
    for (const [k, val] of items) {
      const t = show(val), h = Math.max(17, doc.font('Helvetica-Bold').fontSize(9).heightOfString(t, { width: half - 100 - PAD * 2 }) + 6);
      doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(k, px + PAD + 2, py + 4, { lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(t, px + 100 + PAD, py + 4, { width: half - 100 - PAD * 2, align: 'right' });
      py += h;
    }
    return py;
  };
  const right = [...(s.right ?? [])], settled = s.stamp === 'PAID';
  const top = y, stampH = s.stamp ? 24 : 0;
  // Both boxes are as tall as the longer one.
  const factsH = (items: [string, unknown][]) => items.reduce((n, [, val]) => n + Math.max(17, doc.font('Helvetica-Bold').fontSize(9).heightOfString(show(val), { width: half - 100 - PAD * 2 }) + 6), 0);
  let leftH = 0;
  if (s.party) { doc.font('Helvetica-Bold').fontSize(13); leftH = 24 + doc.heightOfString(s.party.name, { width: half - 24 }) + 3; doc.font('Helvetica').fontSize(9); for (const t of s.party.lines) leftH += doc.heightOfString(t, { width: half - 24 }) + 3; leftH += 6; } else leftH = factsH(s.left ?? []) + 10;
  const boxH = Math.max(leftH, factsH(right) + stampH + 10);
  doc.roundedRect(L, top, half, boxH, 5).lineWidth(0.8).strokeColor(EDGE).stroke(); doc.roundedRect(L + half + 14, top, half, boxH, 5).lineWidth(0.8).strokeColor(EDGE).stroke();
  if (s.party) {
    doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text(s.party.label, L + 12, top + 10, { lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(s.party.name, L + 12, top + 23, { width: half - 24 });
    doc.font('Helvetica').fontSize(9).fillColor(MUTED); for (const t of s.party.lines) doc.text(t, L + 12, doc.y + 3, { width: half - 24 });
  } else facts(s.left ?? [], L, top + 5);
  const after = facts(right, L + half + 14, top + 5);
  if (s.stamp) { const bw = half - PAD * 2; doc.roundedRect(L + half + 14 + PAD, top + boxH - 25, bw, 18, 4).lineWidth(1).fillAndStroke(settled ? INK : PAPER, INK); line(s.stamp, L + half + 14 + PAD, top + boxH - 25, bw, 18, { bold: true, align: 'center', color: settled ? PAPER : INK }); }
  y = Math.max(top + boxH, after) + 16;

  // Ruled tables
  const table = async (columns: Column[], rows: Row[]) => {
    const no = s.numbered ? 26 : 0, cols = [...(no ? [{ label: 'No.', key: '#', w: no, align: 'center' as const }] : []), ...columns.map((c) => ({ ...c, w: c.width * (W - no) }))];
    let from = y;
    const head = () => { from = y; doc.rect(L, y, W, 23).lineWidth(0.8).fillAndStroke(SHADE, EDGE); let cx = L; for (const c of cols) { line(c.label, cx + (c.key === '#' ? 2 : PAD - 2), y, c.w - (c.key === '#' ? 4 : 2 * PAD - 4), 23, { bold: true, size: 8.5, align: c.align }); cx += c.w; } y += 23; };
    const frame = () => { let cx = L; for (const c of cols) { rule(cx, from, cx, y, EDGE); cx += c.w; } rule(R, from, R, y, EDGE); rule(L, y, R, y, EDGE); };
    head();
    for (const [n, r] of rows.entries()) {
      if (n && n % 60 === 0) await breathe();
      doc.font('Helvetica').fontSize(9);
      const strong = !!r.strong, value = (k: string) => (strong && !r[k] ? '' : show(r[k])), font = strong ? 'Helvetica-Bold' : 'Helvetica';
      doc.font(font).fontSize(9);
      const h = Math.max(22, ...cols.filter((c) => c.align !== 'right' && c.key !== '#').map((c) => doc.heightOfString(value(c.key), { width: c.w - 2 * PAD + 4 }) + 11));
      if (y + h > bottom) { frame(); next(); head(); }
      if (strong) doc.rect(L, y, W, h).fill(SHADE);
      let cx = L;
      for (const c of cols) {
        const t = c.key === '#' ? String(n + 1) : value(c.key), w = c.w - 2 * PAD + 4;
        const size = fit(t, w, font), th = doc.heightOfString(t, { width: w }), single = c.align === 'right' || c.align === 'center' || th < 14 || /^\d{2} \w{3} \d{4}$/.test(t);
        if (single) line(t, cx + (c.key === '#' ? 2 : PAD - 2), y, c.key === '#' ? c.w - 4 : w, h, { align: c.align, bold: strong, color: c.key === '#' ? MUTED : INK });
        else doc.font(font).fontSize(size).fillColor(INK).text(t, cx + PAD - 2, y + (h - th) / 2 + 0.6, { width: w });
        cx += c.w;
      }
      y += h; rule(L, y, R, y);
    }
    if (!rows.length) { line('No records for this selection.', L + PAD, y, W - 2 * PAD, 26, { color: MUTED }); y += 26; }
    frame(); y += 12;
  };
  if (s.columns) await table(s.columns, s.rows ?? []);
  for (const part of s.sections ?? []) {
    const noteH = part.note ? doc.font('Helvetica').fontSize(8.5).heightOfString(part.note, { width: W }) + 5 : 0;
    need(22 + noteH + 23 + 22); line(part.title, L, y, W, 18, { bold: true, size: 12 }); y += 21;
    if (part.note) { doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(part.note, L, y, { width: W }); y += noteH; }
    await table(part.columns, part.rows); y += 6;
  }

  // Totals on the right, words and notes on the left
  const totals = s.totals ?? [], strongest = totals.map((t) => !!t[2]).lastIndexOf(true), tw = W * 0.43, tx = R - tw, noteW = totals.length ? W - tw - 20 : W;
  const notes = [...(s.words ? [['Amount in words', s.words]] : []), ...(s.notes ? [[totals.length && s.words ? 'Notes' : '', s.notes]] : [])];
  const noteH = notes.reduce((n, [k, t]) => n + (k ? 12 : 0) + doc.font('Helvetica').fontSize(9).heightOfString(t, { width: noteW }) + 9, 0), totalH = totals.reduce((n, t, i) => n + (i === strongest ? 27 : 21), 0);
  need(noteH > 500 ? totalH : Math.max(totalH, noteH));
  const start = y;
  totals.forEach(([k, val, strong], i) => {
    const solid = i === strongest, h = solid ? 27 : 21, color = INK, size = solid ? 12 : 9.5;
    if (solid) doc.roundedRect(tx, y + 1, tw, h - 2, 4).lineWidth(1.4).fillAndStroke(PAPER, INK);
    line(k, tx + PAD, y, tw * 0.5 - PAD, h, { bold: strong, size, color: !strong ? MUTED : color });
    line(val, tx + tw * 0.45, y, tw * 0.55 - PAD + 2, h, { bold: strong, size, color, align: 'right' });
    y += h; if (!solid && i + 1 !== strongest) rule(tx, y, R, y);
  });
  let ny = start + 4;
  for (const [k, t] of notes) {
    if (k) { doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text(k, L, ny, { lineBreak: false }); ny += 12; }
    doc.font('Helvetica').fontSize(9).fillColor(k === 'Amount in words' ? INK : MUTED).text(t, L, ny, { width: noteW }); ny = doc.y + 9;
  }
  y = Math.max(y, ny);

  // Signatures sit at the foot of the last page
  if (s.signatures?.length) {
    need(62); const sy = bottom - 20, w = 170;
    s.signatures.forEach((label, i) => { const sx = i === 0 && s.signatures!.length > 1 ? L : R - w; rule(sx, sy, sx + w, sy, MUTED, 0.8); line(label, sx, sy + 3, w, 14, { align: 'center', size: 8.5, color: MUTED }); });
  }
  const end = doc.bufferedPageRange().count;
  for (let i = first; i < end; i++) {
    doc.switchToPage(i); doc.page.margins.bottom = 0;
    const fy = doc.page.height - 36; rule(L, fy - 5, R, fy - 5);
    line(biz.invoice_footer ?? '', L, fy, W * 0.78, 14, { size: 8, color: MUTED }); line(`Page ${i - first + 1} of ${end - first}`, L, fy, W, 14, { size: 8, color: MUTED, align: 'right' });
  }
}

function thermal(s: PdfSpec, biz: Row): Promise<Buffer> {
  const W80 = 226.8, M = 10, W = W80 - 2 * M;
  const draw = (height: number) => {
    const doc = new PDFDocument({ size: [W80, height], margins: { top: M, left: M, right: M, bottom: 0 } });
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(12).text((s.lab && biz.lab_name) || biz.business_name, M, M, { width: W, align: 'center' });
    doc.font('Helvetica').fontSize(7.5);
    for (const t of [s.lab ? biz.lab_address || biz.address : biz.address, biz.phone]) if (t) doc.text(t, { width: W, align: 'center' });
    const rule = () => { const y = doc.y + 4; doc.moveTo(M, y).lineTo(M + W, y).dash(2, { space: 2 }).lineWidth(0.6).strokeColor('#000').stroke().undash(); doc.y = y + 5; };
    const pair = (k: string, val: string, bold = false, part = 0.45) => {
      const y = doc.y;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 8.5).text(k, M, y, { width: W * part - 4 });
      const y1 = doc.y;
      doc.text(val, M + W * part, y, { width: W * (1 - part), align: 'right' });
      doc.y = Math.max(y1, doc.y) + 1;
    };
    rule();
    doc.font('Helvetica-Bold').fontSize(10).text(s.title, M, doc.y, { width: W, align: 'center' });
    if (s.number) pair('No.', s.number);
    for (const [k, val] of [...(s.left ?? []), ...(s.right ?? [])]) if (val) pair(k, show(val));
    if (s.rows?.length && s.columns) {
      rule();
      const first = s.columns[0], last = s.columns[s.columns.length - 1];
      for (const r of s.rows) { pair(show(r[first.key]), show(r[last.key]), false, 0.64); if (r.detail) { doc.font('Helvetica').fontSize(7.5).text(r.detail, M, doc.y - 1, { width: W }); doc.y += 2; } }
    }
    rule();
    for (const [k, val, strong] of s.totals ?? []) pair(k, val, strong);
    if (s.stamp) doc.font('Helvetica-Bold').fontSize(10).text(s.stamp, M, doc.y + 4, { width: W, align: 'center' });
    if (biz.invoice_footer) doc.font('Helvetica').fontSize(7.5).text(biz.invoice_footer, M, doc.y + 6, { width: W, align: 'center' });
    return doc;
  };
  const probe = draw(3000);
  const h = Math.max(200, probe.y + 16);
  probe.on('data', () => {}); probe.end();
  return toBuffer(draw(h));
}

/** Renders a document and records who generated it. */
export async function pdf(q: Q, me: Actor, s: PdfSpec, layout: 'A4' | 'THERMAL' = 'A4'): Promise<StreamableFile> {
  const biz = (await q.one('SELECT * FROM business_settings WHERE id=1'))!;
  const buf = await (layout === 'THERMAL' ? thermal(s, biz) : a4([s], biz));
  await q.insert('document_history', { document_type: s.type, record_id: s.recordId, document_number: s.number, layout, generated_by: me.id });
  const fname = `${s.file ?? s.number ?? s.title}`.replace(/[^\w-]+/g, '-');
  return new StreamableFile(buf, { type: 'application/pdf', length: buf.length, disposition: `inline; filename="${fname}.pdf"` });
}
/** Several documents in one file, for printing together. */
export async function pdfTogether(q: Q, me: Actor, specs: PdfSpec[], fname: string): Promise<StreamableFile> {
  const biz = (await q.one('SELECT * FROM business_settings WHERE id=1'))!;
  const buf = await a4(specs, biz);
  for (const s of specs) await q.insert('document_history', { document_type: s.type, record_id: s.recordId, document_number: s.number, layout: 'A4', generated_by: me.id });
  return new StreamableFile(buf, { type: 'application/pdf', length: buf.length, disposition: `inline; filename="${fname}.pdf"` });
}
