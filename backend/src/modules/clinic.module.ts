import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { Actor, Can, Me } from '../common/auth';
import { list, Query as Qs } from '../common/list';
import { dropFiles } from '../common/files';
import { audit, find, findActive, remove } from '../common/records';
import { name, optAmount, optDate, optUuid, quantity, text, uuid, v, z } from '../common/validation';
import { Db, Q } from '../database/db';
import { priceLines } from './services.module';

const item = z.object({ service_id: uuid, quantity: quantity.default('1'), unit_price: optAmount, discount: optAmount });
const fields = {
  patient_id: uuid, doctor_id: uuid, appointment_id: optUuid, treatment_date: optDate.transform((d) => d ?? undefined), treatment_name: name(180), tooth_number: text(160),
  description: text(5000), notes: text(5000), status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(), items: z.array(item).max(50).optional(),
};
const create = z.object(fields);
const update = z.object(fields).omit({ patient_id: true }).partial();
const SELECT = `t.*, p.full_name patient_name, p.patient_code, d.full_name doctor_name,
  COALESCE((SELECT sum(line_total) FROM treatment_items ti WHERE ti.treatment_id=t.id),0)::numeric(14,2) total,
  EXISTS (SELECT 1 FROM invoices i WHERE i.treatment_id=t.id AND i.status<>'VOID') invoiced`;
const FROM = 'treatments t JOIN patients p ON p.id=t.patient_id JOIN doctors d ON d.id=t.doctor_id';

@Controller('treatments')
class TreatmentsController {
  constructor(private db: Db) {}
  private async setItems(q: Q, id: string, items: any[]) {
    const { lines } = await priceLines(q, 'CLINIC', items);
    await q.many('DELETE FROM treatment_items WHERE treatment_id=$1', [id]);
    for (const { description, ...l } of lines) await q.insert('treatment_items', { ...l, treatment_id: id });
  }
  private async checkAppointment(q: Q, appointmentId: string | null | undefined, patientId: string) {
    if (appointmentId && (await find(q, 'appointments', appointmentId, 'Appointment')).patient_id !== patientId) throw new UnprocessableEntityException('That appointment belongs to another patient');
  }
  @Can('treatments.view') @Get()
  all(@Query() query: Qs) {
    return list(this.db, query, { select: SELECT, from: FROM, lean: 'treatments t', search: [['t.patient_id', 'patients', ['full_name', 'patient_code']], 't.treatment_name', ['t.doctor_id', 'doctors', ['full_name']]], filters: { status: 't.status', doctor_id: 't.doctor_id', patient_id: 't.patient_id' }, date: 't.treatment_date', sort: { treatment_date: 't.treatment_date' }, defaultSort: 't.treatment_date DESC, t.created_at DESC' });
  }
  @Can('treatments.view') @Get('patient/:patientId') byPatient(@Param('patientId') patient_id: string, @Query() query: Qs) { return this.all({ ...query, patient_id }); }
  @Can('treatments.view') @Get(':id')
  async one(@Param('id') id: string) {
    await find(this.db, 'treatments', id, 'Treatment');
    const [t, items, notes] = await Promise.all([
      this.db.one(`SELECT ${SELECT} FROM ${FROM} WHERE t.id=$1`, [id]),
      this.db.many('SELECT ti.*, s.service_name FROM treatment_items ti JOIN services s ON s.id=ti.service_id WHERE treatment_id=$1', [id]),
      this.db.many('SELECT n.*, u.full_name author FROM treatment_notes n LEFT JOIN users u ON u.id=n.created_by WHERE treatment_id=$1 ORDER BY n.created_at', [id]),
    ]);
    return { ...t, items, clinical_notes: notes };
  }
  @Can('treatments.manage') @Post()
  async create(@Me() me: Actor, @Body(v(create)) { items, ...b }: any) {
    const id = await this.db.tx(async (q) => {
      await findActive(q, 'patients', b.patient_id); await findActive(q, 'doctors', b.doctor_id);
      await this.checkAppointment(q, b.appointment_id, b.patient_id);
      const t = await q.insert('treatments', { ...b, created_by: me.id });
      if (items) await this.setItems(q, t.id, items);
      await audit(q, me, 'CREATE', 'clinic', 'treatment', t.id, null, { ...b, items });
      return t.id;
    });
    return this.one(id);
  }
  @Can('treatments.manage') @Patch(':id')
  async update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) { items, ...b }: any) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'treatments', id, 'Treatment', true);
      if (b.doctor_id && b.doctor_id !== old.doctor_id) await findActive(q, 'doctors', b.doctor_id);
      await this.checkAppointment(q, b.appointment_id, old.patient_id);
      if (items) {
        if (await q.one("SELECT 1 FROM invoices WHERE treatment_id=$1 AND status<>'VOID'", [id])) throw new UnprocessableEntityException('Billed items cannot be changed after invoicing');
        await this.setItems(q, id, items);
      }
      await q.update('treatments', id, b);
      await audit(q, me, 'UPDATE', 'clinic', 'treatment', id, old, { ...b, items });
    });
    return this.one(id);
  }
  @Can('treatments.manage') @Delete(':id')
  async remove(@Me() me: Actor, @Param('id') id: string) {
    await dropFiles(await this.db.tx((q) => remove(q, me, 'treatments', id, {
      label: 'Treatment', module: 'clinic', type: 'treatment', files: ['file_attachments', "entity_type='TREATMENT' AND entity_id=$1"], parts: [['treatment_items', 'treatment_id=$1']],
      needs: [['invoices', "treatment_id=$1 AND status<>'VOID'", 'This treatment has an invoice. Delete the invoice first.'], ['invoices', 'treatment_id=$1', 'This treatment had an invoice that was deleted, so it must stay on record. Edit it and set the status to Cancelled instead.'],
        ['treatment_notes', 'treatment_id=$1', 'This treatment has clinical notes, which must stay on record. Edit it and set the status to Cancelled instead.']],
    })));
    return { id };
  }
  @Can('treatments.manage') @Post(':id/notes')
  note(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ note: name(5000) }))) b: any) {
    return this.db.tx(async (q) => { await find(q, 'treatments', id, 'Treatment'); await audit(q, me, 'ADD_NOTE', 'clinic', 'treatment', id); return q.insert('treatment_notes', { treatment_id: id, note: b.note, created_by: me.id }); });
  }
}
@Module({ controllers: [TreatmentsController] })
export class ClinicModule {}
