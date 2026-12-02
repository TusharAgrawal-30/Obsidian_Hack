import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagged, MAX_REPORTS, poorStreak, reportProblem, tally, type JobReport, type Rating } from './feedback.ts';

const reports = (letters: string): JobReport[] =>
  [...letters].map((c, i) => ({ job: `Job ${i}`, rating: c === 'g' ? 'good' : 'poor', reason: c === 'g' ? '' : 'late', at: i, by: 'm' }));

for (const [name, letters, seen, streak, isFlagged] of [
  ['no reports', '', 0, 0, false],
  ['two poor', 'pp', 0, 2, false],
  ['three poor', 'ppp', 0, 3, true],
  ['a good report breaks the run', 'ppgpp', 0, 2, false],
  ['run after a good report', 'gppp', 0, 3, true],
  ['good report last', 'pppg', 0, 0, false],
  ['reviewed reports no longer count', 'ppp', 3, 0, false],
  ['two more after a review', 'ppppp', 3, 2, false],
  ['three more after a review', 'pppppp', 3, 3, true],
] as const) {
  test(`streak: ${name}`, () => {
    assert.equal(poorStreak(reports(letters), seen), streak);
    assert.equal(flagged(reports(letters), seen), isFlagged);
  });
}

for (const [name, job, rating, reason, expected] of [
  ['a new job', 'Site 9', 'good', '', null],
  ['a poor report with a reason', 'Site 9', 'poor', 'Loose joint', null],
  ['a poor report without a reason', 'Site 9', 'poor', '  ', 'reason_needed'],
  ['the same job again', 'Job 0', 'good', '', 'job_already_reported'],
  ['the same job in other letters', '  job   0 ', 'good', '', 'job_already_reported'],
] as [string, string, Rating, string, string | null][]) {
  test(`report: ${name}`, () => assert.equal(reportProblem(reports('g'), { job, rating, reason }), expected));
}

test('report: the list has a limit', () => {
  assert.equal(reportProblem(reports('g'.repeat(MAX_REPORTS)), { job: 'new', rating: 'good', reason: '' }), 'too_many_reports');
});

test('tally counts each rating', () => assert.deepEqual(tally(reports('gpgp g'.replaceAll(' ', ''))), { good: 3, poor: 2 }));
