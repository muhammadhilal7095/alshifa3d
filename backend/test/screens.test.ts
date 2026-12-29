import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(__dirname, '../../..'), load = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
test('the ready-made screens match the source: if not, run node screens.mjs', async () => {
  const { fingerprint } = await load(pathToFileURL(path.join(root, 'screens.mjs')).href);
  assert.equal(readFileSync(path.join(root, 'backend/screens/built/SOURCE'), 'utf8'), fingerprint());
});

test('the ready-made screens open', async () => {
  const web = require('next')({ dev: false, dir: path.join(root, 'backend/screens') });
  await web.prepare();
  const show = web.getRequestHandler(), server = createServer((q, r) => { show(q, r); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const at = `http://127.0.0.1:${(server.address() as any).port}`;
    for (const page of ['/login', '/dashboard', '/patients/1']) {
      const answer = await fetch(at + page), html = await answer.text();
      assert.equal(answer.status, 200, page);
      const parts = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]);
      assert.ok(parts.length > 0, page);
      for (const part of parts) assert.equal((await fetch(at + part)).status, 200, part);
    }
  } finally { server.closeAllConnections(); server.close(); await web.close(); }
});

test('the ready-made screens do not name a folder of the computer that made them', () => {
  const built = path.join(root, 'backend/screens/built');
  for (const f of readdirSync(built, { recursive: true }).map(String)) {
    const file = path.join(built, f);
    if (statSync(file).isFile()) assert.ok(!readFileSync(file).includes(root), f);
  }
});
