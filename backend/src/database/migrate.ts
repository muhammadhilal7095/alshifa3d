import fs from 'node:fs';
import path from 'node:path';
import { config } from '../common/config';
import { createPool } from './db';

export async function migrate(log = console.log) {
  const pool = createPool();
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const f of fs.readdirSync(config.migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query('BEGIN');
      try {
        await c.query(fs.readFileSync(path.join(config.migrationsDir, f), 'utf8'));
        await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
      log(`Applied ${f}`);
    }
    await c.query('SELECT pg_advisory_unlock(727001)');
  } finally {
    c.release();
    await pool.end();
  }
}

if (require.main === module) {
  migrate().then(() => console.log('Database is up to date.')).catch((e) => { console.error(e.message); process.exit(1); });
}
