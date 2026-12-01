import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ABANDONED_AFTER_MS,
  abandonedFiles,
  CODE_TTL_MS,
  FINISH_WINDOW_MS,
  newCode,
  pieceTooLate,
  PROCESSING_TTL_MS,
  processingElsewhere,
  sessionState,
  type Leftovers,
  type SessionState,
} from './session.ts';

test('codes are four digits', () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^\d{4}$/);
});

const states: [string, number, number | null, number | null, SessionState][] = [
  ['fresh', 1_000, null, null, 'open'],
  ['past the code expiry', CODE_TTL_MS + 1, null, null, 'expired'],
  ['started late, code since expired', CODE_TTL_MS + 60_000, CODE_TTL_MS - 1, null, 'started'],
  ['started but never finished', FINISH_WINDOW_MS + 2, 1, null, 'expired'],
  ['already used', 1_000, 400, 500, 'used'],
];

for (const [name, now, startedAt, usedAt, expected] of states) {
  test(`session state: ${name}`, () => assert.equal(sessionState({ issuedAt: 0, startedAt, usedAt }, now), expected));
}

test('pieces are accepted through the recording and the upload grace', () => {
  assert.equal(pieceTooLate(0, 299_000), false);
  assert.equal(pieceTooLate(0, 301_000), true);
});

const claims: [string, number | null, number, boolean][] = [
  ['unclaimed', null, 1_000, false],
  ['claimed just now', 900, 1_000, true],
  ['claim from a dead request', 0, PROCESSING_TTL_MS, false],
];

for (const [name, at, now, expected] of claims) {
  test(`processing claim: ${name}`, () => assert.equal(processingElsewhere(at, now), expected));
}

const left: Leftovers = { id: 's_1', issuedAt: 0, usedAt: null, hasPhoto: true, uploadExt: 'webm', pieces: 2 };

const sweeps: [string, Partial<Leftovers>, number, number][] = [
  ['recent session', {}, ABANDONED_AFTER_MS - 1, 0],
  ['abandoned session', {}, ABANDONED_AFTER_MS, 4],
  ['finished session', { usedAt: 5 }, ABANDONED_AFTER_MS, 0],
  ['nothing stored', { hasPhoto: false, uploadExt: null, pieces: 0 }, ABANDONED_AFTER_MS, 0],
];

for (const [name, change, now, count] of sweeps) {
  test(`abandoned files: ${name}`, () => assert.equal(abandonedFiles({ ...left, ...change }, now).length, count));
}
