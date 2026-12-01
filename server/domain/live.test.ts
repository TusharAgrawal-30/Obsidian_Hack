import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeTimeOk, liveProblems, pickChallenge, type Recording } from './live.ts';

const START = 1_000_000;

function rec(chunkTimesS: number[], shownAtS: number | null): Recording {
  return {
    startedAt: START,
    contentType: 'video/webm',
    chunks: chunkTimesS.map((s) => ({ at: START + s * 1000, size: 100 })),
    challenge: { text: 'Give a thumbs up', atS: 12 },
    challengeShownAt: shownAtS === null ? null : START + shownAtS * 1000,
  };
}

const cases: [string, Recording, number, string[]][] = [
  ['recorded live', rec([2, 4, 6, 8, 10, 12, 14, 16, 18, 20], 12), 20, []],
  ['slow network adds no problem', rec([5, 15, 40], 12), 20, []],
  ['old file pushed in quickly', rec([1, 1.5, 2], 12), 60, ['faster_than_real_time']],
  ['stopped before the instruction', rec([2, 4, 6], null), 6, ['challenge_not_shown']],
  ['pushed quickly and no instruction', rec([1], null), 30, ['faster_than_real_time', 'challenge_not_shown']],
  ['nothing arrived', rec([], null), 0, ['no_chunks']],
];

for (const [name, r, seconds, expected] of cases) {
  test(`live check: ${name}`, () => assert.deepEqual(liveProblems(r, seconds), expected));
}

const marks: [string, number, number, boolean][] = [
  ['right after it appeared', 14, 12, true],
  ['just before, clock drift', 10, 12, true],
  ['well before it appeared', 5, 12, false],
  ['long after', 40, 12, false],
];

for (const [name, at, shown, expected] of marks) {
  test(`challenge mark: ${name}`, () => assert.equal(challengeTimeOk(at, shown), expected));
}

test('challenge is one of the list and comes 10 to 30 s in', () => {
  for (const r of [0, 0.5, 0.9999]) {
    const c = pickChallenge(() => r);
    assert.ok(c.text.length > 0);
    assert.ok(!c.text.includes('undefined'), c.text);
    assert.ok(c.hi && !c.hi.includes('undefined'), c.hi);
    assert.ok(c.atS >= 10 && c.atS <= 30, String(c.atS));
  }
});
