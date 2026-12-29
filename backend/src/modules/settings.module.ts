import { Body, Controller, Get, Module, Param, Patch, Post, Query, UnprocessableEntityException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Actor, AnyUser, Can, Me } from '../common/auth';
import { saveFile, sendFile, UPLOAD } from '../common/files';
import { list, Query as Qs } from '../common/list';
import { audit } from '../common/records';
import { email, name, phone, text, time, v, z } from '../common/validation';
import { Db } from '../database/db';

const business = z.object({ business_name: name(180), lab_name: name(180), lab_address: text(300), address: text(), phone, whatsapp: phone, email, website: text(180), clinic_open: time, clinic_close: time, slot_minutes: z.coerce.number().int().min(5).max(240) }).partial();
const invoice = z.object({
  invoice_footer: text(300), signature_label: name(80), receipt_layout: z.enum(['A4', 'THERMAL']),
  payment_methods: z.array(z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,29}$/, 'Use letters, digits and underscores')).min(1),
  sequences: z.array(z.object({
    document_type: z.string(), prefix: z.string().trim().regex(/^[A-Z0-9]{1,15}$/i, 'Letters and digits only').transform((s) => s.toUpperCase()),
    next_number: z.coerce.number().int().min(1), financial_year: z.preprocess((x) => x || null, z.string().regex(/^\d{4}(-\d{2,4})?$/, 'Use 2026 or 2026-27').nullable()),
  })),
}).partial();

@Controller('settings')
class SettingsController {
  constructor(private db: Db) {}
  @AnyUser() @Get('business')
  async business() { const { logo_key, ...s } = (await this.db.one('SELECT * FROM business_settings WHERE id=1'))!; return { ...s, has_logo: !!logo_key }; }
  @Can('settings.manage') @Patch('business')
  update(@Me() me: Actor, @Body(v(business)) b: any) {
    return this.db.tx(async (q) => {
      const old = await q.one('SELECT * FROM business_settings WHERE id=1 FOR UPDATE');
      await audit(q, me, 'UPDATE', 'settings', 'business', null, old, b);
      return q.update('business_settings', 1, b);
    });
  }
  @AnyUser() @Get('logo') async logo() {
    const s = await this.db.one('SELECT logo_key FROM business_settings WHERE id=1');
    return sendFile(s?.logo_key ? { storage_key: s.logo_key, mime_type: s.logo_key.endsWith('png') ? 'image/png' : 'image/jpeg', file_name: 'logo' } : undefined);
  }
  @Can('settings.manage') @Post('logo') @UseInterceptors(FileInterceptor('file', UPLOAD))
  async uploadLogo(@Me() me: Actor, @UploadedFile() f: Express.Multer.File) {
    const s = await saveFile(f, ['image/png', 'image/jpeg']);
    await this.db.tx(async (q) => { await q.update('business_settings', 1, { logo_key: s.storage_key }); await audit(q, me, 'LOGO', 'settings', 'business', null); });
    return { has_logo: true };
  }
  @Can('settings.manage') @Get('invoice')
  async invoice() {
    const s = await this.db.one('SELECT invoice_footer, signature_label, receipt_layout, payment_methods FROM business_settings WHERE id=1');
    return { ...s, sequences: await this.db.many('SELECT document_type,prefix,next_number,financial_year FROM document_sequences ORDER BY document_type') };
  }
  @Can('settings.manage') @Patch('invoice')
  async updateInvoice(@Me() me: Actor, @Body(v(invoice)) { sequences, ...b }: any) {
    await this.db.tx(async (q) => {
      const old = await q.one('SELECT invoice_footer, signature_label, receipt_layout, payment_methods FROM business_settings WHERE id=1 FOR UPDATE');
      await q.update('business_settings', 1, b);
      const oldSeq = await q.many('SELECT document_type,prefix,next_number,financial_year FROM document_sequences ORDER BY document_type FOR UPDATE');
      for (const s of sequences ?? []) {
        const o = oldSeq.find((x) => x.document_type === s.document_type);
        if (!o) throw new UnprocessableEntityException(`Unknown document type ${s.document_type}`);
        if (o.prefix === s.prefix && o.financial_year === s.financial_year && s.next_number < o.next_number)
          throw new UnprocessableEntityException(`${s.document_type}: the next number cannot go below ${o.next_number}, or numbers would repeat`);
        await q.many('UPDATE document_sequences SET prefix=$2,next_number=$3,financial_year=$4 WHERE document_type=$1', [s.document_type, s.prefix, s.next_number, s.financial_year]);
      }
      await audit(q, me, 'UPDATE', 'settings', 'invoice', null, { ...old, sequences: oldSeq }, { ...b, sequences });
    });
    return this.invoice();
  }
}

@Controller('audit-logs')
class AuditController {
  constructor(private db: Db) {}
  @Can('audit.view') @Get()
  all(@Query() query: Qs) {
    return list(this.db, query, {
      select: 'a.*, u.full_name user_name', from: 'activity_logs a LEFT JOIN users u ON u.id=a.user_id', lean: 'activity_logs a', search: [['a.user_id', 'users', ['full_name']], 'a.action', 'a.module'],
      filters: { module: 'a.module', user_id: 'a.user_id', record_id: 'a.record_id', action: 'a.action' }, moment: 'a.created_at', sort: { created_at: 'a.created_at' }, defaultSort: 'a.created_at DESC',
    });
  }
}

@Controller('notifications')
class NotificationsController {
  constructor(private db: Db) {}
  @AnyUser() @Get()
  all(@Me() me: Actor, @Query() query: Qs) {
    return list(this.db, query, { select: '*', from: 'notifications', where: ['user_id=$1'], params: [me.id], filters: { is_read: 'is_read' }, sort: {}, defaultSort: 'created_at DESC' });
  }
  @AnyUser() @Patch('read-all') async readAll(@Me() me: Actor) { await this.db.many('UPDATE notifications SET is_read=true WHERE user_id=$1 AND NOT is_read', [me.id]); }
  @AnyUser() @Patch(':id/read') async read(@Me() me: Actor, @Param('id') id: string) { await this.db.many('UPDATE notifications SET is_read=true WHERE id=$1 AND user_id=$2', [id, me.id]); return this.db.one('SELECT * FROM notifications WHERE id=$1 AND user_id=$2', [id, me.id]); }
}
@Module({ controllers: [SettingsController, AuditController, NotificationsController] })
export class SettingsModule {}
