import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

/** The screens, if they were built next to this program. */
async function screens(dir: string) {
  if (!existsSync(path.join(dir, '.next/BUILD_ID'))) return undefined;
  const web = require(path.join(dir, 'node_modules/next'))({ dev: false, dir });
  await web.prepare();
  const show = web.getRequestHandler();
  return (req: any, res: any, next: (e: unknown) => void) => { show(req, res).catch(next); };
}

const sheet = (title: string, text: string, then = '') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AL SHIFA</title><body style="font:17px/1.6 system-ui;max-width:36rem;margin:18vh auto;padding:0 1.5rem;color:#10262b"><h1 style="font-size:1.6rem">${title}</h1><p>${text}</p>${then && `<p style="color:#50666c">${then}</p>`}`;
/** When a host was told to build only the API. */
const noScreens = (_: any, res: any) => { res.status(503).set('Cache-Control', 'no-store').type('html').send(sheet('The database works, the screens are missing', 'In the hosting panel open the build settings and choose: framework Other, root directory ./ , build command npm run build, entry file server.js. Then deploy again.')); };

async function empty() {
  const { Db } = await import('./database/db.js'), db = new Db();
  try { return !(await db.one('SELECT id FROM users LIMIT 1')); } finally { await db.onApplicationShutdown(); }
}

async function start() {
  const { config, isMysql } = await import('./common/config.js');
  if (config.production) { // a host only runs this file, so it also prepares the database
    const { migrate } = await import('./database/migrate.js'), { seed } = await import('./database/seed.js');
    await migrate();
    if (isMysql && !process.env.ADMIN_PASSWORD && await empty()) throw new Error('EMPTY');
    const password = await seed();
    if (password) console.log(process.env.ADMIN_PASSWORD ? 'Admin account created: username admin, with the password from ADMIN_PASSWORD.' : `Admin account created: username admin, password ${password}`);
  }
  const { createApp } = await import('./app.js'), web = config.production ? await screens(config.webDir) : undefined;
  const app = await createApp(undefined, web ?? (config.production ? noScreens : undefined));
  await (typeof config.port === 'string' ? app.listen(config.port) : app.listen(config.port, config.host));
  console.log(`AL SHIFA ${web ? 'website and API are' : 'API is'} running on ${config.port}`);
}

/** Says in plain words what to correct. Never shows the link, a password or the error itself. */
function advice(e: any) {
  const text = String(e?.message ?? ''), code = String(e?.code ?? '');
  if (text === 'EMPTY') return 'The database is ready, and it is empty. To bring in earlier records, import the data file in phpMyAdmin and open this page again after a minute. To begin with nothing, add ADMIN_PASSWORD under Environment variables.';
  if (/^(DATABASE_URL|APP_ORIGIN) must be/.test(text)) return `${text}.`;
  if (['28P01', '28000', 'ER_ACCESS_DENIED_ERROR'].includes(code)) return 'The database refused the user name or password in DATABASE_URL.';
  if (code === 'ER_DBACCESS_DENIED_ERROR' || code === 'ER_BAD_DB_ERROR') return 'The database name in DATABASE_URL is wrong, or this user may not open it.';
  if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', '3D000'].includes(code) || e instanceof AggregateError) return 'The database in DATABASE_URL cannot be reached. Check the address and the port in the link.';
  // Without names, addresses, links and folders: this page is public.
  const safe = text.replace(/\w+:\/\/\S+/g, 'the link').replace(/'[^']*'@'[^']*'/g, 'this user').replace(/(\/[^\s/'"]+)+\//g, '').replace(/\bu\d+_\w+/g, '(name)').split('\n')[0].replace(/[<>&]/g, ' ').slice(0, 220);
  return `The reason given is: ${[code, safe].filter(Boolean).join(', ')}. The runtime log of the hosting panel has the details.`;
}
start().catch((e) => {
  console.error(e?.message === 'EMPTY' ? advice(e) : e);
  if (process.env.NODE_ENV !== 'production') process.exit(1);
  // The reason is shown for a minute instead of an empty 503 page; then the host starts the program again.
  const page = sheet(e?.message === 'EMPTY' ? 'Almost ready' : 'The system could not start', advice(e), e?.message === 'EMPTY' ? '' : 'Correct it under Environment variables, then deploy again.');
  const port = process.env.PORT || '4000';
  createServer((_, res) => { res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' }); res.end(page); }).on('error', () => process.exit(1)).listen(/^\d+$/.test(port) ? Number(port) : port);
  setTimeout(() => process.exit(1), 60_000);
});
