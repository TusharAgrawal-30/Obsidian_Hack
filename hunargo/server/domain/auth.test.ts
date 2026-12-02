import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTEMPT_WINDOW_MS, cookieValue, hashPassword, passwordMatches, readToken, recentAttempts, signToken } from './auth.ts';

const SECRET = 'test-secret';
const NOW = 1_000_000;

test('passwords', () => {
  const stored = hashPassword('correct horse');
  const cases: [string, string, boolean][] = [
    ['right password', 'correct horse', true],
    ['wrong password', 'correct hors', false],
    ['empty password', '', false],
  ];
  for (const [name, given, want] of cases) assert.equal(passwordMatches(stored, given), want, name);
  assert.equal(passwordMatches('plain-text', 'plain-text'), false, 'unknown scheme');
});

test('tokens', () => {
  const good = signToken('m_1', NOW + 1000, SECRET);
  const cases: [string, string, number, string | null][] = [
    ['valid', good, NOW, 'm_1'],
    ['expired', good, NOW + 1000, null],
    ['other secret', signToken('m_1', NOW + 1000, 'other'), NOW, null],
    ['member swapped', good.replace('m_1', 'm_2'), NOW, null],
    ['expiry pushed back', good.replace(String(NOW + 1000), String(NOW + 9999)), NOW, null],
    ['garbage', 'not-a-token', NOW, null],
  ];
  for (const [name, token, now, want] of cases) assert.equal(readToken(token, SECRET, now), want, name);
});

test('cookie values', () => {
  const cases: [string | undefined, string | null][] = [
    ['hp_auth=abc', 'abc'],
    ['a=1; hp_auth=x.y.z; b=2', 'x.y.z'],
    ['xhp_auth=no', null],
    [undefined, null],
    ['hp_auth=a%3Db', 'a=b'],
    ['hp_auth=%E0%A4%A', null],
  ];
  for (const [header, want] of cases) assert.equal(cookieValue(header, 'hp_auth'), want, String(header));
});

const attempts: [string, number[], number[]][] = [
  ['none', [], []],
  ['all recent', [NOW - 1, NOW - 2], [NOW - 1, NOW - 2]],
  ['old ones drop out', [NOW - ATTEMPT_WINDOW_MS, NOW - 1], [NOW - 1]],
];

for (const [name, given, want] of attempts) {
  test(`recent attempts: ${name}`, () => assert.deepEqual(recentAttempts(given, NOW), want));
}
