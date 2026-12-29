import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(__dirname, '../../..'), load = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
test('the ready-made screens match the source: if not, run node screens.mjs', async () => {
  const { fingerprint } = await load(pathToFileURL(path.join(root, 'screens.mjs')).href);
  assert.equal(readFileSync(path.join(root, 'backend/screens/built/SOURCE'), 'utf8'), fingerprint());
});
