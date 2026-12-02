import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGE, missingFromReview } from './missing.ts';

const steps = [
  { id: 'strip', physicalTest: false },
  { id: 'pull', physicalTest: true },
];
const done = (at: number | null) => ({ mark: 'done' as const, at });
const known = { compared: true, samePerson: 'yes' as const, noteNeeded: false };
const all = { strip: done(null), pull: done(4) };

for (const [name, marks, challenge, identity, ids] of [
  ['nothing left', all, undefined, known, []],
  ['faces not compared', all, undefined, { ...known, compared: false }, [null]],
  ['identity unanswered', all, undefined, { ...known, samePerson: null }, [null]],
  ['a note is needed', all, undefined, { ...known, noteNeeded: true }, [null]],
  ['unmarked steps', {}, undefined, known, ['strip', 'pull']],
  ['a passed test without a time', { ...all, pull: done(null) }, undefined, known, ['pull']],
  ['a failed test needs no time', { ...all, pull: { mark: 'not_done' as const, at: null } }, undefined, known, []],
  ['instruction unmarked', all, null, known, [CHALLENGE]],
  ['instruction done without a time', all, done(null), known, [CHALLENGE]],
  ['instruction done with a time', all, done(9), known, []],
] as const) {
  test(`before signing: ${name}`, () => {
    assert.deepEqual(missingFromReview(steps, marks, challenge, identity).map((m) => m.id), ids);
  });
}
