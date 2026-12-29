import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Module, Param, Patch, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { Actor, Can, Me } from '../common/auth';
import { list, Query as Qs, range, today } from '../common/list';
import { audit, find, findActive, nextNumber } from '../common/records';
import { date, name, optUuid, text, time, uuid, v, z } from '../common/validation';
import { Db, Q, Row } from '../database/db';

const fields = { patient_id: uuid, doctor_id: optUuid, appointment_date: date, start_time: time, end_time: time, appointment_type: name(50).default('Consultation'), reason: text(), notes: text(), override_conflict: z.boolean().default(false) };
const create = z.object(fields);
const update = z.object({ ...fields, appointment_type: name(50), override_conflict: z.boolean() }).partial();
const FLOW: Record<string, string[]> = {
  SCHEDULED: ['CONFIRMED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW'], CONFIRMED: ['CHECKED_IN', 'CANCELLED', 'NO_SHOW'], CHECKED_IN: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED'], COMPLETED: [], CANCELLED: [], NO_SHOW: ['SCHEDULED'],
};
const status = z.object({ status: z.enum(Object.keys(FLOW) as [string, ...string[]]), notes: text() });
const SELECT = 'a.*, p.full_name patient_name, p.patient_code, p.phone patient_phone, d.full_name doctor_name';
const FROM = 'appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN doctors d ON d.id=a.doctor_id';

@Controller('appointments')
class AppointmentsController {
  constructor(private db: Db) {}

  /** Serialises bookings per dentist and day, then checks for a clash. The exclusion constraint is the second line of defence. */
  private async guardSlot(q: Q, me: Actor, a: Row, override: boolean): Promise<boolean> {
    if (a.start_time >= a.end_time) throw new BadRequestException('End time must be after the start time');
    if (!a.doctor_id) return false;
    await q.lock(`appt:${a.doctor_id}:${a.appointment_date}`);
    const clash = await q.one(
      `SELECT a.appointment_number, left(a.start_time::text,5) s, left(a.end_time::text,5) e, p.full_name FROM appointments a JOIN patients p ON p.id=a.patient_id
       WHERE a.doctor_id=$1 AND a.appointment_date=$2 AND a.status NOT IN ('CANCELLED','NO_SHOW') AND a.start_time < $4 AND a.end_time > $3 AND a.id IS DISTINCT FROM $5::uuid LIMIT 1`,
      [a.doctor_id, a.appointment_date, a.start_time, a.end_time, a.id ?? null]);
    if (!clash) return false;
    if (!override) throw new ConflictException({ message: `This dentist is booked ${clash.s}-${clash.e} with ${clash.full_name}`, errors: [{ field: 'override_conflict', message: 'Overlaps another appointment' }] });
    if (!me.permissions.includes('appointments.override')) throw new ForbiddenException('You are not allowed to double-book a dentist');
    return true;
  }

  @Can('appointments.view') @Get()
  all(@Query() query: Qs) {
    return list(this.db, query, { select: SELECT, from: FROM, lean: 'appointments a', search: ['a.appointment_number', ['a.patient_id', 'patients', ['full_name', 'phone']]], filters: { status: 'a.status', doctor_id: 'a.doctor_id', patient_id: 'a.patient_id' }, date: 'a.appointment_date', sort: { appointment_date: 'a.appointment_date' }, defaultSort: 'a.appointment_date DESC, a.start_time DESC' });
  }
  @Can('appointments.view') @Get('calendar')
  calendar(@Query() query: Qs) {
    const { from, to } = range(query, { from: today(), to: today() });
    if (Date.parse(to!) - Date.parse(from!) > 62 * 86400_000) throw new BadRequestException('The calendar covers at most 62 days at a time');
    const params: unknown[] = [from, to];
    let w = '';
    for (const [k, col] of [['doctor_id', 'a.doctor_id'], ['status', 'a.status']]) if (query[k]) { params.push(query[k]!.split(',')); w += ` AND ${col}::text = ANY($${params.length})`; }
    return this.db.many(`SELECT ${SELECT} FROM ${FROM} WHERE a.appointment_date BETWEEN $1 AND $2${w} ORDER BY a.appointment_date, a.start_time`, params);
  }
  @Can('appointments.view') @Get('availability')
  async availability(@Query(v(z.object({ doctor_id: uuid, date }))) query: { doctor_id: string; date: string }) {
    const b = (await this.db.one('SELECT clinic_open, clinic_close, slot_minutes FROM business_settings WHERE id=1'))!;
    const busy = await this.db.many("SELECT start_time, end_time FROM appointments WHERE doctor_id=$1 AND appointment_date=$2 AND status NOT IN ('CANCELLED','NO_SHOW')", [query.doctor_id, query.date]);
    const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    const slots: Row[] = [];
    for (let at = minutes(b.clinic_open), end = at + b.slot_minutes; end <= minutes(b.clinic_close); at = end, end += b.slot_minutes)
      if (!busy.some((x) => minutes(x.start_time) < end && minutes(x.end_time) > at)) slots.push({ start_time: clock(at), end_time: clock(end) });
    return { ...query, slots };
  }
  @Can('appointments.view') @Get(':id')
  async one(@Param('id') id: string) { await find(this.db, 'appointments', id, 'Appointment'); return this.db.one(`SELECT ${SELECT} FROM ${FROM} WHERE a.id=$1`, [id]); }

  @Can('appointments.manage') @Post()
  create(@Me() me: Actor, @Body(v(create)) { override_conflict, ...b }: any) {
    return this.db.tx(async (q) => {
      await findActive(q, 'patients', b.patient_id);
      if (b.doctor_id) await findActive(q, 'doctors', b.doctor_id);
      const overlap_override = await this.guardSlot(q, me, b, override_conflict);
      const a = await q.insert('appointments', { ...b, overlap_override, created_by: me.id, appointment_number: await nextNumber(q, 'APPOINTMENT') });
      await audit(q, me, overlap_override ? 'CREATE_OVERRIDE' : 'CREATE', 'appointments', 'appointment', a.id, null, a);
      return a;
    });
  }
  @Can('appointments.manage') @Patch(':id')
  update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) { override_conflict, ...b }: any) {
    return this.db.tx(async (q) => {
      const old = await find(q, 'appointments', id, 'Appointment', true);
      if (['COMPLETED', 'CANCELLED'].includes(old.status)) throw new UnprocessableEntityException('Completed or cancelled appointments cannot be edited');
      if (b.patient_id && b.patient_id !== old.patient_id) await findActive(q, 'patients', b.patient_id);
      if (b.doctor_id && b.doctor_id !== old.doctor_id) await findActive(q, 'doctors', b.doctor_id);
      const moved = ['doctor_id', 'appointment_date', 'start_time', 'end_time'].some((k) => b[k] !== undefined);
      const extra = moved && old.status !== 'NO_SHOW' ? { overlap_override: await this.guardSlot(q, me, { ...old, ...b }, !!override_conflict) } : {};
      await audit(q, me, 'UPDATE', 'appointments', 'appointment', id, old, b);
      return q.update('appointments', id, { ...b, ...extra });
    });
  }
  @Can('appointments.manage') @Patch(':id/status')
  status(@Me() me: Actor, @Param('id') id: string, @Body(v(status)) b: { status: string; notes?: string | null }) {
    return this.db.tx(async (q) => {
      const old = await find(q, 'appointments', id, 'Appointment', true);
      if (!FLOW[old.status].includes(b.status)) throw new UnprocessableEntityException(`An appointment cannot go from ${old.status} to ${b.status}`);
      if (old.status === 'NO_SHOW') await this.guardSlot(q, me, old, false);
      await audit(q, me, 'STATUS', 'appointments', 'appointment', id, { status: old.status }, b);
      return q.update('appointments', id, { status: b.status, notes: b.notes ?? undefined });
    });
  }
  /** Cancels; the record is kept. */
  @Can('appointments.manage') @Delete(':id') cancel(@Me() me: Actor, @Param('id') id: string) { return this.status(me, id, { status: 'CANCELLED' }); }
}
@Module({ controllers: [AppointmentsController] })
export class AppointmentsModule {}
