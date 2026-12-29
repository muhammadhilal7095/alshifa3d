import 'dotenv/config';
import path from 'node:path';

const env = process.env;
const production = env.NODE_ENV === 'production';
// dist/src/common -> project root
const projectRoot = path.resolve(__dirname, '../../../..');

function required(name: string, devDefault: string) {
  const v = env[name];
  if (v) return v;
  if (production) throw new Error(`${name} must be set in production`);
  return devDefault;
}

export const config = {
  production,
  port: Number(env.PORT ?? 4000),
  host: env.HOST ?? '127.0.0.1',
  databaseUrl: required('DATABASE_URL', 'postgres://alshifa:alshifa@127.0.0.1:5433/alshifa'),
  appOrigin: required('APP_ORIGIN', 'http://localhost:3000,http://127.0.0.1:3000'),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
  trustProxy: env.TRUST_PROXY ?? 'loopback',
  storageDir: path.resolve(projectRoot, env.STORAGE_DIR ?? 'storage'),
  migrationsDir: env.MIGRATIONS_DIR ?? path.join(projectRoot, 'database/migrations'),
  smtpUrl: env.SMTP_URL,
  mailFrom: env.MAIL_FROM,
  sessionIdleMinutes: Number(env.SESSION_IDLE_MINUTES ?? 120),
  sessionMaxHours: Number(env.SESSION_MAX_HOURS ?? 12),
};
