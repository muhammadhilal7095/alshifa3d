import { Controller, ForbiddenException, Get, Module, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Actor, Can, Me } from '../common/auth';
import { attach, sendFile, UPLOAD } from '../common/files';
import { list, Query as Qs } from '../common/list';
import { audit, find } from '../common/records';
import { v, z } from '../common/validation';
import { Db } from '../database/db';

// entity -> [table, permission to view, permissions to upload]
const ENTITIES: Record<string, [string, string, string[]]> = {
  PATIENT: ['patients', 'patients.view', ['patients.update']],
  DOCTOR: ['doctors', 'doctors.view', ['doctors.manage']],
  TREATMENT: ['treatments', 'treatments.view', ['treatments.manage']],
};
const kind = v(z.enum(['PATIENT', 'DOCTOR', 'TREATMENT']));
const VIEW = ['patients.view', 'doctors.view', 'treatments.view'];

@Controller('documents')
class DocumentsController {
  constructor(private db: Db) {}
  private check(me: Actor, needed: string[]) { if (!needed.some((p) => me.permissions.includes(p))) throw new ForbiddenException('You do not have permission to do this'); }

  @Can('audit.view') @Get('history')
  history(@Query() query: Qs) {
    return list(this.db, query, { select: 'h.*, u.full_name user_name', from: 'document_history h LEFT JOIN users u ON u.id=h.generated_by', filters: { document_type: 'h.document_type', record_id: 'h.record_id' }, search: ['h.document_number'], sort: {}, defaultSort: 'h.created_at DESC' });
  }
  @Can(...VIEW) @Get('files/:id')
  async file(@Me() me: Actor, @Param('id') id: string) {
    const f = await find(this.db, 'file_attachments', id, 'File');
    this.check(me, [ENTITIES[f.entity_type][1]]);
    return sendFile(f);
  }
  @Can(...VIEW) @Get(':type/:id')
  all(@Me() me: Actor, @Param('type', kind) type: string, @Param('id') id: string) {
    this.check(me, [ENTITIES[type][1]]);
    return this.db.many('SELECT id,file_name,mime_type,file_size,created_at FROM file_attachments WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at DESC', [type, id]);
  }
  @Can(...VIEW) @Post(':type/:id') @UseInterceptors(FileInterceptor('file', UPLOAD))
  async upload(@Me() me: Actor, @Param('type', kind) type: string, @Param('id') id: string, @UploadedFile() f: Express.Multer.File) {
    this.check(me, ENTITIES[type][2]);
    await find(this.db, ENTITIES[type][0], id, 'Record');
    const row = await attach(this.db, 'file_attachments', { entity_type: type, entity_id: id }, f, me);
    await audit(this.db, me, 'UPLOAD', 'documents', type.toLowerCase(), id, null, { file_name: row.file_name });
    return row;
  }
}
@Module({ controllers: [DocumentsController] })
export class DocumentsModule {}
