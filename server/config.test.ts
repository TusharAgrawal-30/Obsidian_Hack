import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { configProblems } from './config.ts';
import { SECURITY_HEADERS } from './headers.ts';

const hosted = {
  VERCEL: '1',
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  SIGNING_KEY_PEM: 'pem',
  AUTH_SECRET: 's',
};

const cases: [string, Record<string, string | undefined>, number][] = [
  ['local with nothing set', {}, 0],
  ['local with empty values', { SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: ' ' }, 0],
  ['local with half of the database settings', { SUPABASE_URL: 'https://x.supabase.co' }, 1],
  ['bad database address', { SUPABASE_URL: 'not a url', SUPABASE_SERVICE_ROLE_KEY: 'k' }, 1],
  ['hosted and complete', hosted, 0],
  ['hosted without keys', { VERCEL: '1' }, 4],
  ['hosted without the signing key', { ...hosted, SIGNING_KEY_PEM: undefined }, 1],
];

for (const [name, env, count] of cases) {
  test(`config: ${name}`, () => assert.equal(configProblems(env).length, count, configProblems(env).join('; ')));
}

test('vercel.json sends the same security headers as the server', () => {
  const vercel = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const everywhere = vercel.headers.find((h) => h.source === '/(.*)')!;
  assert.deepEqual(Object.fromEntries(everywhere.headers.map((h) => [h.key.toLowerCase(), h.value])), SECURITY_HEADERS);
});
