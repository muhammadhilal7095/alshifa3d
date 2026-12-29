import { Injectable, Logger, Module } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { notify } from '../common/records';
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
  @Cron('0 9 * * *', { timeZone: 'Asia/Karachi' })
  async overdueCases() {
    try {
      const r = await this.db.one("SELECT count(*) n FROM cases WHERE status NOT IN ('DELIVERED','CANCELLED') AND expected_delivery_date < CURRENT_DATE");
      if (r!.n) await notify(this.db, 'cases.manage', { title: 'Overdue laboratory cases', message: `${r!.n} case${r!.n === 1 ? ' is' : 's are'} past the delivery date.`, type: 'CASES_OVERDUE', link: '/laboratory?overdue=true' });
    } catch (e) { this.log.error(e); }
  }
}
@Module({ providers: [Jobs] })
export class JobsModule {}
