import { Body, Controller, Get, Headers, HttpCode, Module, Param, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { allocatedOf, balanceOf, isOpen, refundedOf, unallocatedOf } from '../common/balances';
import { Actor, Can, Me } from '../common/auth';
import { list, monthRange, printable, Query as Qs, range, today, usedFilters } from '../common/list';
import { cents, inWords, minBig, money, pkr, words } from '../common/money';
import { pdf } from '../common/pdf';
import { audit, checkMethod, find, idempotent, nextNumber } from '../common/records';
import { method, name, optDate, optUuid, positive, text, uuid, v, z } from '../common/validation';
import { Db, Q, Row } from '../database/db';
import { refreshStatus } from './invoices.module';
import { billingParty, Party, post } from './ledgers.module';

const allocation = z.object({ invoice_id: uuid, amount: positive });
const allocations = z.array(allocation).max(100).refine((a) => new Set(a.map((x) => x.invoice_id)).size === a.length, 'Each invoice can appear only once');
const create = z.object({
  payment_date: optDate, amount: positive, payment_method: method, reference_number: text(100), received_from: text(150), notes: text(),
  doctor_id: optUuid, patient_id: optUuid, allocations: allocations.default([]), auto_allocate: z.boolean().default(false),
});
const refund = z.object({ amount: positive, refund_method: method, reason: name(500), refund_date: optDate });
const SELECT = `p.*, COALESCE(d.full_name, pt.full_name) payer_name, COALESCE(d.doctor_code, pt.patient_code) payer_code, CASE WHEN p.doctor_id IS NULL THEN 'PATIENT' ELSE 'DOCTOR' END payer_type, u.full_name received_by_name, ${allocatedOf()} allocated_amount, ${refundedOf()} refunded_amount, ${unallocatedOf()} unallocated_amount`;
const FROM = 'payments p LEFT JOIN doctors d ON d.id=p.doctor_id LEFT JOIN patients pt ON pt.id=p.patient_id LEFT JOIN users u ON u.id=p.received_by';

type Allocs = { invoice_id: string; amount: string }[];
async function allocate(q: Q, me: Actor, paymentId: string, allocs: Allocs) {
  for (const a of allocs) await q.insert('payment_allocations', { payment_id: paymentId, invoice_id: a.invoice_id, allocated_amount: a.amount, created_by: me.id });
  for (const a of allocs) await refreshStatus(q, a.invoice_id);
}
/** Records money received: the payment, the invoices it settles, the payer's account and the activity log. What no invoice uses is held as an advance. */
export async function takePayment(q: Q, me: Actor, party: Party, fields: Row, allocs: Allocs = []): Promise<Row> {
  await checkMethod(q, fields.payment_method);
  const p = await q.insert('payments', { ...fields, doctor_id: party.type === 'DOCTOR' ? party.id : null, patient_id: party.type === 'PATIENT' ? party.id : null, received_by: me.id, payment_number: await nextNumber(q, 'PAYMENT') });
  await allocate(q, me, p.id, allocs);
  await post(q, me, party, { date: fields.payment_date, type: 'PAYMENT', refType: 'payment', refId: p.id, credit: cents(fields.amount), description: `Payment ${p.payment_number} (${words(fields.payment_method)})` });
  await audit(q, me, 'RECEIVE', 'payments', 'payment', p.id, null, { ...p, allocations: allocs });
  return p;
}

/** Spreads an amount over the payer's unpaid invoices, oldest first; `first` is settled before the others. */
export async function oldestFirst(q: Q, party: Party, amount: bigint, first?: string) {
  const w = party.type === 'DOCTOR' ? "invoice_type='LAB' AND doctor_id=$1" : "invoice_type='CLINIC' AND patient_id=$1";
  await q.many(`SELECT id FROM invoices WHERE ${w} AND status IN ('ISSUED','PARTIAL') ORDER BY id FOR UPDATE`, [party.id]);
  const open = await q.many(`SELECT i.id, ${balanceOf()} balance FROM invoices i WHERE ${w} AND ${isOpen()} ORDER BY invoice_date, invoice_number`, [party.id]);
  const out: { invoice_id: string; amount: string }[] = [];
  if (first) open.sort((x, y) => Number(y.id === first) - Number(x.id === first));
  for (const i of open) { if (amount <= 0n) break; const a = minBig(amount, cents(i.balance)); out.push({ invoice_id: i.id, amount: money(a) }); amount -= a; }
  return out;
}

@Controller('payments')
class PaymentsController {
  constructor(private db: Db) {}

  /** Locks the invoices (always in id order, so two payments cannot deadlock) and checks each one can take the amount. */
  private async lockInvoices(q: Q, allocs: { invoice_id: string; amount: string }[]): Promise<Row[]> {
    const ids = allocs.map((a) => a.invoice_id);
    await q.many('SELECT id FROM invoices WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids]);
    const rows = await q.many(`SELECT i.*, ${balanceOf()} balance FROM invoices i WHERE i.id = ANY($1)`, [ids]);
    for (const a of allocs) {
      const i = rows.find((r) => r.id === a.invoice_id);
      if (!i) throw new UnprocessableEntityException('Invoice not found');
      if (['DRAFT', 'VOID'].includes(i.status)) throw new UnprocessableEntityException(`Invoice ${i.invoice_number ?? '(draft)'} is ${i.status.toLowerCase()} and cannot be paid`);
      if (cents(a.amount) > cents(i.balance)) throw new UnprocessableEntityException(`Invoice ${i.invoice_number} has only ${pkr(i.balance)} left to pay`);
    }
    return rows;
  }
  private assertSameParty(invoices: Row[], party?: Party): Party | undefined {
    for (const i of invoices) {
      const p = billingParty(i as any);
      party ??= p;
      if (p.type !== party.type || p.id !== party.id) throw new UnprocessableEntityException('A payment can only settle invoices of the person who is paying');
    }
    return party;
  }
  @Can('payments.view') @Get()
  all(@Query() query: Qs, max?: number) {
    return list(this.db, query, { select: SELECT, from: FROM, lean: 'payments p', search: ['p.payment_number', ['p.doctor_id', 'doctors', ['full_name']], ['p.patient_id', 'patients', ['full_name']], 'p.reference_number'], filters: { payment_method: 'p.payment_method', status: 'p.status', doctor_id: 'p.doctor_id', patient_id: 'p.patient_id' }, date: 'p.payment_date', sort: { payment_date: 'p.payment_date', amount: 'p.amount' }, defaultSort: 'p.payment_date DESC, p.created_at DESC' }, max);
  }
  /** Prints the payments the list filters show. */
  @Can('payments.view') @Get('print')
  async printMany(@Me() me: Actor, @Query() query: Qs) {
    const items = await printable(query, 'payments', (q, max) => this.all(q, max)), sum = (k: string) => items.reduce((n, p) => n + cents(p[k]), 0n), plain = (x: string) => pkr(x).replace('Rs. ', '');
    return pdf(this.db, me, {
      type: 'PAYMENT_LIST', title: 'Payment List', left: [['From', query.from || 'First payment'], ['To', query.to || today()]],
      right: [...usedFilters(query, [['payment_method', 'Method', words(query.payment_method ?? '')], ['doctor_id', 'Doctor', items[0].payer_name], ['patient_id', 'Patient', items[0].payer_name]]), ['Printed', today()]],
      columns: [{ label: 'Receipt', key: 'payment_number', width: 0.13 }, { label: 'Date', key: 'payment_date', width: 0.13 }, { label: 'Received from', key: 'payer_name', width: 0.24 }, { label: 'Method', key: 'm', width: 0.14 }, { label: 'Received', key: 'a', width: 0.12, align: 'right' }, { label: 'Refunded', key: 'r', width: 0.12, align: 'right' }, { label: 'Advance', key: 'u', width: 0.12, align: 'right' }],
      rows: items.map((p) => ({ ...p, m: words(p.payment_method), a: plain(p.amount), r: cents(p.refunded_amount) ? plain(p.refunded_amount) : '-', u: cents(p.unallocated_amount) ? plain(p.unallocated_amount) : '-' })),
      totals: [['Payments', String(items.length)], ['Received', pkr(money(sum('amount')))], ['Refunded', pkr(money(sum('refunded_amount')))], ['Net received', pkr(money(sum('amount') - sum('refunded_amount'))), true]], notes: 'Amounts are in rupees. Advance is money not yet used for an invoice.',
    });
  }
  @Can('payments.view', 'expenses.view', 'salary.view') @Get('methods')
  async methods() { return (await this.db.one('SELECT payment_methods FROM business_settings WHERE id=1'))!.payment_methods; }
  @Can('payments.view') @Get('summary')
  async summary(@Query() query: Qs) {
    const { from, to } = range(query, monthRange());
    const by_method = await this.db.many("SELECT payment_method, sum(cash_in) received, sum(cash_out) refunded, sum(cash_in-cash_out) net FROM v_cash_movements WHERE kind IN ('PAYMENT','REFUND') AND movement_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 4 DESC", [from, to]);
    const sum = (k: string) => money(by_method.reduce((s, r) => s + cents(r[k]), 0n));
    return { from, to, received: sum('received'), refunded: sum('refunded'), net: sum('net'), by_method };
  }
  @Can('payments.view') @Get(':id')
  async one(@Param('id') id: string): Promise<Row> {
    await find(this.db, 'payments', id, 'Payment');
    const [p, allocs, refunds] = await Promise.all([
      this.db.one(`SELECT ${SELECT} FROM ${FROM} WHERE p.id=$1`, [id]),
      this.db.many(`SELECT a.*, i.invoice_number, i.invoice_date, i.total_amount, ${balanceOf()} invoice_balance FROM v_allocations a JOIN invoices i ON i.id=a.invoice_id WHERE a.payment_id=$1 ORDER BY a.created_at`, [id]),
      this.db.many('SELECT r.*, u.full_name processed_by_name FROM refunds r LEFT JOIN users u ON u.id=r.processed_by WHERE payment_id=$1 ORDER BY r.created_at', [id]),
    ]);
    return { ...p, allocations: allocs, refunds };
  }

  /** Validation, payment, allocation, invoice status, ledger and audit all commit together or not at all. */
  @Can('payments.record') @Post()
  async create(@Me() me: Actor, @Headers('idempotency-key') key: string, @Body(v(create)) b: any) {
    const { id } = await this.db.tx((q) => idempotent(q, 'payment', key, me, b, async () => {
      const { allocations: given, auto_allocate, doctor_id, patient_id, ...fields } = b;
      const payment_date = b.payment_date ?? today();
      if (payment_date > today()) throw new UnprocessableEntityException('The payment date is in the future');
      if (doctor_id && patient_id) throw new UnprocessableEntityException('A payment comes from either a doctor or a patient');
      let party: Party | undefined = doctor_id ? { type: 'DOCTOR', id: doctor_id } : patient_id ? { type: 'PATIENT', id: patient_id } : undefined;
      if (party) await find(q, party.type === 'DOCTOR' ? 'doctors' : 'patients', party.id, 'Payer');
      let allocs = given;
      if (allocs.length) party = this.assertSameParty(await this.lockInvoices(q, allocs), party);
      else if (auto_allocate && party) allocs = await oldestFirst(q, party, cents(b.amount));
      if (!party) throw new UnprocessableEntityException('Choose who is paying, or the invoices being paid');
      const allocated = allocs.reduce((s: bigint, a: any) => s + cents(a.amount), 0n);
      if (allocated > cents(b.amount)) throw new UnprocessableEntityException('The invoices add up to more than the payment');

      return (await takePayment(q, me, party, { ...fields, payment_date }, allocs)).id;
    }));
    return this.one(id);
  }

  /** Uses money already received (an advance). The ledger was credited on receipt, so nothing new is posted. */
  @Can('payments.record') @HttpCode(200) @Post(':id/allocate')
  async allocateMore(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ allocations: allocations.min(1) }))) b: any) {
    await this.db.tx(async (q) => {
      const p = await find(q, 'payments', id, 'Payment', true);
      const { unallocated_amount } = (await q.one(`SELECT ${allocatedOf()} allocated_amount, ${refundedOf()} refunded_amount, ${unallocatedOf()} unallocated_amount FROM payments p WHERE p.id=$1`, [id]))!;
      const invoices = await this.lockInvoices(q, b.allocations);
      this.assertSameParty(invoices, p.doctor_id ? { type: 'DOCTOR', id: p.doctor_id } : { type: 'PATIENT', id: p.patient_id });
      if (b.allocations.reduce((s: bigint, a: any) => s + cents(a.amount), 0n) > cents(unallocated_amount)) throw new UnprocessableEntityException(`Only ${pkr(unallocated_amount)} of this payment is unallocated`);
      await allocate(q, me, id, b.allocations);
      await audit(q, me, 'ALLOCATE', 'payments', 'payment', id, { unallocated_amount }, b);
    });
    return this.one(id);
  }

  /** Takes unallocated money first, then the most recent allocations; those invoices become owed again. */
  @Can('payments.refund') @Post(':id/refund')
  async refund(@Me() me: Actor, @Headers('idempotency-key') key: string, @Param('id') id: string, @Body(v(refund)) b: any) {
    await this.db.tx((q) => idempotent(q, 'refund', key, me, { id, ...b }, async () => {
      const p = await find(q, 'payments', id, 'Payment', true);
      const refund_date = b.refund_date ?? today();
      if (refund_date > today() || refund_date < p.payment_date) throw new UnprocessableEntityException('The refund date must be between the payment date and today');
      await checkMethod(q, b.refund_method);
      const bal = (await q.one(`SELECT ${allocatedOf()} allocated_amount, ${refundedOf()} refunded_amount, ${unallocatedOf()} unallocated_amount FROM payments p WHERE p.id=$1`, [id]))!;
      const refundable = cents(p.amount) - cents(bal.refunded_amount);
      if (cents(b.amount) > refundable) throw new UnprocessableEntityException(`Only ${pkr(money(refundable))} of this payment can be refunded`);
      await q.many('SELECT id FROM invoices WHERE id IN (SELECT invoice_id FROM payment_allocations WHERE payment_id=$1) ORDER BY id FOR UPDATE', [id]);
      const r = await q.insert('refunds', { ...b, refund_date, payment_id: id, processed_by: me.id, refund_number: await nextNumber(q, 'REFUND') });
      let left = cents(b.amount) - minBig(cents(b.amount), cents(bal.unallocated_amount));
      for (const a of await q.many('SELECT * FROM v_allocations WHERE payment_id=$1 AND net_amount > 0 ORDER BY created_at DESC, id', [id])) {
        if (left <= 0n) break;
        const take = minBig(left, cents(a.net_amount));
        await q.insert('refund_allocations', { refund_id: r.id, allocation_id: a.id, amount: money(take) });
        await refreshStatus(q, a.invoice_id);
        left -= take;
      }
      const after = (await q.one(`SELECT ${unallocatedOf()} unallocated_amount FROM payments p WHERE p.id=$1`, [id]))!;
      if (cents(after.unallocated_amount) < 0n) throw new UnprocessableEntityException('Refund exceeds the payment');
      await q.update('payments', id, { status: cents(b.amount) === refundable ? 'REFUNDED' : 'PARTIALLY_REFUNDED' });
      await post(q, me, p.doctor_id ? { type: 'DOCTOR', id: p.doctor_id } : { type: 'PATIENT', id: p.patient_id }, { date: refund_date, type: 'REFUND', refType: 'refund', refId: r.id, debit: cents(b.amount), description: `Refund ${r.refund_number} of ${p.payment_number}` });
      await audit(q, me, 'REFUND', 'payments', 'payment', id, bal, r);
      return r.id;
    }));
    return this.one(id);
  }

  @Can('payments.view') @Get(':id/receipt')
  async receipt(@Me() me: Actor, @Param('id') id: string, @Query('layout') layout?: string) {
    layout ??= (await this.db.one('SELECT receipt_layout FROM business_settings WHERE id=1'))!.receipt_layout;
    const p = await this.one(id);
    const owed = (await this.db.one('SELECT COALESCE(sum(debit-credit),0) b FROM ledger_entries WHERE doctor_id=$1 OR patient_id=$2', [p.doctor_id, p.patient_id]))!.b;
    return pdf(this.db, me, {
      type: 'RECEIPT', lab: !!p.doctor_id, words: inWords(p.amount), recordId: id, number: p.payment_number, title: 'Payment Receipt', stamp: p.status === 'POSTED' ? undefined : p.status.replace('_', ' '),
      left: [['Received from', p.received_from || p.payer_name], ['Account', `${p.payer_name} (${p.payer_code})`]], right: [['Date', p.payment_date], ['Method', words(p.payment_method)], ['Reference', p.reference_number], ['Received by', p.received_by_name]],
      columns: [{ label: 'Invoice', key: 'invoice_number', width: 0.3 }, { label: 'Invoice total', key: 't', width: 0.24, align: 'right' }, { label: 'Balance now', key: 'b', width: 0.23, align: 'right' }, { label: 'Paid here', key: 'a', width: 0.23, align: 'right' }],
      rows: p.allocations.map((a: Row) => ({ invoice_number: a.invoice_number, t: pkr(a.total_amount), b: pkr(a.invoice_balance), a: pkr(a.net_amount) })),
      totals: [['Amount received', pkr(p.amount), true], ...(cents(p.refunded_amount) ? [['Refunded', pkr(p.refunded_amount)] as [string, string]] : []), ...(cents(p.unallocated_amount) ? [['Held as advance', pkr(p.unallocated_amount)] as [string, string]] : []), ['Account balance', pkr(owed)]],
      notes: p.notes, signatures: ['@authorized'],
    }, layout === 'THERMAL' ? 'THERMAL' : 'A4');
  }
}
@Module({ controllers: [PaymentsController] })
export class PaymentsModule {}
