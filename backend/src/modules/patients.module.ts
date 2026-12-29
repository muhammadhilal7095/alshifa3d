import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, Headers, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { balanceOf, paidOn } from '../common/balances';
import { Actor, Can, Me } from '../common/auth';
import { list, Query as Qs, today } from '../common/list';
import { dropFiles } from '../common/files';
import { audit, find, findActive, idempotent, nextNumber, remove } from '../common/records';
import { method, name, optDate, optUuid, phone, positive, text, uuid, v, z } from '../common/validation';
import { Db, Q, Row } from '../database/db';
import { LedgerModule, LedgerService } from './ledgers.module';
import { takePayment } from './payments.module';

const fields = {
  full_name: name(), father_name: text(150), gender: z.preprocess((x) => x || null, z.enum(['MALE', 'FEMALE', 'OTHER']).nullable()).optional(), date_of_birth: optDate,
  phone, address: text(), medical_notes: text(5000), registration_date: optDate.transform((d) => d ?? undefined), status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
};
const create = z.object({ ...fields, doctor_id: optUuid, allow_duplicate: z.boolean().default(false), payment: z.object({ amount: positive, payment_method: method }).nullish() });
const update = z.object(fields).partial();
const link = z.object({ doctor_id: uuid, is_primary: z.boolean().default(false), notes: text() });

/** Same name with the same phone (or the same father, when there is no phone) needs explicit confirmation. */
export async function registerPatient(q: Q, me: Actor, { doctor_id, allow_duplicate, ...b }: any): Promise<Row> {
  if (!allow_duplicate) {
    const dup = await q.one(
      `SELECT patient_code, full_name FROM patients WHERE lower(full_name)=lower($1)
         AND (($2::text IS NOT NULL AND right(regexp_replace(phone,'[^0-9]','','g'),10)=right(regexp_replace($2::text,'[^0-9]','','g'),10)) OR ($2::text IS NULL AND $3::text IS NOT NULL AND lower(father_name)=lower($3)))`,
      [b.full_name, b.phone ?? null, b.father_name ?? null]);
    if (dup) throw new ConflictException({ message: `This looks like ${dup.full_name} (${dup.patient_code}), who is already registered`, errors: [{ field: 'allow_duplicate', message: 'Confirm to register anyway' }] });
  }
  const p = await q.insert('patients', { ...b, patient_code: await nextNumber(q, 'PATIENT') });
  if (doctor_id) { await findActive(q, 'doctors', doctor_id); await q.insert('patient_doctors', { patient_id: p.id, doctor_id, is_primary: true }); }
  await audit(q, me, 'CREATE', 'patients', 'patient', p.id, null, p);
  return p;
}

@Controller('patients')
class PatientsController {
  constructor(private db: Db, private ledger: LedgerService) {}
  @Can('patients.view') @Get()
  all(@Query() query: Qs) {
    return list(this.db, query, {
      select: 'p.*, d.full_name primary_doctor', from: 'patients p LEFT JOIN patient_doctors pd ON pd.patient_id=p.id AND pd.is_primary AND pd.end_date IS NULL LEFT JOIN doctors d ON d.id=pd.doctor_id',
      lean: 'patients p', search: ['p.full_name', 'p.patient_code', 'p.phone', 'p.father_name'], filters: { status: 'p.status', gender: 'p.gender' }, date: 'p.registration_date',
      sort: { full_name: 'p.full_name', created_at: 'p.created_at', patient_code: 'p.patient_code' }, defaultSort: 'p.created_at DESC',
    });
  }
  @Can('patients.create') @Post()
  async create(@Me() me: Actor, @Headers('idempotency-key') key: string, @Body(v(create)) { payment, ...b }: any) {
    if (!payment) return this.db.tx((q) => registerPatient(q, me, b));
    // Money taken at the desk: the patient and the payment are saved together, once.
    if (!me.permissions.includes('payments.record')) throw new ForbiddenException('You do not have permission to receive payments');
    const { id } = await this.db.tx((q) => idempotent(q, 'patient', key, me, { ...b, payment }, async () => {
      const p = await registerPatient(q, me, b);
      await takePayment(q, me, { type: 'PATIENT', id: p.id }, { ...payment, payment_date: today() });
      return p.id;
    }));
    return { ...(await find(this.db, 'patients', id, 'Patient')), payment: await this.db.one('SELECT id, payment_number, payment_date, payment_method, amount FROM payments WHERE patient_id=$1 ORDER BY created_at LIMIT 1', [id]) };
  }
  @Can('patients.view') @Get(':id')
  async one(@Param('id') id: string) {
    return {
      ...(await find(this.db, 'patients', id, 'Patient')),
      doctors: await this.db.many('SELECT pd.*, d.full_name, d.doctor_code, d.clinic_name FROM patient_doctors pd JOIN doctors d ON d.id=pd.doctor_id WHERE pd.patient_id=$1 ORDER BY pd.end_date DESC NULLS FIRST, pd.is_primary DESC', [id]),
    };
  }
  @Can('patients.update') @Patch(':id')
  update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) b: any) {
    return this.db.tx(async (q) => { const old = await find(q, 'patients', id, 'Patient', true); await audit(q, me, 'UPDATE', 'patients', 'patient', id, old, b); return q.update('patients', id, b); });
  }
  @Can('patients.update') @Delete(':id')
  async remove(@Me() me: Actor, @Param('id') id: string) {
    await dropFiles(await this.db.tx((q) => remove(q, me, 'patients', id, {
      label: 'Patient', module: 'patients', type: 'patient', files: ['file_attachments', "entity_type='PATIENT' AND entity_id=$1"], parts: [['patient_doctors', 'patient_id=$1']],
      needs: [['invoices', 'patient_id=$1', 'This patient has invoices, so the record must stay. Use Deactivate instead.'],
        ['payments', 'patient_id=$1', 'This patient has payments, so the record must stay. Use Deactivate instead.'],
        ['ledger_entries', 'patient_id=$1', 'This patient has account entries, so the record must stay. Use Deactivate instead.'],
        ['cases', 'patient_id=$1', 'This patient has laboratory cases, so the record must stay. Use Deactivate instead.'],
        ['treatments', 'patient_id=$1', 'This patient has treatments, so the record must stay. Use Deactivate instead.'],
        ['appointments', 'patient_id=$1', 'This patient has appointments, so the record must stay. Use Deactivate instead.']],
    })));
    return { id };
  }
  /** One timeline, limited to the parts the caller may see. */
  @Can('patients.view') @Get(':id/history')
  async history(@Me() me: Actor, @Param('id') id: string) {
    await find(this.db, 'patients', id, 'Patient');
    const parts: [string, string][] = [
      ['appointments.view', "SELECT 'APPOINTMENT' kind, id, appointment_date AS date, appointment_number AS reference, appointment_type AS title, status, NULL::numeric amount, created_at FROM appointments WHERE patient_id=$1"],
      ['treatments.view', "SELECT 'TREATMENT' kind, id, treatment_date AS date, tooth_number AS reference, treatment_name AS title, status, NULL::numeric amount, created_at FROM treatments WHERE patient_id=$1"],
      ['cases.view', "SELECT 'CASE' kind, id, received_date AS date, case_number AS reference, COALESCE(case_type,'Laboratory case') AS title, status, NULL::numeric amount, created_at FROM cases WHERE patient_id=$1"],
      ['invoices.view', "SELECT 'INVOICE' kind, id, invoice_date AS date, invoice_number AS reference, invoice_type||' invoice' AS title, status, total_amount amount, created_at FROM invoices WHERE patient_id=$1"],
      ['payments.view', "SELECT 'PAYMENT' kind, id, payment_date AS date, payment_number AS reference, 'Payment received' AS title, status, amount, created_at FROM payments WHERE patient_id=$1"],
    ];
    const allowed = parts.filter(([p]) => me.permissions.includes(p)).map(([, s]) => s);
    if (!allowed.length) return [];
    return this.db.many(`SELECT * FROM (${allowed.join(' UNION ALL ')}) t ORDER BY date DESC, created_at DESC LIMIT 300`, [id]);
  }
  @Can('cases.view') @Get(':id/cases')
  cases(@Param('id') id: string, @Query() query: Qs) {
    return list(this.db, query, { select: 'c.*, d.full_name doctor_name', from: 'cases c JOIN doctors d ON d.id=c.doctor_id', where: ['c.patient_id=$1'], params: [id], sort: {}, defaultSort: 'c.received_date DESC' });
  }
  @Can('treatments.view') @Get(':id/treatments')
  treatments(@Param('id') id: string, @Query() query: Qs) {
    return list(this.db, query, { select: 't.*, d.full_name doctor_name', from: 'treatments t JOIN doctors d ON d.id=t.doctor_id', where: ['t.patient_id=$1'], params: [id], sort: {}, defaultSort: 't.treatment_date DESC' });
  }
  @Can('invoices.view') @Get(':id/invoices')
  invoices(@Param('id') id: string, @Query() query: Qs) {
    return list(this.db, query, { select: `i.*, ${paidOn()} paid_amount, ${balanceOf()} balance`, from: 'invoices i', lean: 'invoices i', where: ['i.patient_id=$1', "i.status<>'VOID'"], params: [id], sort: {}, defaultSort: 'i.invoice_date DESC, i.created_at DESC' });
  }
  @Can('payments.view') @Get(':id/payments')
  payments(@Param('id') id: string, @Query() query: Qs) {
    return list(this.db, query, { select: 'p.*', from: 'payments p', where: ['p.patient_id=$1'], params: [id], sort: {}, defaultSort: 'p.payment_date DESC, p.created_at DESC' });
  }
  @Can('ledgers.view') @Get(':id/ledger') ledgerOf(@Param('id') id: string, @Query() query: Qs) { return this.ledger.get('PATIENT', id, query); }
  @Can('ledgers.view') @Get(':id/statement') statement(@Me() me: Actor, @Param('id') id: string, @Query() query: Qs) { return this.ledger.statement(me, 'PATIENT', id, query); }

  @Can('patients.update') @Post(':id/doctors')
  linkDoctor(@Me() me: Actor, @Param('id') id: string, @Body(v(link)) b: any) {
    return this.db.tx(async (q) => {
      await find(q, 'patients', id, 'Patient', true); await findActive(q, 'doctors', b.doctor_id);
      if (b.is_primary) await q.many('UPDATE patient_doctors SET is_primary=false WHERE patient_id=$1 AND end_date IS NULL', [id]);
      await audit(q, me, 'LINK_DOCTOR', 'patients', 'patient', id, null, b);
      return q.insert('patient_doctors', { ...b, patient_id: id });
    });
  }
  @Can('patients.update') @Delete(':id/doctors/:doctorId')
  unlink(@Me() me: Actor, @Param('id') id: string, @Param('doctorId') doctorId: string) {
    return this.db.tx(async (q) => {
      const old = await q.one('SELECT id, start_date FROM patient_doctors WHERE patient_id=$1 AND doctor_id=$2 AND end_date IS NULL FOR UPDATE', [id, doctorId]);
      if (!old) throw new NotFoundException('This doctor is not currently linked');
      const r = await q.update('patient_doctors', old.id, { end_date: old.start_date > today() ? old.start_date : today(), is_primary: false });
      await audit(q, me, 'UNLINK_DOCTOR', 'patients', 'patient', id, null, { doctor_id: doctorId });
      return r;
    });
  }
}
@Module({ imports: [LedgerModule], controllers: [PatientsController] })
export class PatientsModule {}
