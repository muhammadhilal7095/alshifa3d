import { Injectable, Logger, Module } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Db } from '../database/db';
import { ensureGuards } from '../database/migrate';

@Injectable()
class Jobs {
  private log = new Logger('Jobs');
  constructor(private db: Db) {}
  @Cron('0 3 * * *', { timeZone: 'Asia/Karachi' })
  async cleanUp() {
    try {
      await this.db.many('DELETE FROM sessions WHERE least(expires_at,absolute_expires_at) < now()');
      await this.db.many("DELETE FROM password_reset_tokens WHERE expires_at < now() - interval '7 days'");
      await this.db.many("DELETE FROM notifications WHERE created_at < now() - interval '90 days'");
      await ensureGuards();
    } catch (e) { this.log.error(e); }
  }
}
@Module({ providers: [Jobs] })
export class JobsModule {}
