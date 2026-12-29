import { Injectable, Module } from '@nestjs/common';
import type { Actor } from '../common/auth';
import { Query as Qs, range } from '../common/list';
import { cents, money, pkr } from '../common/money';
import { pdf } from '../common/pdf';
import { find } from '../common/records';
import { Db, Q, Row } from '../database/db';

export type LedgerType = 'DOCTOR' | 'PATIENT';
export interface Party { type: LedgerType; id: string }
/** LAB work is billed to the referring doctor, CLINIC work to the patient. */
export const billingParty = (i: { invoice_type: string; doctor_id: string | null; patient_id: string }): Party =>
  i.invoice_type === 'LAB' ? { type: 'DOCTOR', id: i.doctor_id! } : { type: 'PATIENT', id: i.patient_id };

export async function post(q: Q, me: Actor, party: Party, e: { date: string; type: string; refType: string; refId: string; debit?: bigint; credit?: bigint; description: string }) {
  const debit = e.debit ?? 0n, credit = e.credit ?? 0n;
  if (debit === 0n && credit === 0n) return;
  await q.insert('ledger_entries', {
    ledger_type: party.type, doctor_id: party.type === 'DOCTOR' ? party.id : null, patient_id: party.type === 'PATIENT' ? party.id : null,
    transaction_date: e.date, transaction_type: e.type, reference_type: e.refType, reference_id: e.refId,
    debit: money(debit), credit: money(credit), description: e.description, created_by: me.id,
  });
}

@Injectable()
export class LedgerService {
  constructor(private db: Db) {}
  private col(t: LedgerType) { return t === 'DOCTOR' ? 'doctor_id' : 'patient_id'; }

  async totals(type: LedgerType, id: string) {
    return this.db.one(
      `SELECT COALESCE(sum(debit) FILTER (WHERE transaction_type='INVOICE'),0) - COALESCE(sum(credit) FILTER (WHERE transaction_type='INVOICE_VOID'),0) AS total_charged,
         COALESCE(sum(credit) FILTER (WHERE transaction_type='PAYMENT'),0) - COALESCE(sum(debit) FILTER (WHERE transaction_type='REFUND'),0) AS total_paid,
         COALESCE(sum(credit) FILTER (WHERE transaction_type='CREDIT_NOTE'),0) AS total_credits, COALESCE(sum(debit-credit),0) AS balance
       FROM ledger_entries WHERE ${this.col(type)}=$1`, [id]);
  }

  /** Opening balance is everything posted before the period; the running balance continues from it. */
  async get(type: LedgerType, id: string, query: Qs) {
    const { from, to } = range(query);
    const party = await find(this.db, type === 'DOCTOR' ? 'doctors' : 'patients', id, type === 'DOCTOR' ? 'Doctor' : 'Patient');
    const c = this.col(type);
    const opening = (await this.db.one(`SELECT COALESCE(sum(debit-credit),0) b FROM ledger_entries WHERE ${c}=$1 AND $2::date IS NOT NULL AND transaction_date < $2::date`, [id, from ?? null]))!.b;
    const rows = await this.db.many(
      `SELECT id,transaction_date,transaction_type,reference_type,reference_id,debit,credit,description FROM ledger_entries
       WHERE ${c}=$1 AND ($2::date IS NULL OR transaction_date >= $2::date) AND ($3::date IS NULL OR transaction_date <= $3::date) ORDER BY transaction_date, entry_no`, [id, from ?? null, to ?? null]);
    let run = cents(opening), debit = 0n, credit = 0n;
    const entries = rows.map((r) => { run += cents(r.debit) - cents(r.credit); debit += cents(r.debit); credit += cents(r.credit); return { ...r, balance: money(run) } as Row; });
    return {
      party: { id, type, name: party.full_name, code: party.doctor_code ?? party.patient_code, clinic_name: party.clinic_name, phone: party.phone },
      from: from ?? null, to: to ?? null, opening_balance: money(cents(opening)), total_debit: money(debit), total_credit: money(credit), closing_balance: money(run), entries,
    };
  }

  async statement(me: Actor, type: LedgerType, id: string, query: Qs) {
    const l = await this.get(type, id, query);
    return pdf(this.db, me, {
      type: `${type}_STATEMENT`, lab: type === 'DOCTOR', recordId: id, title: type === 'DOCTOR' ? 'Doctor Statement' : 'Patient Statement', number: l.party.code,
      left: [['Name', l.party.name], ...(l.party.clinic_name ? [['Clinic', l.party.clinic_name] as [string, unknown]] : []), ['Phone', l.party.phone]],
      right: [['From', l.from ?? 'Beginning'], ['To', l.to ?? 'Today'], ['Opening balance', pkr(l.opening_balance)]],
      columns: [{ label: 'Date', key: 'transaction_date', width: 0.13 }, { label: 'Details', key: 'description', width: 0.39 }, { label: 'Charges', key: 'd', width: 0.16, align: 'right' }, { label: 'Credits', key: 'c', width: 0.16, align: 'right' }, { label: 'Balance', key: 'b', width: 0.16, align: 'right' }],
      rows: l.entries.map((e) => ({ ...e, d: cents(e.debit) ? pkr(e.debit) : '', c: cents(e.credit) ? pkr(e.credit) : '', b: pkr(e.balance) })),
      totals: [['Opening balance', pkr(l.opening_balance)], ['Charges', pkr(l.total_debit)], ['Payments / credits', pkr(l.total_credit)], ['Closing balance', pkr(l.closing_balance), true]],
      notes: cents(l.closing_balance) < 0n ? 'A negative balance is money held in advance.' : null, signatures: ['@authorized'],
    });
  }
}
@Module({ providers: [LedgerService], exports: [LedgerService] })
export class LedgerModule {}
