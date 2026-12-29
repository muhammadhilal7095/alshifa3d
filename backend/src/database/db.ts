import { Global, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool, PoolClient, types } from 'pg';
import { config } from '../common/config';

types.setTypeParser(1082, (v) => v); // DATE stays YYYY-MM-DD
types.setTypeParser(20, (v) => Number(v)); // BIGINT (counts, sequence numbers)
// NUMERIC stays a string so money never passes through floating point.

export type Row = Record<string, any>;

/** Anything that can run SQL: the pool, or one open transaction. */
export class Q {
  constructor(protected runner: Pool | PoolClient) {}
  async many<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.runner.query(sql, params as any[])).rows;
  }
  async one<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return (await this.many<T>(sql, params))[0];
  }
  /** Column names come from validated schemas or constants, never from raw user input. */
  async insert(table: string, data: Row): Promise<Row> {
    const keys = Object.keys(data).filter((k) => data[k] !== undefined);
    return (await this.one(
      `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
      keys.map((k) => data[k]),
    ))!;
  }
  async update(table: string, id: unknown, data: Row): Promise<Row | undefined> {
    const keys = Object.keys(data).filter((k) => data[k] !== undefined);
    if (!keys.length) return this.one(`SELECT * FROM ${table} WHERE id=$1`, [id]);
    return this.one(
      `UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`,
      [id, ...keys.map((k) => data[k])],
    );
  }
}

export function createPool(connectionString = config.databaseUrl) {
  return new Pool({ connectionString, max: 15, options: '-c timezone=Asia/Karachi' });
}

@Injectable()
export class Db extends Q implements OnApplicationShutdown {
  private pool: Pool;
  constructor() {
    const pool = createPool();
    super(pool);
    this.pool = pool;
    pool.on('error', (e) => console.error('Idle database connection failed:', e.message));
  }
  async tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await fn(new Q(client));
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch((err) => (broken = err));
      throw e;
    } finally {
      client.release(broken);
    }
  }
  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Global()
@Module({ providers: [Db], exports: [Db] })
export class DatabaseModule {}
