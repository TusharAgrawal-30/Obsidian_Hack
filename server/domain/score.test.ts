import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueBlockers, missingSteps, outcome, testsWithoutTime, timesOutOfRange, type StepMark } from './score.ts';
import type { Rubric } from './rubric.ts';

const rubric: Rubric = {
  id: 'r',
  trade: 't',
  task: 't',
  setup: 's',
  steps: [
    { id: 'strip', label: '', critical: false, physicalTest: false },
    { id: 'twist', label: '', critical: true, physicalTest: false },
    { id: 'lamp', label: '', critical: true, physicalTest: true },
  ],
};

const m = (mark: StepMark['mark'], at: number | null = 5): StepMark => ({ mark, at });

const outcomes: [string, Record<string, StepMark>, string][] = [
  ['all done', { strip: m('done'), twist: m('done'), lamp: m('done') }, 'pass'],
  ['non-critical step missed', { strip: m('not_done'), twist: m('done'), lamp: m('done') }, 'pass'],
  ['critical step missed', { strip: m('done'), twist: m('not_done'), lamp: m('done') }, 'not_passed'],
  ['critical step unclear', { strip: m('done'), twist: m('cant_tell'), lamp: m('done') }, 'retake'],
  ['missed beats unclear', { strip: m('done'), twist: m('cant_tell'), lamp: m('not_done') }, 'not_passed'],
];

for (const [name, marks, expected] of outcomes) {
  test(`outcome: ${name}`, () => assert.equal(outcome(rubric, marks), expected));
}

test('missing marks are listed', () => {
  assert.deepEqual(missingSteps(rubric, { twist: m('done') }), ['strip', 'lamp']);
});

test('a passed physical test needs a timestamp', () => {
  assert.deepEqual(testsWithoutTime(rubric, { lamp: m('done', null) }), ['lamp']);
  assert.deepEqual(testsWithoutTime(rubric, { lamp: m('not_done', null) }), []);
});

const ranges: [string, number | null, number, string[]][] = [
  ['inside the video', 9, 10, []],
  ['no time', null, 10, []],
  ['past the end', 10, 10, ['lamp']],
];

for (const [name, at, seconds, expected] of ranges) {
  test(`mark times: ${name}`, () => assert.deepEqual(timesOutOfRange({ lamp: { mark: 'done', at } }, seconds), expected));
}

type BlockerCase = [string, string | null, Parameters<typeof issueBlockers>[1], Parameters<typeof issueBlockers>[2], string[]];
const blockers: BlockerCase[] = [
  ['clean', null, 'heard', 'yes', []],
  ['not yet reviewed', null, 'heard', null, []],
  ['speech not checked', null, 'not_checked', 'yes', []],
  ['code not heard', null, 'not_heard', 'yes', ['code_not_heard']],
  ['reused video', 'a_1', 'heard', 'yes', ['reused_video']],
  ['witness says not the same person', null, 'heard', 'no', ['person_not_confirmed']],
  ['witness cannot tell', null, 'heard', 'cant_tell', ['person_not_confirmed']],
];

for (const [name, reused, code, same, expected] of blockers) {
  test(`blockers: ${name}`, () => assert.deepEqual(issueBlockers(reused, code, same), expected));
}
