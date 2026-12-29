// Runs a real PostgreSQL for development without installing one. Data lives in ../.dev-db. Not for production.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import path from 'node:path';

const databaseDir = process.env.DEV_DB_DIR ?? path.resolve(import.meta.dirname, '../.dev-db');
const port = Number(process.env.DEV_DB_PORT ?? 5433);
const pg = new EmbeddedPostgres({ databaseDir, port, user: 'alshifa', password: 'alshifa', persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-c', 'listen_addresses=127.0.0.1'], onLog: () => {}, onError: (e) => console.error(String(e)) });
if (!existsSync(path.join(databaseDir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
await pg.createDatabase('alshifa').catch(() => {}); // already there
console.log(`PostgreSQL is running on 127.0.0.1:${port}. Press Ctrl+C to stop it.`);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await pg.stop(); process.exit(0); });
