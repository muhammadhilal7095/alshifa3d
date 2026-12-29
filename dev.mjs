// Starts everything: PostgreSQL, the API and the web app.
//   node dev.mjs fast   for daily use: pages are prepared first, so they open at once
//   node dev.mjs        while changing the code: every edit shows immediately, pages open slower
import { spawn } from 'node:child_process';
import path from 'node:path';
const root = import.meta.dirname, be = path.join(root, 'backend'), fe = path.join(root, 'frontend');
const fast = process.argv[2] === 'fast', next = 'node_modules/next/dist/bin/next', children = [];
const run = (cwd, args, opts = {}) => { const c = spawn(process.execPath, args, { cwd, stdio: 'inherit', ...opts }); children.push(c); return c; };
const finish = (cwd, args) => new Promise((ok, no) => run(cwd, args).on('exit', (code) => (code ? no(new Error(`${args[0]} failed`)) : ok())));
const stop = (code = 0) => { for (const c of children) if (c.exitCode === null) c.kill('SIGTERM'); setTimeout(() => process.exit(code), 1500); };
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
try {
  if (!process.env.DATABASE_URL) {
    const db = run(be, ['dev-db.mjs'], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((ok, no) => { db.stdout.on('data', (d) => { process.stdout.write(d); if (String(d).includes('is running')) ok(); }); db.on('exit', () => no(new Error('PostgreSQL did not start. Is port 5433 in use?'))); });
  }
  await finish(be, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json']);
  await finish(be, ['dist/src/database/migrate.js']);
  await finish(be, ['dist/src/database/seed.js']);
  if (fast) await finish(fe, [next, 'build']);
  else run(be, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput']);
  run(be, ['--enable-source-maps', ...(fast ? [] : ['--watch']), 'dist/src/main.js']);
  run(fe, [next, fast ? 'start' : 'dev', '-H', '127.0.0.1', '-p', '3000']);
  console.log('\nOpen http://localhost:3000   (Ctrl+C stops everything)\n');
} catch (e) { console.error(e.message); stop(1); }
