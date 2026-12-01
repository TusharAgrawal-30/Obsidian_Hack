import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueBlockers, missingSteps, outcome, testsWithoutTime, type StepMark } from './score.ts';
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

const blockers: [string, string | null, Parameters<typeof issueBlockers>[1], string[]][] = [
  ['clean', null, 'heard', []],
  ['speech not checked', null, 'not_checked', []],
  ['code not heard', null, 'not_heard', ['code_not_heard']],
  ['reused video', 'a_1', 'heard', ['reused_video']],
];

for (const [name, reused, code, expected] of blockers) {
  test(`blockers: ${name}`, () => assert.deepEqual(issueBlockers(reused, code), expected));
}
