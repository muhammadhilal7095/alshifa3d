// Builds the screens here and puts them, ready to use, in backend/screens. A web host then has nothing to build:
// the building tool needs a newer Linux and more memory than some hosts have. Run this after every change in frontend/ and commit the result.
//   node screens.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname, from = path.join(root, 'frontend'), made = path.join(from, '.next'), to = path.join(root, 'backend/screens/built');
/** Changes whenever a source file of the screens changes. */
export function fingerprint() {
  const files = readdirSync(from, { recursive: true }).map(String).filter((f) => /^(app|components|lib)[\\/].*\.\w+$|^(package-lock\.json|next\.config\.ts|postcss\.config\.mjs)$/.test(f) && !/\.DS_Store$/.test(f)).sort();
  const h = createHash('sha256');
  for (const f of files) h.update(f.replaceAll('\\', '/')).update(readFileSync(path.join(from, f)));
  return h.digest('hex');
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const r = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], { cwd: from, stdio: 'inherit' });
  if (r.status) process.exit(r.status);
  if (existsSync(to)) rmSync(to, { recursive: true }); // only what this script made earlier
  const skip = /^(cache|types|diagnostics|build|dev)([\\/]|$)|^trace|^required-server-files|\.map$|\.nft\.json$/;
  cpSync(made, to, { recursive: true, filter: (f) => !skip.test(path.relative(made, f)) });
  // Every page reads its settings from this file. The folders of this computer in it are not needed and not for others to see.
  const here = JSON.stringify(root).slice(1, -1), settings = JSON.parse(readFileSync(path.join(made, 'required-server-files.json'), 'utf8').replaceAll(`${here}/frontend`, '.').replaceAll(here, '.'));
  settings.config.distDir = settings.config.distDirRoot = 'built';
  writeFileSync(path.join(to, 'required-server-files.json'), JSON.stringify({ ...settings, files: [] }));
  writeFileSync(path.join(to, 'SOURCE'), fingerprint());
  console.log(`Ready: ${path.relative(root, to)}. Commit it together with the change.`);
}
