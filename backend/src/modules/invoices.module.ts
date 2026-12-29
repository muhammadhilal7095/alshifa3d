import { Body, ConflictException, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { balanceOf, creditedOn, isOpen, paidOn } from '../common/balances';
import { Actor, Can, Me } from '../common/auth';
import { list, printable, Query as Qs, today } from '../common/list';
import { cents, inWords, money, pkr } from '../common/money';
import { pdf, PdfSpec, pdfTogether } from '../common/pdf';
import { audit, find, findActive, nextNumber } from '../common/records';
import { name, optAmount, optDate, optUuid, positive, quantity, text, uuid, v, z } from '../common/validation';
import { nameTeeth } from '../common/teeth';
import { Db, Q, Row } from '../database/db';
import { billingParty, post } from './ledgers.module';
import { Line, priceLines } from './services.module';

const item = z.object({ service_id: optUuid, description: text(700), tooth_number: text(160), quantity: quantity.default('1'), unit_price: optAmount, discount_amount: optAmount });
const create = z.object({
  invoice_type: z.enum(['CLINIC', 'LAB']), patient_id: optUuid, doctor_id: optUuid, case_id: optUuid, treatment_id: optUuid,
  invoice_date: optDate.transform((d) => d ?? undefined), items: z.array(item).max(100).optional(), discount_amount: optAmount, notes: text(), allow_additional: z.boolean().default(false),
});
const update = z.object({ patient_id: uuid, doctor_id: optUuid, invoice_date: optDate.transform((d) => d ?? undefined), items: z.array(item).min(1).max(100), discount_amount: optAmount, notes: text() }).partial();

export const INVOICE_SELECT = `i.*, p.full_name patient_name, p.patient_code, p.phone patient_phone, d.full_name doctor_name, d.clinic_name, d.doctor_code, c.case_number, ${paidOn()} paid_amount, ${creditedOn()} credited_amount, ${balanceOf()} balance`;
export const INVOICE_FROM = `invoices i JOIN patients p ON p.id=i.patient_id LEFT JOIN doctors d ON d.id=i.doctor_id LEFT JOIN cases c ON c.id=i.case_id`;

/** The status is always derived from the balance, never set by hand. */
export async function refreshStatus(q: Q, invoiceId: string) {
  const i = await q.one(`SELECT i.total_amount, ${balanceOf()} balance FROM invoices i WHERE i.id=$1 AND i.status NOT IN ('DRAFT','VOID')`, [invoiceId]);
  if (i) await q.many('UPDATE invoices SET status=$2 WHERE id=$1', [invoiceId, !cents(i.balance) ? 'PAID' : cents(i.balance) < cents(i.total_amount) ? 'PARTIAL' : 'ISSUED']);
}

/** Keeps the teeth as data for the monthly sheet and names them in the printed description. */
const withTeeth = (l: Line, tooth?: string | null): Line => ({ ...l, tooth_number: tooth ?? null, description: nameTeeth(l.description, tooth) });

async function writeItems(q: Q, id: string, lines: Line[]) {
  await q.many('DELETE FROM invoice_items WHERE invoice_id=$1', [id]);
  for (const [position, { discount, ...l }] of lines.entries()) await q.insert('invoice_items', { ...l, discount_amount: discount, invoice_id: id, position });
}
function total(subtotal: bigint, discount: string | undefined) {
  const d = cents(discount ?? 0);
  if (d > subtotal) throw new UnprocessableEntityException('Discount is larger than the subtotal');
  return { subtotal: money(subtotal), discount_amount: money(d), total_amount: money(subtotal - d) };
}
function price(q: Q, type: 'CLINIC' | 'LAB', items: any[]) { return priceLines(q, type, items.map((i) => ({ ...i, discount: i.discount_amount }))).then((r) => ({ ...r, lines: r.lines.map((l, n) => withTeeth(l, items[n].tooth_number)) })); }
/** Makes a draft invoice. For a case or treatment the people, and by default the items, come from that record. */
export async function createInvoice(q: Q, me: Actor, { items, allow_additional, discount_amount, ...b }: any): Promise<string> {
  // Billing a case or treatment: take the people, and by default the items, from that record.
  const link = b.case_id ? { table: 'cases', col: 'case_id', id: b.case_id, label: 'Case', type: 'LAB' } : b.treatment_id ? { table: 'treatments', col: 'treatment_id', id: b.treatment_id, label: 'Treatment', type: 'CLINIC' } : null;
  if (b.case_id && b.treatment_id) throw new UnprocessableEntityException('Bill either a case or a treatment, not both');
  if (link) {
    if (b.invoice_type !== link.type) throw new UnprocessableEntityException(`A ${link.label.toLowerCase()} needs a ${link.type} invoice`);
    const src = await find(q, link.table, link.id, link.label, true);
    if (src.status === 'CANCELLED') throw new UnprocessableEntityException(`This ${link.label.toLowerCase()} is cancelled`);
    if ((b.patient_id && b.patient_id !== src.patient_id) || (b.doctor_id && b.doctor_id !== src.doctor_id)) throw new UnprocessableEntityException(`The patient or doctor does not match the ${link.label.toLowerCase()}`);
    b.patient_id = src.patient_id; b.doctor_id = src.doctor_id;
    const existing = await q.one(`SELECT invoice_number FROM invoices WHERE ${link.col}=$1 AND status<>'VOID' LIMIT 1`, [link.id]);
    if (existing && !allow_additional) throw new ConflictException({ message: `This ${link.label.toLowerCase()} already has ${existing.invoice_number ? `invoice ${existing.invoice_number}` : 'a draft invoice'}`, errors: [{ field: 'allow_additional', message: 'Confirm to bill it again' }] });
    if (!items?.length) {
      items = link.type === 'LAB'
        ? await q.many(`SELECT service_id, particulars description, tooth_number, units quantity, unit_price, discount discount_amount FROM case_items WHERE case_id=$1 ORDER BY position, particulars`, [link.id])
        : await q.many('SELECT ti.service_id, s.service_name description, ti.quantity, ti.unit_price, ti.discount discount_amount FROM treatment_items ti JOIN services s ON s.id=ti.service_id WHERE treatment_id=$1', [link.id]);
    }
  } else {
    if (!b.patient_id) throw new UnprocessableEntityException('Choose a patient');
    await findActive(q, 'patients', b.patient_id);
    if (b.doctor_id) await findActive(q, 'doctors', b.doctor_id);
  }
  if (b.invoice_type === 'LAB' && !b.doctor_id) throw new UnprocessableEntityException('A laboratory invoice needs the doctor who will be billed');
  if (!items?.length) throw new UnprocessableEntityException('Add at least one item');
  const { lines, subtotal } = await price(q, b.invoice_type, items);
  const inv = await q.insert('invoices', { ...b, ...total(subtotal, discount_amount), created_by: me.id });
  await writeItems(q, inv.id, lines);
  await audit(q, me, 'CREATE', 'invoices', 'invoice', inv.id, null, { ...inv, items: lines });
  return inv.id;
}
/** Gives the invoice its number and writes it on the payer's account. */
export async function issueInvoice(q: Q, me: Actor, id: string) {
  const i = await find(q, 'invoices', id, 'Invoice', true);
  if (i.status !== 'DRAFT') throw new ConflictException('This invoice has already been issued or voided');
  if (i.invoice_date > today()) throw new UnprocessableEntityException('The invoice date is in the future');
  const invoice_number = await nextNumber(q, 'INVOICE');
  await q.update('invoices', id, { invoice_number, status: 'ISSUED', issued_at: new Date(), issued_by: me.id });
  await post(q, me, billingParty(i as any), { date: i.invoice_date, type: 'INVOICE', refType: 'invoice', refId: id, debit: cents(i.total_amount), description: `Invoice ${invoice_number}` });
  await refreshStatus(q, id);
  await audit(q, me, 'ISSUE', 'invoices', 'invoice', id, { status: 'DRAFT' }, { status: 'ISSUED', invoice_number, total_amount: i.total_amount });
}

@Controller('invoices')
class InvoicesController {
  constructor(private db: Db) {}

  /** Void (deleted) invoices are listed only when ?status= asks for them. */
  @Can('invoices.view') @Get()
  all(@Query() query: Qs, max?: number) {
    return list(this.db, query, {
      select: INVOICE_SELECT, from: INVOICE_FROM, lean: 'invoices i', where: query.status ? [] : ["i.status<>'VOID'"], search: ['i.invoice_number', ['i.patient_id', 'patients', ['full_name', 'patient_code']], ['i.doctor_id', 'doctors', ['full_name']], ['i.case_id', 'cases', ['case_number']]],
      filters: { status: 'i.status', invoice_type: 'i.invoice_type', patient_id: 'i.patient_id', doctor_id: 'i.doctor_id', case_id: 'i.case_id', treatment_id: 'i.treatment_id' }, date: 'i.invoice_date',
      sort: { invoice_date: 'i.invoice_date', total_amount: 'i.total_amount', invoice_number: 'i.invoice_number' }, defaultSort: 'i.invoice_date DESC, i.created_at DESC',
    }, max);
  }
  @Can('invoices.view') @Get('outstanding')
  outstanding(@Query() query: Qs, max?: number) {
    // ?payer_type=DOCTOR&payer_id= lists what one payer owes, oldest first.
    const where = [isOpen()], params: unknown[] = [];
    if (query.payer_id) { params.push(query.payer_id); where.push(query.payer_type === 'DOCTOR' ? "i.invoice_type='LAB' AND i.doctor_id=$1" : "i.invoice_type='CLINIC' AND i.patient_id=$1"); }
    return list(this.db, query, { select: `${INVOICE_SELECT}, CURRENT_DATE - i.invoice_date days_outstanding`, from: INVOICE_FROM, lean: 'invoices i', where, params, search: ['i.invoice_number', ['i.patient_id', 'patients', ['full_name']], ['i.doctor_id', 'doctors', ['full_name']]], filters: { invoice_type: 'i.invoice_type', patient_id: 'i.patient_id', doctor_id: 'i.doctor_id' }, date: 'i.invoice_date', sort: { balance: 'balance' }, defaultSort: 'i.invoice_date, i.invoice_number' }, max);
  }
  /** Prints what the same filters show on screen: ?format=list is one table, ?format=invoices is every invoice in one file. ?view=outstanding for unpaid ones. */
  @Can('invoices.view') @Get('print')
  async printMany(@Me() me: Actor, @Query() query: Qs) {
    const together = query.format === 'invoices', items = await printable(query, 'invoices', (q, max) => (query.view === 'outstanding' ? this.outstanding(q, max) : this.all(q, max)), together ? 100 : 1000);
    if (together) {
      const specs: PdfSpec[] = [];
      for (const i of items) specs.push(this.document(await this.one(i.id)));
      return pdfTogether(this.db, me, specs, `invoices-${today()}`);
    }
    const plain = (x: unknown) => pkr(x as string).replace('Rs. ', ''), live = items.filter((i) => !['DRAFT', 'VOID'].includes(i.status)), sum = (k: string) => pkr(money(live.reduce((n, i) => n + cents(i[k]), 0n)));
    const names: Row = { DRAFT: 'Draft', ISSUED: 'Unpaid', PARTIAL: 'Partial', PAID: 'Paid', VOID: 'Deleted' };
    return pdf(this.db, me, {
      type: 'INVOICE_LIST', title: query.view === 'outstanding' ? 'Outstanding Invoices' : 'Invoice List',
      left: [['From', query.from || 'First invoice'], ['To', query.to || today()], ['Department', { LAB: 'Dental laboratory', CLINIC: 'Dental clinic' }[query.invoice_type ?? ''] ?? 'All']],
      right: [['Status', query.status ? query.status.split(',').map((x) => names[x] ?? x).join(', ') : query.view === 'outstanding' ? 'Not fully paid' : 'All'], ...(query.doctor_id ? [['Doctor', items[0].doctor_name] as [string, unknown]] : []), ...(query.patient_id ? [['Patient', items[0].patient_name] as [string, unknown]] : []), ...(query.search?.trim() ? [['Search', query.search.trim()] as [string, unknown]] : []), ['Printed', today()]],
      columns: [{ label: 'Invoice', key: 'n', width: 0.12 }, { label: 'Date', key: 'd', width: 0.13 }, { label: 'Billed to', key: 'b', width: 0.18 }, { label: 'Patient', key: 'p', width: 0.15 }, { label: 'Status', key: 's', width: 0.09 }, { label: 'Total', key: 't', width: 0.11, align: 'right' }, { label: 'Paid', key: 'r', width: 0.11, align: 'right' }, { label: 'Balance', key: 'o', width: 0.11, align: 'right' }],
      rows: items.map((i) => { const on = live.includes(i); return { n: i.invoice_number ?? 'Draft', d: i.invoice_date, b: i.invoice_type === 'LAB' ? i.doctor_name : i.patient_name, p: i.patient_name, s: names[i.status], t: plain(i.total_amount), r: on ? plain(i.paid_amount) : '-', o: on ? plain(i.balance) : '-' }; }),
      totals: [['Invoices', String(live.length)], ['Total', sum('total_amount')], ['Paid', sum('paid_amount')], ...(live.some((i) => cents(i.credited_amount)) ? [['Credited', sum('credited_amount')] as [string, string]] : []), ['Balance due', sum('balance'), true]],
      notes: live.length < items.length ? 'Amounts are in rupees. Draft and deleted invoices are listed but not counted in the totals.' : 'Amounts are in rupees.',
    });
  }
  @Can('invoices.view') @Get(':id')
  async one(@Param('id') id: string): Promise<Row> {
    await find(this.db, 'invoices', id, 'Invoice');
    const [i, items, payments, credit_notes] = await Promise.all([
      this.db.one(`SELECT ${INVOICE_SELECT}, u.full_name created_by_name FROM ${INVOICE_FROM} LEFT JOIN users u ON u.id=i.created_by WHERE i.id=$1`, [id]),
      this.db.many('SELECT * FROM invoice_items WHERE invoice_id=$1 ORDER BY position', [id]),
      this.payments(id),
      this.db.many('SELECT c.*, u.full_name approved_by_name FROM credit_notes c LEFT JOIN users u ON u.id=c.approved_by WHERE invoice_id=$1 ORDER BY c.created_at', [id]),
    ]);
    return { ...i, items, payments, credit_notes };
  }
  @Can('invoices.view') @Get(':id/payments')
  payments(@Param('id') id: string) {
    return this.db.many(
      `SELECT p.id payment_id, p.payment_number, p.payment_date, p.payment_method, p.reference_number, p.status, a.allocated_amount, a.net_amount, u.full_name received_by_name
       FROM v_allocations a JOIN payments p ON p.id=a.payment_id LEFT JOIN users u ON u.id=p.received_by WHERE a.invoice_id=$1 ORDER BY a.created_at`, [id]);
  }

  @Can('invoices.create') @Post()
  async create(@Me() me: Actor, @Body(v(create)) b: any) {
    const id = await this.db.tx((q) => createInvoice(q, me, b));
    return this.one(id);
  }
  @Can('invoices.create') @Patch(':id')
  async update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) { items, discount_amount, ...b }: any) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'invoices', id, 'Invoice', true);
      if (old.status !== 'DRAFT') throw new ConflictException('Only draft invoices can be edited');
      if ((old.case_id || old.treatment_id) && ((b.patient_id && b.patient_id !== old.patient_id) || (b.doctor_id !== undefined && b.doctor_id !== old.doctor_id))) throw new UnprocessableEntityException('The patient and doctor come from the linked record');
      if (b.patient_id && b.patient_id !== old.patient_id) await findActive(q, 'patients', b.patient_id);
      if (b.doctor_id && b.doctor_id !== old.doctor_id) await findActive(q, 'doctors', b.doctor_id);
      if (old.invoice_type === 'LAB' && b.doctor_id === null) throw new UnprocessableEntityException('A laboratory invoice needs a doctor');
      let subtotal = cents(old.subtotal);
      if (items) { const p = await price(q, old.invoice_type, items); subtotal = p.subtotal; await writeItems(q, id, p.lines); }
      await q.update('invoices', id, { ...b, ...total(subtotal, discount_amount ?? old.discount_amount) });
      await audit(q, me, 'UPDATE', 'invoices', 'invoice', id, old, { ...b, items, discount_amount });
    });
    return this.one(id);
  }
  @Can('invoices.approve') @HttpCode(200) @Post(':id/issue')
  async issue(@Me() me: Actor, @Param('id') id: string) {
    await this.db.tx((q) => issueInvoice(q, me, id));
    return this.one(id);
  }
  @Can('invoices.void') @HttpCode(200) @Post(':id/void')
  async void(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ reason: name(500) }))) { reason }: any) {
    await this.db.tx(async (q) => {
      const i = await find(q, 'invoices', id, 'Invoice', true);
      if (i.status === 'VOID') throw new ConflictException('This invoice is already deleted');
      const b = (await q.one(`SELECT ${paidOn()} paid_amount, ${creditedOn()} credited_amount, ${balanceOf()} balance FROM invoices i WHERE i.id=$1`, [id]))!;
      if (cents(b.paid_amount) > 0n) throw new UnprocessableEntityException(`Refund the ${pkr(b.paid_amount)} received on this invoice first. Then you can delete it`);
      await q.update('invoices', id, { status: 'VOID', voided_at: new Date(), voided_by: me.id, void_reason: reason });
      if (i.issued_at) await post(q, me, billingParty(i as any), { date: today(), type: 'INVOICE_VOID', refType: 'invoice', refId: id, credit: cents(b.balance), description: `Void of invoice ${i.invoice_number}` });
      await audit(q, me, 'VOID', 'invoices', 'invoice', id, { status: i.status }, { status: 'VOID', reason });
    });
    return this.one(id);
  }
  @Can('invoices.credit') @Post(':id/credit-notes')
  async credit(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ amount: positive, reason: name(500) }))) b: any) {
    await this.db.tx(async (q) => {
      const i = await find(q, 'invoices', id, 'Invoice', true);
      if (['DRAFT', 'VOID'].includes(i.status)) throw new UnprocessableEntityException('Only issued invoices can be credited');
      const { balance } = (await q.one(`SELECT ${balanceOf()} balance FROM invoices i WHERE i.id=$1`, [id]))!;
      if (cents(b.amount) > cents(balance)) throw new UnprocessableEntityException(`The credit cannot exceed the ${pkr(balance)} still owed. If the invoice is already paid, refund the payment first.`);
      const n = await q.insert('credit_notes', { ...b, invoice_id: id, approved_by: me.id, credit_note_number: await nextNumber(q, 'CREDIT_NOTE') });
      await post(q, me, billingParty(i as any), { date: n.credit_date, type: 'CREDIT_NOTE', refType: 'credit_note', refId: n.id, credit: cents(b.amount), description: `Credit note ${n.credit_note_number} on ${i.invoice_number}` });
      await refreshStatus(q, id);
      await audit(q, me, 'CREDIT_NOTE', 'invoices', 'invoice', id, { balance }, n);
    });
    return this.one(id);
  }

  @Can('invoices.view') @Get(':id/pdf') pdf(@Me() me: Actor, @Param('id') id: string) { return this.render(me, id, 'A4'); }
  /** Same document in the layout chosen in settings (or ?layout=A4|THERMAL), for the print dialog. */
  @Can('invoices.view') @Get(':id/print')
  async print(@Me() me: Actor, @Param('id') id: string, @Query('layout') layout?: string) {
    layout ??= (await this.db.one('SELECT receipt_layout FROM business_settings WHERE id=1'))!.receipt_layout;
    return this.render(me, id, layout === 'THERMAL' ? 'THERMAL' : 'A4');
  }
  private async render(me: Actor, id: string, layout: 'A4' | 'THERMAL') { return pdf(this.db, me, this.document(await this.one(id)), layout); }
  private document(i: Row): PdfSpec {
    const live = !['DRAFT', 'VOID'].includes(i.status), cut = i.items.some((x: Row) => cents(x.discount_amount));
    return {
      type: 'INVOICE', lab: i.invoice_type === 'LAB', numbered: true, words: inWords(i.total_amount), recordId: i.id,
      party: { label: 'BILL TO', name: i.invoice_type === 'LAB' ? i.doctor_name : i.patient_name, lines: i.invoice_type === 'LAB' ? [i.clinic_name, `Doctor code ${i.doctor_code}`].filter(Boolean) : [`Patient code ${i.patient_code}`, i.patient_phone].filter(Boolean) }, number: i.invoice_number ?? undefined, title: i.status === 'DRAFT' ? 'Draft Invoice' : 'Invoice',
      stamp: ({ DRAFT: 'NOT ISSUED', ISSUED: 'UNPAID', PARTIAL: 'PARTIALLY PAID', PAID: 'PAID', VOID: 'VOID' } as Row)[i.status],
      left: [['Bill to', i.invoice_type === 'LAB' ? i.doctor_name : i.patient_name], ...(i.invoice_type === 'LAB' && i.clinic_name ? [['Clinic', i.clinic_name] as [string, unknown]] : [])],
      right: [['Date', i.invoice_date], ['Department', i.invoice_type === 'LAB' ? 'Dental laboratory' : 'Dental clinic'], ...(i.case_number ? [['Case', i.case_number] as [string, unknown]] : []), ...(i.invoice_type === 'LAB' ? [['Patient name', i.patient_name] as [string, unknown]] : i.doctor_name ? [['Dentist name', i.doctor_name] as [string, unknown]] : [])],
      columns: [{ label: 'Description', key: 'description', width: cut ? 0.44 : 0.56 }, { label: 'Qty', key: 'q', width: 0.08, align: 'right' }, { label: 'Unit price', key: 'p', width: 0.18, align: 'right' }, ...(cut ? [{ label: 'Discount', key: 'd', width: 0.12, align: 'right' as const }] : []), { label: 'Amount', key: 't', width: 0.18, align: 'right' }],
      rows: i.items.map((x: Row) => ({ description: x.description, q: Number(x.quantity), p: pkr(x.unit_price), d: cents(x.discount_amount) ? pkr(x.discount_amount) : '-', t: pkr(x.line_total), detail: `${Number(x.quantity)} x ${pkr(x.unit_price)}` })),
      totals: [['Subtotal', pkr(i.subtotal)], ...(cents(i.discount_amount) ? [['Discount', `- ${pkr(i.discount_amount)}`] as [string, string]] : []), ['Total', pkr(i.total_amount), true],
        ...(live ? [['Paid', pkr(i.paid_amount)] as [string, string], ...(cents(i.credited_amount) ? [['Credited', pkr(i.credited_amount)] as [string, string]] : []), ['Balance due', pkr(i.balance), true] as [string, string, boolean]] : [])],
      notes: i.notes, signatures: ['Received by', '@authorized'],
    };
  }
}
@Module({ controllers: [InvoicesController] })
export class InvoicesModule {}
