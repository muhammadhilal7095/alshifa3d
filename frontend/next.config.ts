import type { NextConfig } from 'next';
// Fixed when the pages are built: after changing API_URL, deploy again.
const api = (process.env.API_URL ?? 'http://127.0.0.1:4000').trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '');
const config: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  // The browser only ever talks to this origin, so the session cookie stays first-party.
  rewrites: async () => [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }],
  headers: async () => [{ source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' }] }],
};
export default config;
