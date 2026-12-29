import { createHash, randomUUID } from 'node:crypto';
import { Global, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import type mysql from 'mysql2';
import { Pool, PoolClient, types } from 'pg';
import { config, isMysql } from '../common/config';
import { connect, lost, mysqlPool, run, send } from './mysql';

types.setTypeParser(1082, (v) => v); // DATE stays YYYY-MM-DD
types.setTypeParser(20, (v) => Number(v)); // BIGINT (counts, sequence numbers)
// NUMERIC stays a string so money never passes through floating point.

export type Row = Record<string, any>;
type Runner = (sql: string, params: unknown[]) => Promise<Row[]>;
const WITHOUT_ID = ['user_roles', 'role_permissions', 'idempotency_keys'];

/**
 * Anything that can run SQL: the pool, or one open transaction. Queries are written for PostgreSQL; on MySQL and MariaDB
 * they are translated (translate.ts), and what those cannot do in one step (RETURNING) is done in two.
 */
export class Q {
  private held = new Set<string>();
  constructor(protected runner: Runner, protected mysql = false) {}
  async many<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.runner(sql, params)) as T[];
  }
  async one<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return (await this.many<T>(sql, params))[0];
  }
  /** Column names come from validated schemas or constants, never from raw user input. */
  async insert(table: string, data: Row): Promise<Row> {
    if (this.mysql && !WITHOUT_ID.includes(table)) data = { id: randomUUID(), ...data };
    const keys = Object.keys(data).filter((k) => data[k] !== undefined), names = keys.map((k) => (this.mysql ? `\`${k}\`` : k));
    const sql = `INSERT INTO ${table} (${names.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`, values = keys.map((k) => data[k]);
    if (!this.mysql) return (await this.one(`${sql} RETURNING *`, values))!;
    await this.many(sql, values);
    return data.id === undefined ? data : (await this.one(`SELECT * FROM ${table} WHERE id=$1`, [data.id]))!;
  }
  async update(table: string, id: unknown, data: Row): Promise<Row | undefined> {
    const keys = Object.keys(data).filter((k) => data[k] !== undefined), read = `SELECT * FROM ${table} WHERE id=$1`;
    if (!keys.length) return this.one(read, [id]);
    const sql = `UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1`, values = [id, ...keys.map((k) => data[k])];
    if (!this.mysql) return this.one(`${sql} RETURNING *`, values);
    await this.many(sql, values);
    return this.one(read, [id]);
  }
  /** Makes others who ask for the same name wait until this transaction ends. */
  async lock(name: string) {
    if (!this.mysql) { await this.one('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [name]); return; }
    // These names are shared by every database on the server, so ours carry the name of the database.
    const key = createHash('sha256').update(`${config.databaseUrl.split('/').pop()}:${name}`).digest('hex').slice(0, 60);
    if (this.held.has(key)) return;
    if (!Number((await this.one('SELECT GET_LOCK($1, 20) + 0 got', [key]))?.got)) throw Object.assign(new Error('Waited too long for another change'), { code: '40P01', severity: 'ERROR' });
    this.held.add(key);
  }
  /** MySQL keeps such a name until it is given back. */
  async unlock() { for (const key of this.held) await this.many('DO RELEASE_LOCK($1)', [key]); this.held.clear(); }
}

export const pgPool = (connectionString = config.databaseUrl) => new Pool({ connectionString, max: 15, options: '-c timezone=Asia/Karachi' });

@Injectable()
export class Db extends Q implements OnApplicationShutdown {
  private pg?: Pool;
  private my?: mysql.Pool;
  constructor() {
    if (isMysql) {
      const my = mysqlPool(config.databaseUrl);
      super((sql, params) => run(my, sql, params), true);
      this.my = my;
      return;
    }
    const pg = pgPool();
    super(async (sql, params) => (await pg.query(sql, params as any[])).rows);
    this.pg = pg;
    pg.on('error', (e) => console.error('Idle database connection failed:', e.message));
  }
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T> { return this.my ? this.myTx(this.my, fn) : this.pgTx(this.pg!, fn); }
  private async pgTx<T>(pool: Pool, fn: (q: Q) => Promise<T>): Promise<T> {
    const client: PoolClient = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await fn(new Q(async (sql, params) => (await client.query(sql, params as any[])).rows));
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch((err) => (broken = err));
      throw e;
    } finally {
      client.release(broken);
    }
  }
  private async myTx<T>(pool: mysql.Pool, fn: (q: Q) => Promise<T>): Promise<T> {
    let c = await connect(pool);
    try { await send(c, 'START TRANSACTION'); } catch (e) {
      c.destroy(); // the host had closed it while it was idle
      if (!lost(e)) throw e;
      c = await connect(pool);
      await send(c, 'START TRANSACTION').catch((again) => { c.destroy(); throw again; });
    }
    const q = new Q((sql, params) => run(c, sql, params), true);
    try {
      const result = await fn(q);
      await send(c, 'COMMIT');
      await q.unlock().then(() => c.release(), () => c.destroy()); // saved already; closing the connection also gives the names back
      return result;
    } catch (e) {
      await send(c, 'ROLLBACK').then(() => q.unlock()).then(() => c.release(), () => c.destroy());
      throw e;
    }
  }
  async onApplicationShutdown() {
    await this.pg?.end();
    if (this.my) await new Promise<void>((done) => this.my!.end(() => done()));
  }
}

@Global()
@Module({ providers: [Db], exports: [Db] })
export class DatabaseModule {}
