import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkField, checkReferral, poorRun, type JobReport } from './setu.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-02T10:00:00Z');

const rep = (rating: 'good' | 'poor', at: number): JobReport => ({ job: `r_${at}`, rating, reason: rating, at, by: 'HunarGo customer' });

const field = (reports: JobReport[], over: Record<string, unknown> = {}) => ({
  v: 1,
  kind: 'hunargo_field',
  credentialId: 'c_abc123',
  status: 'live',
  proofs: reports.length,
  held: reports.filter((r) => r.rating === 'good').length,
  cameBack: reports.filter((r) => r.rating === 'poor').length,
  pending: 0,
  stepsDone: 8,
  stepsShown: 8,
  poorStreak: 0,
  lastProvenAt: '2026-11-20T00:00:00.000Z',
  reports,
  checkedAt: '2026-12-02T10:00:00.000Z',
  ...over,
});

test('poorRun counts poor reports at the end, in time order', () => {
  assert.equal(poorRun([]), 0);
  assert.equal(poorRun([rep('poor', 1), rep('good', 2), rep('poor', 3), rep('poor', 4)]), 2);
  // Out of order in the list, but the good one is newest.
  assert.equal(poorRun([rep('good', 9), rep('poor', 3), rep('poor', 4), rep('poor', 5)]), 0);
});

test('a signed field record for this card is accepted', () => {
  const r = checkField(field([rep('good', 1), rep('good', 2)]), true, 'c_abc123');
  assert.ok(r.ok);
  assert.equal(r.needsReview, false);
});

test('HunarPass applies its own review rule, whatever status HunarGo sent', () => {
  const r = checkField(field([rep('good', 1), rep('poor', 2), rep('poor', 3), rep('poor', 4)], { status: 'live' }), true, 'c_abc123');
  assert.ok(r.ok);
  assert.equal(r.poorRun, 3);
  assert.equal(r.needsReview, true);
});

test('a field record is refused when the signature fails, it names another card, or it is not a field record', () => {
  assert.deepEqual(checkField(field([]), false, 'c_abc123'), { ok: false, error: 'invalid_signature' });
  assert.deepEqual(checkField(field([]), true, 'c_other1'), { ok: false, error: 'wrong_card' });
  assert.deepEqual(checkField({ kind: 'hunarpass_referral' }, true, 'c_abc123'), { ok: false, error: 'malformed' });
});

const proof = (witness: string, marks: string[]) => ({ receiptId: 'r_1', issueId: 'fan_not_working', issuedAt: '2026-11-01T00:00:00Z', witness, marks });

const referral = (over: Record<string, unknown> = {}) => ({
  v: 1,
  id: 'f_xyz789',
  kind: 'hunarpass_referral',
  worker: { id: 'w_1', name: 'Mohan S' },
  rubricId: 'wire-joint',
  task: 'Join two wires',
  proofs: [proof('on_site', ['done', 'done']), proof('on_site', ['done', 'cant_tell']), proof('on_site', ['done'])],
  demand: { jobs30d: 14, liveCardsNearby: 1, radiusKm: 3 },
  issuedAt: new Date(NOW - 2 * DAY).toISOString(),
  expiresAt: new Date(NOW + 58 * DAY).toISOString(),
  ...over,
});

test('a valid referral with three clean jobs opens the test', () => {
  const r = checkReferral(referral(), true, 'f_xyz789', ['wire-joint'], NOW);
  assert.ok(r.ok);
  assert.equal(r.cleanJobs, 3);
});

test('referrals are refused for a bad signature, expiry, unknown task, or jobs that do not count', () => {
  const ids = ['wire-joint'];
  assert.equal(checkReferral(referral(), false, 'f_xyz789', ids, NOW).ok, false);
  assert.deepEqual(checkReferral(referral({ expiresAt: new Date(NOW - 1).toISOString() }), true, 'f_xyz789', ids, NOW), { ok: false, error: 'expired' });
  assert.deepEqual(checkReferral(referral({ rubricId: 'roofing' }), true, 'f_xyz789', ids, NOW), { ok: false, error: 'unknown_task' });
  assert.deepEqual(checkReferral(referral(), true, 'f_other1', ids, NOW), { ok: false, error: 'wrong_referral' });
  const weak = referral({ proofs: [proof('on_site', ['done']), proof('confirmed', ['done']), proof('on_site', ['not_done'])] });
  assert.deepEqual(checkReferral(weak, true, 'f_xyz789', ids, NOW), { ok: false, error: 'not_enough_jobs' });
});
