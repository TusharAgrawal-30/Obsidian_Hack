// Checks a deployed site without signing in or creating anything. Usage: npm run smoke -- https://your-site
import { z } from 'zod';

const target = z.url().safeParse(process.argv[2]);
if (!target.success) {
  console.error('Usage: npm run smoke -- https://your-site');
  process.exit(1);
}
const base = target.data.replace(/\/$/, '');

const get = (path: string, init?: RequestInit) => fetch(`${base}${path}`, { signal: AbortSignal.timeout(60_000), ...init });

const checks: [string, () => Promise<boolean>][] = [
  [
    'the server answers and uses the shared database',
    async () => z.object({ hosted: z.literal(true), speechCheck: z.literal(true) }).safeParse(await (await get('/api/setup')).json()).success,
  ],
  [
    'security headers are on pages and API replies',
    async () => {
      const replies = await Promise.all([get('/'), get('/api/setup')]);
      return replies.every((r) => r.headers.has('content-security-policy') && r.headers.get('x-frame-options') === 'DENY');
    },
  ],
  [
    'a card address serves the app',
    async () => (await (await get('/c/c_smoke')).text()).includes('id="root"'),
  ],
  [
    'face model files are served',
    async () => {
      const names = ['blazeface', 'facemesh', 'faceres'].flatMap((m) => [`${m}.json`, `${m}.bin`]);
      const replies = await Promise.all(names.map((n) => get(`/models/${n}`, { method: 'HEAD' })));
      return replies.every((r) => r.ok && !r.headers.get('content-type')?.includes('html'));
    },
  ],
  ['private lists need a sign-in', async () => (await get('/api/assessments')).status === 401],
  ['an unknown card is reported as not found', async () => (await get('/api/credentials/c_smoke')).status === 404],
  [
    'the signing key is published',
    async () => z.object({ publicKeyPem: z.string().includes('PUBLIC KEY') }).safeParse(await (await get('/api/keys')).json()).success,
  ],
];

let failed = 0;
for (const [name, check] of checks) {
  const ok = await check().catch(() => false);
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
}
process.exit(failed ? 1 : 0);
