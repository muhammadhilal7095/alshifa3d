// Installs and builds the program. Runs after "npm install" and as "npm run build", so a host that does only one of them is fine too.
const { execSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
const dir = path.join(__dirname, 'backend'), run = (c) => execSync(c, { cwd: dir, stdio: 'inherit' });
if (!fs.existsSync(path.join(dir, 'node_modules/next/package.json'))) run('npm ci --omit=dev');
run('npm run build');
