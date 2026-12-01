import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_TTL_MS, codeState, newCode } from './session.ts';

test('codes are four digits', () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^\d{4}$/);
});

const cases: [string, number, number | null, string][] = [
  ['fresh', 1_000, null, 'open'],
  ['past expiry', CODE_TTL_MS + 1, null, 'expired'],
  ['already used', 1_000, 500, 'used'],
];

for (const [name, now, usedAt, expected] of cases) {
  test(`code state: ${name}`, () => assert.equal(codeState(0, usedAt, now), expected));
}
