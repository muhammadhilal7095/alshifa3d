import { createApp } from './app';
import { config } from './common/config';

createApp()
  .then((app) => app.listen(config.port, config.host))
  .then(() => console.log(`AL SHIFA API on http://${config.host}:${config.port}/api/v1`))
  .catch((e) => { console.error(e); process.exit(1); });
