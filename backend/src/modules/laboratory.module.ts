import { Body, Controller, Delete, ForbiddenException, Get, Headers, Module, Param, Patch, Post, Query, StreamableFile, UnprocessableEntityException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Actor, Can, Me } from '../common/auth';
import { attach, dropFiles, sendFile, UPLOAD } from '../common/files';
import { list, printable, Query as Qs, today, usedFilters } from '../common/list';
import { cents, money, pkr, words } from '../common/money';
import { renderOrder } from '../common/order-slip';
import { pdf } from '../common/pdf';
import { audit, find, findActive, idempotent, nextNumber, notify, remove } from '../common/records';
import { method, name, optAmount, optDate, optUuid, phone, quantity, text, uuid, v, z } from '../common/validation';
import { Db, Q, Row } from '../database/db';
import { createInvoice, issueInvoice } from './invoices.module';
import { oldestFirst, takePayment } from './payments.module';
import { registerPatient } from './patients.module';
import { labWork, priceLines } from './services.module';

/** Without service_id, new_service names work to add to the price list. With neither, the line is only teeth and a price. */
const UNNAMED = 'Laboratory work';
const item = z.object({ service_id: optUuid, new_service: z.preprocess((x) => x || undefined, name(180).optional()), particulars: text(500), tooth_number: text(160), units: quantity.default('1'), unit_price: optAmount, discount: optAmount });
const itemPatch = item.omit({ new_service: true }).partial().extend({ units: quantity.optional() });
const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const fields = { patient_id: uuid, doctor_id: uuid, received_date: optDate.transform((d) => d ?? undefined), expected_delivery_date: optDate, case_type: text(100), priority: priority.optional(), instructions: text(5000), notes: text(5000) };
/** With `account` the order goes on the doctor's account at once, as on the paper sheet: its invoice is made and the money received is recorded. */
const create = z.object({ ...fields, patient_id: optUuid, new_patient: z.object({ full_name: name(), phone }).nullish(), allow_duplicate: z.boolean().default(false), items: z.array(item).min(1, 'Add at least one item').max(100),
  account: z.object({ received: optAmount, payment_method: z.preprocess((x) => x || undefined, method.optional()) }).nullish() })
  .refine((b) => !b.patient_id !== !b.new_patient, { path: ['patient_id'], message: 'Choose a patient, or enter a new one' });
const update = z.object(fields).omit({ patient_id: true, doctor_id: true }).partial();
export const CASE_FLOW: Record<string, string[]> = {
  NEW: ['IN_PROGRESS', 'ON_HOLD', 'CANCELLED'], IN_PROGRESS: ['TRIAL', 'READY', 'ON_HOLD', 'CANCELLED'], ON_HOLD: ['IN_PROGRESS', 'CANCELLED'],
  TRIAL: ['IN_PROGRESS', 'READY', 'ON_HOLD', 'CANCELLED'], READY: ['DELIVERED', 'IN_PROGRESS'], DELIVERED: ['IN_PROGRESS'], CANCELLED: [],
};
const status = z.object({ status: z.enum(Object.keys(CASE_FLOW) as [string, ...string[]]), remarks: text(), delivery_date: optDate });
const SELECT = `c.*, p.full_name patient_name, p.patient_code, d.full_name doctor_name, d.clinic_name,
  COALESCE((SELECT sum(line_total) FROM case_items ci WHERE ci.case_id=c.id),0)::numeric(14,2) total,
  (SELECT string_agg(particulars,', ' ORDER BY position) FROM case_items ci WHERE ci.case_id=c.id) items_summary,
  (SELECT string_agg(tooth_number,', ' ORDER BY position) FROM case_items ci WHERE ci.case_id=c.id) teeth,
  EXISTS (SELECT 1 FROM invoices i WHERE i.case_id=c.id AND i.status<>'VOID') invoiced,
  (c.status NOT IN ('DELIVERED','CANCELLED') AND c.expected_delivery_date < CURRENT_DATE) overdue`;
const FROM = 'cases c JOIN patients p ON p.id=c.patient_id JOIN doctors d ON d.id=c.doctor_id';

@Controller('cases')
class CasesController {
  constructor(private db: Db) {}
  private async addLines(q: Q, me: Actor, caseId: string, input: any[]) {
    const items: any[] = [];
    for (const [n, { new_service, ...i }] of input.entries()) {
      if (!i.service_id && !new_service && i.unit_price === undefined) throw new UnprocessableEntityException(`Line ${n + 1}: enter the price`);
      items.push(i.service_id ? i : !new_service ? { ...i, particulars: i.particulars || UNNAMED } : { ...i, service_id: (await labWork(q, me, new_service, i.unit_price)).id });
    }
    const { lines } = await priceLines(q, 'LAB', items.map((i) => ({ ...i, description: i.particulars, quantity: i.units })));
    const out: Row[] = [], { next } = (await q.one('SELECT COALESCE(max(position)+1,0) next FROM case_items WHERE case_id=$1', [caseId]))!;
    for (const [n, l] of lines.entries()) out.push(await q.insert('case_items', { position: Number(next) + n, case_id: caseId, service_id: l.service_id, particulars: l.description, tooth_number: items[n].tooth_number, units: l.quantity, unit_price: l.unit_price, discount: l.discount, line_total: l.line_total }));
    return out;
  }
  private async editable(q: Q, id: string) {
    const c = await find(q, 'cases', id, 'Case', true);
    if (['DELIVERED', 'CANCELLED'].includes(c.status)) throw new UnprocessableEntityException('Items of a delivered or cancelled case cannot be changed');
    if (await q.one("SELECT 1 FROM invoices WHERE case_id=$1 AND status<>'VOID'", [id])) throw new UnprocessableEntityException('This case is already invoiced, so its items cannot be changed');
    return c;
  }

  @Can('cases.view') @Get()
  all(@Query() query: Qs, max?: number) {
    return list(this.db, query, {
      select: SELECT, from: FROM, search: ['c.case_number', 'p.full_name', 'd.full_name', 'd.clinic_name'], filters: { status: 'c.status', doctor_id: 'c.doctor_id', patient_id: 'c.patient_id', priority: 'c.priority' }, date: 'c.received_date',
      where: query.overdue === 'true' ? ["c.status NOT IN ('DELIVERED','CANCELLED') AND c.expected_delivery_date < CURRENT_DATE"] : [],
      sort: { received_date: 'c.received_date', expected_delivery_date: 'c.expected_delivery_date', case_number: 'c.case_number' }, defaultSort: 'c.received_date DESC, c.case_number DESC',
    }, max);
  }
  @Can('cases.view') @Get('pending') pending(@Query() query: Qs, max?: number) { return this.all({ sortBy: 'expected_delivery_date', sortOrder: 'asc', ...query, status: 'NEW,IN_PROGRESS,ON_HOLD,TRIAL,READY' }, max); }
  @Can('cases.view') @Get('delivered') delivered(@Query() query: Qs, max?: number) { return this.all({ ...query, status: 'DELIVERED' }, max); }
  /** Prints the cases the list filters show; ?view=pending or delivered for those tabs. */
  @Can('cases.view') @Get('print')
  async printMany(@Me() me: Actor, @Query() query: Qs) {
    const items = await printable(query, 'cases', (q, max) => (query.view === 'pending' ? this.pending(q, max) : query.view === 'delivered' ? this.delivered(q, max) : this.all(q, max)));
    const sum = (xs: Row[]) => xs.reduce((n, c) => n + cents(c.total), 0n), live = items.filter((c) => c.status !== 'CANCELLED'), billed = live.filter((c) => c.invoiced);
    return pdf(this.db, me, {
      type: 'CASE_LIST', lab: true, title: query.view === 'pending' ? 'Cases in Work' : query.view === 'delivered' ? 'Delivered Cases' : 'Case List', left: [['Received from', query.from || 'First case'], ['To', query.to || today()]],
      right: [...usedFilters(query, [['status', 'Status', words(query.status ?? '')], ['overdue', 'Due', 'Overdue only'], ['priority', 'Priority', words(query.priority ?? '')], ['doctor_id', 'Doctor', items[0].doctor_name], ['patient_id', 'Patient', items[0].patient_name]]), ['Printed', today()]],
      columns: [{ label: 'Case', key: 'case_number', width: 0.12 }, { label: 'Received', key: 'received_date', width: 0.13 }, { label: 'Doctor', key: 'doctor_name', width: 0.16 }, { label: 'Patient', key: 'patient_name', width: 0.14 }, { label: 'Work', key: 'items_summary', width: 0.18 }, { label: 'Due', key: 'expected_delivery_date', width: 0.13 }, { label: 'Value', key: 'v', width: 0.14, align: 'right' }],
      rows: items.map((c) => ({ ...c, items_summary: `${c.items_summary ?? '-'}\n${words(c.status)}`, v: pkr(c.total) })),
      totals: [['Cases', String(live.length)], ['Invoiced', pkr(money(sum(billed)))], ['Not invoiced yet', pkr(money(sum(live) - sum(billed)))], ['Total value', pkr(money(sum(live))), true]], notes: live.length < items.length ? 'Cancelled cases are listed but not counted in the totals.' : null,
    });
  }
  @Can('cases.view') @Get('attachments/:fileId') async file(@Param('fileId') id: string) { return sendFile(await find(this.db, 'case_attachments', id, 'File')); }
  @Can('cases.view') @Get(':id')
  async one(@Param('id') id: string): Promise<Row> {
    await find(this.db, 'cases', id, 'Case');
    const [c, items, attachments, history, bills] = await Promise.all([
      this.db.one(`SELECT ${SELECT} FROM ${FROM} WHERE c.id=$1`, [id]),
      this.db.many('SELECT ci.*, s.service_name FROM case_items ci LEFT JOIN services s ON s.id=ci.service_id WHERE case_id=$1 ORDER BY position, particulars', [id]),
      this.db.many('SELECT id,file_name,mime_type,file_size,created_at FROM case_attachments WHERE case_id=$1 ORDER BY created_at', [id]),
      this.history(id),
      this.db.many("SELECT i.id, i.invoice_number, i.total_amount, b.paid_amount, b.balance FROM invoices i JOIN v_invoice_balances b ON b.invoice_id=i.id WHERE i.case_id=$1 AND i.issued_at IS NOT NULL AND i.status<>'VOID' ORDER BY i.invoice_number", [id]),
    ]);
    const add = (k: string) => money(bills.reduce((n, i) => n + cents(i[k]), 0n));
    const bill = bills.length ? { id: bills[0].id, numbers: bills.map((i) => i.invoice_number).join(', '), total: add('total_amount'), received: add('paid_amount'), balance: add('balance') } : null;
    return { ...c, items, attachments, history, bill, next_statuses: CASE_FLOW[c!.status] };
  }
  /** The order on paper, laid out like the form it was entered in. */
  @Can('cases.view') @Get(':id/print')
  async print(@Me() me: Actor, @Param('id') id: string) {
    const c: Row = await this.one(id), [d, p, biz] = await Promise.all([find(this.db, 'doctors', c.doctor_id, 'Doctor'), find(this.db, 'patients', c.patient_id, 'Patient'), this.db.one('SELECT * FROM business_settings WHERE id=1')]);
    const buf = await renderOrder({ ...c, doctor_code: d.doctor_code, patient_phone: p.phone }, biz!);
    await this.db.insert('document_history', { document_type: 'CASE_ORDER', record_id: id, document_number: c.case_number, layout: 'A4', generated_by: me.id });
    return new StreamableFile(buf, { type: 'application/pdf', length: buf.length, disposition: `inline; filename="${c.case_number}.pdf"` });
  }
  @Can('cases.view') @Get(':id/history')
  history(@Param('id') id: string) { return this.db.many('SELECT h.*, u.full_name changed_by_name FROM case_status_history h LEFT JOIN users u ON u.id=h.changed_by WHERE case_id=$1 ORDER BY h.created_at', [id]); }

  @Can('cases.manage') @Post()
  async create(@Me() me: Actor, @Headers('idempotency-key') key: string, @Body(v(create)) body: any) {
    if (!body.account) return this.one(await this.db.tx((q) => this.add(q, me, body)));
    const { account } = body, received = cents(account.received ?? 0), may = (p: string) => me.permissions.includes(p);
    if (!may('invoices.create') || !may('invoices.approve')) throw new ForbiddenException('You do not have permission to make invoices');
    if (received && !may('payments.record')) throw new ForbiddenException('You do not have permission to receive payments');
    if (received && !account.payment_method) throw new UnprocessableEntityException('Choose how the money was received');
    // The order, its invoice and the money are saved together, once.
    const { id } = await this.db.tx((q) => idempotent(q, 'case', key, me, body, async () => {
      const caseId = await this.add(q, me, body), c = await find(q, 'cases', caseId, 'Case'), now = today();
      const invoice = await createInvoice(q, me, { invoice_type: 'LAB', case_id: caseId, invoice_date: c.received_date > now ? now : c.received_date });
      await issueInvoice(q, me, invoice);
      const doctor = { type: 'DOCTOR' as const, id: c.doctor_id };
      if (received) await takePayment(q, me, doctor, { amount: money(received), payment_method: account.payment_method, payment_date: now }, await oldestFirst(q, doctor, received, invoice));
      return caseId;
    }));
    return this.one(id);
  }
  private async add(q: Q, me: Actor, { items, new_patient, allow_duplicate, account, ...input }: any): Promise<string> {
    const b = { ...input };
    await findActive(q, 'doctors', b.doctor_id);
    if (new_patient) {
      if (!me.permissions.includes('patients.create')) throw new ForbiddenException('You do not have permission to add a new patient');
      b.patient_id = (await registerPatient(q, me, { ...new_patient, doctor_id: b.doctor_id, allow_duplicate })).id;
    } else await findActive(q, 'patients', b.patient_id);
    const c = await q.insert('cases', { ...b, created_by: me.id, case_number: await nextNumber(q, 'CASE') });
    await this.addLines(q, me, c.id, items);
    await q.insert('case_status_history', { case_id: c.id, new_status: 'NEW', changed_by: me.id });
    if (!(await q.one('SELECT id FROM patient_doctors WHERE patient_id=$1 AND doctor_id=$2 AND end_date IS NULL', [b.patient_id, b.doctor_id]))) await q.insert('patient_doctors', { patient_id: b.patient_id, doctor_id: b.doctor_id });
    await audit(q, me, 'CREATE', 'laboratory', 'case', c.id, null, { ...b, items });
    return c.id;
  }
  @Can('cases.manage') @Patch(':id')
  async update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) b: any) {
    await this.db.tx(async (q) => { const old = await find(q, 'cases', id, 'Case', true); await q.update('cases', id, b); await audit(q, me, 'UPDATE', 'laboratory', 'case', id, old, b); });
    return this.one(id);
  }
  @Can('cases.manage') @Delete(':id')
  async remove(@Me() me: Actor, @Param('id') id: string) {
    await dropFiles(await this.db.tx((q) => remove(q, me, 'cases', id, {
      label: 'Case', module: 'laboratory', type: 'case', files: ['case_attachments', 'case_id=$1'], parts: [['case_items', 'case_id=$1'], ['case_status_history', 'case_id=$1']],
      needs: [['invoices', "case_id=$1 AND status<>'VOID'", 'This case has an invoice. Delete the invoice first.'], ['invoices', 'case_id=$1', 'This case had an invoice that was deleted, so the case must stay on record. Use Cancel case instead.']],
    })));
    return { id };
  }
  @Can('cases.manage') @Patch(':id/status')
  async status(@Me() me: Actor, @Param('id') id: string, @Body(v(status)) b: any) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'cases', id, 'Case', true);
      if (!CASE_FLOW[old.status].includes(b.status)) throw new UnprocessableEntityException(`A case cannot go from ${old.status} to ${b.status}`);
      if (old.status === 'DELIVERED' && !b.remarks) throw new UnprocessableEntityException('Say why the delivered case is being reopened');
      const delivered = b.status === 'DELIVERED' ? (b.delivery_date ?? today()) : null;
      if (delivered && (delivered < old.received_date || delivered > today())) throw new UnprocessableEntityException('Delivery date must be between the received date and today');
      await q.update('cases', id, { status: b.status, actual_delivery_date: delivered });
      await q.insert('case_status_history', { case_id: id, old_status: old.status, new_status: b.status, remarks: b.remarks, changed_by: me.id });
      await audit(q, me, 'STATUS', 'laboratory', 'case', id, { status: old.status }, b);
      if (b.status === 'READY') await notify(q, 'cases.manage', { title: 'Case ready for delivery', message: `${old.case_number} is ready.`, type: 'CASE_READY', link: `/laboratory/${id}` }, me.id);
    });
    return this.one(id);
  }
  @Can('cases.manage') @Post(':id/items')
  addItem(@Me() me: Actor, @Param('id') id: string, @Body(v(item)) b: any) {
    return this.db.tx(async (q) => { await this.editable(q, id); const [row] = await this.addLines(q, me, id, [b]); await audit(q, me, 'ADD_ITEM', 'laboratory', 'case', id, null, row); return row; });
  }
  @Can('cases.manage') @Patch(':id/items/:itemId')
  editItem(@Me() me: Actor, @Param('id') id: string, @Param('itemId') itemId: string, @Body(v(itemPatch)) b: any) {
    return this.db.tx(async (q) => {
      await this.editable(q, id);
      const old = await find(q, 'case_items', itemId, 'Item', true);
      if (old.case_id !== id) throw new UnprocessableEntityException('That item belongs to another case');
      const m: Row = { ...old, ...Object.fromEntries(Object.entries(b).filter(([, x]) => x !== undefined)) };
      const { lines: [l] } = await priceLines(q, 'LAB', [{ service_id: m.service_id, description: m.particulars || (m.service_id ? null : UNNAMED), quantity: m.units, unit_price: m.unit_price, discount: m.discount }]);
      const row = await q.update('case_items', itemId, { service_id: l.service_id, particulars: l.description, tooth_number: m.tooth_number, units: l.quantity, unit_price: l.unit_price, discount: l.discount, line_total: l.line_total });
      await audit(q, me, 'EDIT_ITEM', 'laboratory', 'case', id, old, row);
      return row;
    });
  }
  @Can('cases.manage') @Post(':id/attachments') @UseInterceptors(FileInterceptor('file', UPLOAD))
  async upload(@Me() me: Actor, @Param('id') id: string, @UploadedFile() f: Express.Multer.File) {
    await find(this.db, 'cases', id, 'Case');
    const row = await attach(this.db, 'case_attachments', { case_id: id }, f, me);
    await audit(this.db, me, 'UPLOAD', 'laboratory', 'case', id, null, { file_name: row.file_name });
    return row;
  }
}
@Module({ controllers: [CasesController] })
export class LaboratoryModule {}
