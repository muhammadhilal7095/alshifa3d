// Starts the whole system as one website: the screens and the API. Works with the root directory backend as well as the top folder.
process.env.NODE_ENV ??= 'production';
try { require('./dist/src/main.js'); } catch (e) {
  // Without this a host shows only its own empty 503 page.
  console.error(e);
  const text = e?.code === 'MODULE_NOT_FOUND' ? 'The program was not built. In the hosting panel set the build command to: npm run build. Then deploy again.' : 'The program could not be loaded. The runtime log of the hosting panel has the reason.';
  const port = process.env.PORT || '4000';
  require('node:http').createServer((_, res) => { res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AL SHIFA</title><body style="font:17px/1.6 system-ui;max-width:36rem;margin:18vh auto;padding:0 1.5rem;color:#10262b"><h1 style="font-size:1.6rem">The system could not start</h1><p>${text}</p>`); }).listen(/^\d+$/.test(port) ? Number(port) : port);
  setTimeout(() => process.exit(1), 60_000);
}
