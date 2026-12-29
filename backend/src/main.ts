import { createApp } from './app';
import { config } from './common/config';
import { migrate } from './database/migrate';
import { seed } from './database/seed';

async function start() {
  if (config.production) { // a host only runs this file, so it also prepares the database
    await migrate();
    const password = await seed();
    if (password) console.log(process.env.ADMIN_PASSWORD ? 'Admin account created: username admin, with the password from ADMIN_PASSWORD.' : `Admin account created: username admin, password ${password}`);
  }
  const app = await createApp();
  await (typeof config.port === 'string' ? app.listen(config.port) : app.listen(config.port, config.host));
  console.log(`AL SHIFA API is running on ${config.port}`);
}
start().catch((e) => { console.error(e); process.exit(1); });
