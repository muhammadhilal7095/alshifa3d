import 'dotenv/config';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const env = process.env;
const production = env.NODE_ENV === 'production';
// dist/src/common -> backend -> project root
const backendRoot = path.resolve(__dirname, '../../..'), projectRoot = path.resolve(backendRoot, '..');

function required(name: string, devDefault: string) {
  const v = env[name];
  if (v) return v;
  if (production) throw new Error(`${name} must be set in production`);
  return devDefault;
}

const direct = (link: string) => {
  const url = link.trim().replace(/^mariadb:/, 'mysql:');
  if (url.startsWith('mysql://')) return url;
  if (!/^postgres(ql)?:\/\//.test(url)) throw new Error('DATABASE_URL must be a link that starts with mysql:// or postgresql://');
  // Neon's shared "-pooler" address refuses the time zone setting this system needs, so the direct address is used.
  return url.replace(/-pooler(?=[^/@]*\.neon\.tech)/, '');
};
/** People open the site with and without www, so both are accepted. The first one is used in emails. */
const origins = (list: string) => { const xs = list.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean); return [...new Set([...xs, ...xs.filter((o) => /^https:\/\/(?!www\.)/.test(o)).map((o) => o.replace('://', '://www.'))])].join(','); };
const proxy = env.TRUST_PROXY ?? 'loopback';

export const config = {
  production,
  port: /^\d*$/.test(env.PORT ?? '') ? Number(env.PORT || 4000) : env.PORT!, // some hosts give a socket path
  host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
  databaseUrl: direct(required('DATABASE_URL', 'postgres://alshifa:alshifa@127.0.0.1:5433/alshifa')),
  appOrigin: origins(required('APP_ORIGIN', 'http://localhost:3000,http://127.0.0.1:3000')),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
  trustProxy: /^\d+$/.test(proxy) ? Number(proxy) : proxy,
  // Outside the program folder in production, so a new deployment does not delete uploaded files.
  storageDir: path.resolve(projectRoot, env.STORAGE_DIR ?? (production ? path.join(os.homedir(), 'alshifa-files') : 'storage')),
  /** The built screens. When they are there, this program serves them too, so one website runs everything. */
  webDir: path.join(projectRoot, 'frontend'),
  migrationsDir: env.MIGRATIONS_DIR ?? [path.join(backendRoot, 'migrations'), path.resolve(__dirname, '../../migrations')].find((d) => existsSync(d))! /* some hosts keep only the built folder */,
  smtpUrl: env.SMTP_URL,
  mailFrom: env.MAIL_FROM,
  sessionIdleMinutes: Number(env.SESSION_IDLE_MINUTES ?? 120),
  sessionMaxHours: Number(env.SESSION_MAX_HOURS ?? 12),
};
/** MySQL or MariaDB, as web hosts offer. Otherwise PostgreSQL. */
export const isMysql = config.databaseUrl.startsWith('mysql://');
