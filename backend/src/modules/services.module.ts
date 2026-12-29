import { Body, Controller, ForbiddenException, Get, Module, Param, Patch, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { Actor, Can, Me } from '../common/auth';
import { list, Query as Qs } from '../common/list';
import { audit, find } from '../common/records';
import { amount, name, text, v, z } from '../common/validation';
import { cents, lineTotal, money } from '../common/money';
import { Db, Q, Row } from '../database/db';

const service = z.object({
  service_code: z.string().trim().min(1, 'Required').max(40).transform((s) => s.toUpperCase()), service_name: name(180), category: text(40),
  department: z.enum(['CLINIC', 'LAB', 'BOTH']), default_unit_price: amount, unit_name: name(30).default('unit'), description: text(),
});
const patch = service.partial().extend({ unit_name: name(30).optional() });

export interface LineInput { service_id?: string | null; description?: string | null; quantity: string; unit_price?: string; discount?: string; tooth_number?: string | null }
export interface Line { tooth_number?: string | null; service_id: string | null; description: string; quantity: string; unit_price: string; discount: string; line_total: string }

/** Prices every line on the server from the catalogue (or an explicit unit price) and returns a snapshot. Client totals are never used. */
export async function priceLines(q: Q, department: 'CLINIC' | 'LAB', items: LineInput[]): Promise<{ lines: Line[]; subtotal: bigint }> {
  const ids = items.map((i) => i.service_id).filter(Boolean);
  const services = new Map((await q.many('SELECT * FROM services WHERE id = ANY($1)', [ids])).map((s): [string, Row] => [s.id, s]));
  let subtotal = 0n;
  const lines = items.map((i, n) => {
    const s = i.service_id ? services.get(i.service_id) : undefined;
    if (i.service_id && !s) throw new UnprocessableEntityException(`Line ${n + 1}: service not found`);
    if (s && !s.is_active) throw new UnprocessableEntityException(`${s.service_name} is no longer offered`);
    if (s && s.department !== 'BOTH' && s.department !== department) throw new UnprocessableEntityException(`${s.service_name} is not a ${department.toLowerCase()} service`);
    const description = i.description || s?.service_name;
    const unit_price = i.unit_price ?? s?.default_unit_price;
    if (!description || unit_price === undefined) throw new UnprocessableEntityException(`Line ${n + 1}: choose a service, or enter a description and price`);
    const total = lineTotal(i.quantity, unit_price, i.discount ?? '0');
    subtotal += total;
    return { service_id: s?.id ?? null, description, quantity: i.quantity, unit_price: money(cents(unit_price)), discount: money(cents(i.discount ?? 0)), line_total: money(total) };
  });
  return { lines, subtotal };
}

/** The laboratory work with this name, added to the price list when it is not there yet. */
export async function labWork(q: Q, me: Actor, service_name: string, price?: string): Promise<Row> {
  await q.one("SELECT pg_advisory_xact_lock(hashtext('services'))"); // two people adding the same work get one entry
  const known = await q.one("SELECT * FROM services WHERE lower(service_name)=lower($1) AND is_active AND department IN ('LAB','BOTH') ORDER BY created_at LIMIT 1", [service_name]);
  if (known) return known;
  if (!me.permissions.includes('services.manage')) throw new ForbiddenException('You do not have permission to add new work to the price list');
  if (price === undefined) throw new UnprocessableEntityException(`Enter a price for ${service_name}`);
  const n = await q.one("SELECT COALESCE(max(substring(service_code FROM 3)::int),0)+1 n FROM services WHERE service_code ~ '^W-[0-9]{1,6}$'");
  const s = await q.insert('services', { service_code: `W-${String(n!.n).padStart(3, '0')}`, service_name, department: 'LAB', default_unit_price: price, unit_name: 'unit' });
  await audit(q, me, 'CREATE', 'services', 'service', s.id, null, s);
  return s;
}

@Controller('services')
class ServicesController {
  constructor(private db: Db) {}
  @Can('services.view') @Get()
  all(@Query() query: Qs) {
    return list(this.db, query, { select: 's.*', from: 'services s', search: ['s.service_name', 's.service_code', 's.category'], filters: { department: 's.department', category: 's.category', is_active: 's.is_active' }, sort: { service_name: 's.service_name', default_unit_price: 's.default_unit_price', service_code: 's.service_code' }, defaultSort: 's.department, s.service_name' });
  }
  @Can('services.view') @Get('categories') async categories() { return (await this.db.many('SELECT DISTINCT category FROM services WHERE category IS NOT NULL ORDER BY 1')).map((r) => r.category); }
  @Can('services.view') @Get(':id') one(@Param('id') id: string) { return find(this.db, 'services', id, 'Service'); }
  @Can('services.manage') @Post()
  create(@Me() me: Actor, @Body(v(service)) b: any) {
    return this.db.tx(async (q) => { const s = await q.insert('services', b); await audit(q, me, 'CREATE', 'services', 'service', s.id, null, s); return s; });
  }
  @Can('services.manage') @Patch(':id')
  update(@Me() me: Actor, @Param('id') id: string, @Body(v(patch)) b: any) {
    return this.db.tx(async (q) => { const old = await find(q, 'services', id, 'Service', true); await audit(q, me, 'UPDATE', 'services', 'service', id, old, b); return q.update('services', id, b); });
  }
  @Can('services.manage') @Patch(':id/status')
  status(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ is_active: z.boolean() }))) b: any) { return this.update(me, id, b); }
}
@Module({ controllers: [ServicesController] })
export class ServicesModule {}
