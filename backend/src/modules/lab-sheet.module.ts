import { BadRequestException, Controller, Get, Module, Param, Query, StreamableFile } from '@nestjs/common';
import { Actor, Can, Me } from '../common/auth';
import { BLANK, renderSheet, Sheet, SheetRow } from '../common/lab-sheet';
import { today } from '../common/list';
import { cents, money, words } from '../common/money';
import { find } from '../common/records';
import { plainText } from '../common/teeth';
import { Db } from '../database/db';

/** The laboratory's monthly sheet for one doctor. Built from the ledger, so its balance always equals the doctor's account. */
@Controller('doctors/:id/lab-sheet')
class LabSheetController {
  constructor(private db: Db) {}
  @Can('ledgers.view') @Get()
  async sheet(@Param('id') id: string, @Query('month') month = today().slice(0, 7)): Promise<Sheet> {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('month must be YYYY-MM');
    const d = await find(this.db, 'doctors', id, 'Doctor');
    const [y, m] = month.split('-').map(Number), from = `${month}-01`, to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const [open, entries, items, unbilled] = await Promise.all([
      this.db.one('SELECT COALESCE(sum(debit-credit),0) b FROM ledger_entries WHERE doctor_id=$1 AND transaction_date<$2', [id, from]),
      // Free work (a remake at no charge) has no ledger entry but still belongs on the sheet.
      this.db.many(`SELECT * FROM (
          SELECT transaction_date date, transaction_type type, reference_id, debit, credit, description, created_at FROM ledger_entries WHERE doctor_id=$1 AND transaction_date BETWEEN $2 AND $3
          UNION ALL SELECT invoice_date, 'INVOICE', id, 0, 0, NULL, issued_at FROM invoices WHERE invoice_type='LAB' AND doctor_id=$1 AND total_amount=0 AND issued_at IS NOT NULL AND status<>'VOID' AND invoice_date BETWEEN $2 AND $3) e
        ORDER BY date, created_at`, [id, from, to]),
      this.db.many(`SELECT i.id invoice_id, i.invoice_number, i.discount_amount invoice_discount, c.case_number, p.full_name patient, x.description, x.tooth_number, trim_scale(x.quantity)::text units, x.unit_price, x.line_total
        FROM invoices i JOIN invoice_items x ON x.invoice_id=i.id JOIN patients p ON p.id=i.patient_id LEFT JOIN cases c ON c.id=i.case_id
        WHERE i.invoice_type='LAB' AND i.doctor_id=$1 AND i.issued_at IS NOT NULL AND i.invoice_date BETWEEN $2 AND $3 ORDER BY i.invoice_number, x.position`, [id, from, to]),
      this.db.many(`SELECT c.id, c.case_number FROM cases c WHERE c.doctor_id=$1 AND c.received_date BETWEEN $2 AND $3 AND c.status<>'CANCELLED'
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.case_id=c.id AND i.status<>'VOID' AND i.issued_at IS NOT NULL) ORDER BY c.case_number`, [id, from, to]),
    ]);
    let run = cents(open!.b), work = 0n, received = 0n;
    const rows: SheetRow[] = [], numbers: string[] = [];
    const add = (r: Omit<SheetRow, 'balance'>) => { work += cents(r.price); received += cents(r.received); run += cents(r.price) - cents(r.received); rows.push({ ...r, balance: money(run) }); };
    for (const e of entries) {
      const base = { date: e.date as string };
      if (e.type === 'INVOICE') {
        const own = items.filter((x) => x.invoice_id === e.reference_id);
        for (const x of own) add({ ...base, case_number: x.case_number, units: x.units, particulars: plainText(x.description, x.tooth_number), teeth: x.tooth_number, patient: x.patient, unit_price: x.unit_price, price: x.line_total });
        if (own.length) numbers.push(own[0].invoice_number);
        if (own.length && cents(own[0].invoice_discount)) add({ ...base, case_number: own[0].case_number, particulars: 'Discount', patient: own[0].patient, price: money(-cents(own[0].invoice_discount)) });
      } else if (e.type === 'PAYMENT' || e.type === 'REFUND') add({ ...base, particulars: e.description.replace(/\(([A-Z_]+)\)/, (_: string, c: string) => `(${words(c)})`), received: money(cents(e.credit) - cents(e.debit)) });
      else add({ ...base, particulars: e.description, price: money(cents(e.debit) - cents(e.credit)) });
    }
    return {
      doctor: { id, name: d.full_name, code: d.doctor_code }, month, month_label: new Date(`${from}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), printed_on: today(),
      first_invoice: numbers[0] ?? null, last_invoice: numbers.length > 1 ? numbers[numbers.length - 1] : null,
      opening_balance: money(cents(open!.b)), total_work: money(work), total_received: money(received), closing_balance: money(run), rows, unbilled: unbilled as Sheet['unbilled'],
    };
  }
  @Can('ledgers.view') @Get('pdf')
  async pdf(@Me() me: Actor, @Param('id') id: string, @Query('month') month?: string) {
    const s = await this.sheet(id, month);
    const buf = await renderSheet(s, (await this.db.one('SELECT * FROM business_settings WHERE id=1'))!);
    await this.db.insert('document_history', { document_type: 'LAB_SHEET', record_id: id, document_number: `${s.doctor.code} ${s.month}`, layout: 'A4', generated_by: me.id });
    return new StreamableFile(buf, { type: 'application/pdf', length: buf.length, disposition: `inline; filename="${s.doctor.code}-${s.month}.pdf"` });
  }
}
@Controller('lab-sheet')
class BlankSheetController {
  constructor(private db: Db) {}
  @Can('ledgers.view') @Get('blank')
  async blank() {
    const buf = await renderSheet(BLANK, (await this.db.one('SELECT * FROM business_settings WHERE id=1'))!);
    return new StreamableFile(buf, { type: 'application/pdf', length: buf.length, disposition: 'inline; filename="blank-monthly-sheet.pdf"' });
  }
}
@Module({ controllers: [LabSheetController, BlankSheetController] })
export class LabSheetModule {}
