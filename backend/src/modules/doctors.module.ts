import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { Actor, Can, Me } from '../common/auth';
import { list, Query as Qs, today } from '../common/list';
import { dropFiles } from '../common/files';
import { audit, find, nextNumber, remove } from '../common/records';
import { email, name, optDate, phone, text, v, z } from '../common/validation';
import { Db } from '../database/db';
import { LedgerModule, LedgerService } from './ledgers.module';

const doctor = z.object({ full_name: name(), clinic_name: text(180), phone, whatsapp: phone, email, address: text(), city: text(100), affiliation_date: optDate, notes: text() });
const status = z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) });
const clinic = z.object({ clinic_name: name(180), address: text(), phone, is_primary: z.boolean().default(false) });

@Controller('doctors')
class DoctorsController {
  constructor(private db: Db, private ledger: LedgerService) {}
  @Can('doctors.view') @Get()
  all(@Query() query: Qs) {
    return list(this.db, query, { select: 'd.*', from: 'doctors d', search: ['d.full_name', 'd.doctor_code', 'd.clinic_name', 'd.phone', 'd.city'], filters: { status: 'd.status', city: 'd.city' }, sort: { full_name: 'd.full_name', created_at: 'd.created_at', doctor_code: 'd.doctor_code' }, defaultSort: 'd.created_at DESC' });
  }
  @Can('doctors.manage') @Post()
  create(@Me() me: Actor, @Body(v(doctor)) b: any) {
    return this.db.tx(async (q) => { const d = await q.insert('doctors', { ...b, doctor_code: await nextNumber(q, 'DOCTOR') }); await audit(q, me, 'CREATE', 'doctors', 'doctor', d.id, null, d); return d; });
  }
  @Can('doctors.view') @Get(':id')
  async one(@Param('id') id: string) {
    return { ...(await find(this.db, 'doctors', id, 'Doctor')), clinics: await this.db.many('SELECT * FROM doctor_clinics WHERE doctor_id=$1 ORDER BY is_primary DESC, clinic_name', [id]) };
  }
  @Can('doctors.manage') @Patch(':id')
  update(@Me() me: Actor, @Param('id') id: string, @Body(v(doctor.partial())) b: any) {
    return this.db.tx(async (q) => { const old = await find(q, 'doctors', id, 'Doctor', true); await audit(q, me, 'UPDATE', 'doctors', 'doctor', id, old, b); return q.update('doctors', id, b); });
  }
  @Can('doctors.manage') @Delete(':id')
  async remove(@Me() me: Actor, @Param('id') id: string) {
    await dropFiles(await this.db.tx((q) => remove(q, me, 'doctors', id, {
      label: 'Doctor', module: 'doctors', type: 'doctor', files: ['file_attachments', "entity_type='DOCTOR' AND entity_id=$1"], parts: [['patient_doctors', 'doctor_id=$1'], ['doctor_clinics', 'doctor_id=$1']],
      needs: [['invoices', 'doctor_id=$1', 'This doctor has invoices, so the record must stay. Use Deactivate instead.'],
        ['payments', 'doctor_id=$1', 'This doctor has payments, so the record must stay. Use Deactivate instead.'],
        ['ledger_entries', 'doctor_id=$1', 'This doctor has account entries, so the record must stay. Use Deactivate instead.'],
        ['cases', 'doctor_id=$1', 'This doctor has laboratory cases, so the record must stay. Use Deactivate instead.'],
        ['treatments', 'doctor_id=$1', 'This doctor has treatments, so the record must stay. Use Deactivate instead.'],
        ['appointments', 'doctor_id=$1', 'This doctor has appointments, so the record must stay. Use Deactivate instead.'],
        ['patient_doctors', 'doctor_id=$1 AND end_date IS NULL', 'This doctor is linked to patients. End the link on the patient page first, or use Deactivate instead.']],
    })));
    return { id };
  }
  @Can('doctors.manage') @Patch(':id/status')
  status(@Me() me: Actor, @Param('id') id: string, @Body(v(status)) b: any) { return this.update(me, id, b); }
  @Can('doctors.manage') @Post(':id/clinics')
  addClinic(@Me() me: Actor, @Param('id') id: string, @Body(v(clinic)) b: any) {
    return this.db.tx(async (q) => {
      await find(q, 'doctors', id, 'Doctor', true);
      if (b.is_primary) await q.many('UPDATE doctor_clinics SET is_primary=false WHERE doctor_id=$1', [id]);
      await audit(q, me, 'ADD_CLINIC', 'doctors', 'doctor', id, null, b);
      return q.insert('doctor_clinics', { ...b, doctor_id: id });
    });
  }
  @Can('doctors.manage') @Delete(':id/clinics/:clinicId')
  removeClinic(@Me() me: Actor, @Param('id') id: string, @Param('clinicId') clinicId: string) {
    return this.db.tx(async (q) => { const old = await q.one('SELECT * FROM doctor_clinics WHERE id=$1 AND doctor_id=$2 FOR UPDATE', [clinicId, id]); if (!old) return; await q.many('DELETE FROM doctor_clinics WHERE id=$1', [clinicId]); await audit(q, me, 'REMOVE_CLINIC', 'doctors', 'doctor', id, old); });
  }
  @Can('patients.view') @Get(':id/patients')
  patients(@Param('id') id: string, @Query() query: Qs) {
    return list(this.db, query, { select: 'p.id,p.patient_code,p.full_name,p.phone,pd.is_primary,pd.start_date,pd.end_date', from: 'patient_doctors pd JOIN patients p ON p.id=pd.patient_id', where: ['pd.doctor_id=$1'], params: [id], search: ['p.full_name', 'p.patient_code'], sort: {}, defaultSort: 'pd.start_date DESC' });
  }
  @Can('cases.view') @Get(':id/cases')
  cases(@Param('id') id: string, @Query() query: Qs) {
    return list(this.db, query, { select: 'c.*, p.full_name patient_name', from: 'cases c JOIN patients p ON p.id=c.patient_id', lean: 'cases c', where: ['c.doctor_id=$1'], params: [id], filters: { status: 'c.status' }, date: 'c.received_date', sort: {}, defaultSort: 'c.received_date DESC, c.case_number DESC' });
  }
  @Can('ledgers.view') @Get(':id/ledger') ledgerOf(@Param('id') id: string, @Query() query: Qs) { return this.ledger.get('DOCTOR', id, query); }
  @Can('ledgers.view') @Get(':id/statement') statement(@Me() me: Actor, @Param('id') id: string, @Query() query: Qs) { return this.ledger.statement(me, 'DOCTOR', id, query); }
  @Can('ledgers.view') @Get(':id/summary')
  async summary(@Param('id') id: string) {
    await find(this.db, 'doctors', id, 'Doctor');
    const c = await this.db.one("SELECT count(*) total_cases, count(*) FILTER (WHERE received_date BETWEEN $2 AND $3) cases_month FROM cases WHERE doctor_id=$1 AND status<>'CANCELLED'", [id, `${today().slice(0, 7)}-01`, today()]);
    return { ...c, ...(await this.ledger.totals('DOCTOR', id)) };
  }
}
@Module({ imports: [LedgerModule], controllers: [DoctorsController] })
export class DoctorsModule {}
