import { BadRequestException, Controller, ForbiddenException, Get, Injectable, Logger, Module, NotFoundException, OnApplicationBootstrap, Param, StreamableFile } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createReadStream } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { Actor, Can, Me } from '../common/auth';
import { backupDir, uploads, writeBackup, zip } from '../common/backup';
import { config } from '../common/config';
import { today } from '../common/list';
import { audit, notify } from '../common/records';
import { Db } from '../database/db';

const NAME = /^alshifa-(\d{4}-\d{2}-\d{2})\.sql\.gz$/;
const DAYS = 30, MONTHS = 12;
/** The last 30 days, and the first backup of each of the last 12 months. The names come newest first. */
export function expired(names: string[]) {
  const months = new Map<string, string>(); for (const n of names) months.set(n.slice(8, 15), n);
  const keep = new Set([...names.slice(0, DAYS), ...[...months.values()].slice(0, MONTHS)]);
  return names.filter((n) => !keep.has(n));
}

@Injectable()
export class Backups implements OnApplicationBootstrap {
  private log = new Logger('Backup');
  private busy?: Promise<void>;
  constructor(private db: Db) {}
  onApplicationBootstrap() { if (config.production) setTimeout(() => void this.hourly(), 20_000).unref(); }
  // Looked at every hour and at each start, because a host may put the program to sleep at night.
  @Cron('10 * * * *', { timeZone: 'Asia/Karachi' })
  async hourly() { try { await this.daily(); await this.remind(); } catch (e) { this.log.error(e); } }

  async names() { return (await readdir(backupDir).catch(() => [] as string[])).filter((f) => NAME.test(f)).sort().reverse(); }
  /** Makes today's backup if there is none. Old ones go only after a new one is safely written. */
  daily() { return (this.busy ??= this.make().finally(() => { this.busy = undefined; })); }
  private async make() {
    const name = `alshifa-${today()}.sql.gz`;
    if ((await this.names()).includes(name)) return;
    await writeBackup(name);
    for (const f of expired(await this.names())) await rm(path.join(backupDir, f), { force: true });
    for (const f of await readdir(backupDir)) if (f.endsWith('.part') && Date.now() - (await stat(path.join(backupDir, f)).catch(() => ({ mtimeMs: Date.now() }))).mtimeMs > 86_400_000) await rm(path.join(backupDir, f), { force: true });
  }
  async lastDownload(): Promise<string | null> { return (await this.db.one("SELECT max(created_at) at FROM activity_logs WHERE module='backup' AND action='DOWNLOAD'"))?.at ?? null; }
  /** The copies here are lost together with the hosting account, so a copy elsewhere is asked for each week. */
  async remind() {
    const week = Date.now() - 7 * 86_400_000, last = await this.lastDownload(), told = (await this.db.one("SELECT max(created_at) at FROM notifications WHERE notification_type='BACKUP'"))?.at;
    if ((last && +new Date(last) > week) || (told && +new Date(told) > week) || !(await this.db.one('SELECT id FROM patients LIMIT 1'))) return;
    await notify(this.db, 'roles.manage', { title: 'Download a backup', message: 'No backup was downloaded in the last 7 days. Keep a copy on your own computer.', type: 'BACKUP', link: '/settings?tab=backup' });
  }
}

/** A backup holds everything, also salaries and password hashes, so only the Super Admin gets it. */
@Controller('backups')
class BackupsController {
  constructor(private db: Db, private backups: Backups) {}
  private only(me: Actor) { if (!me.is_super) throw new ForbiddenException('Only the Super Admin can download backups'); }
  private note(me: Actor, file: string) { return audit(this.db, me, 'DOWNLOAD', 'backup', 'backup', null, null, { file }); }

  @Can('roles.manage') @Get()
  async list(@Me() me: Actor) {
    this.only(me);
    const saved = await Promise.all((await this.backups.names()).map(async (f) => ({ date: NAME.exec(f)![1], size: (await stat(path.join(backupDir, f))).size }))), files = await uploads();
    return { saved, last_download: await this.backups.lastDownload(), files: files.length, files_size: files.reduce((s, f) => s + f.size, 0) };
  }
  /** Everything as it is now. */
  @Can('roles.manage') @Get('now')
  async now(@Me() me: Actor) {
    this.only(me);
    const file = await writeBackup(), stream = createReadStream(file); stream.on('close', () => void rm(file, { force: true }));
    const { size } = await stat(file), name = `alshifa-${today()}.sql.gz`;
    await this.note(me, name);
    return new StreamableFile(stream, { type: 'application/gzip', length: size, disposition: `attachment; filename="${name}"` });
  }
  @Can('roles.manage') @Get('files')
  async files(@Me() me: Actor) {
    this.only(me);
    const all = await uploads();
    if (!all.length) throw new NotFoundException('No pictures or files were uploaded yet');
    if (all.length > 65_000 || all.reduce((s, f) => s + f.size, 0) > 4e9) throw new BadRequestException('The files are too large for one download. Copy the folder alshifa-files in the file manager of the host.');
    await audit(this.db, me, 'EXPORT', 'backup', 'backup', null, null, { files: all.length });
    return new StreamableFile(Readable.from(zip(all)), { type: 'application/zip', disposition: `attachment; filename="alshifa-files-${today()}.zip"` });
  }
  @Can('roles.manage') @Get(':date')
  async one(@Me() me: Actor, @Param('date') date: string) {
    this.only(me);
    const name = `alshifa-${date}.sql.gz`;
    if (!(await this.backups.names()).includes(name)) throw new NotFoundException('Backup not found');
    const file = path.join(backupDir, name), { size } = await stat(file);
    await this.note(me, name);
    return new StreamableFile(createReadStream(file), { type: 'application/gzip', length: size, disposition: `attachment; filename="${name}"` });
  }
}
@Module({ controllers: [BackupsController], providers: [Backups] })
export class BackupModule {}
