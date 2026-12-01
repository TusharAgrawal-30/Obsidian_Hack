import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardIdFrom, cleanProof, FADE_MS, fieldReports, pulse, referral, sameWorker, xrayMissing, type FieldProof } from './setu.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

const proof = (n: number, over: Partial<FieldProof> = {}): FieldProof => ({
  receiptId: `r_${n}`,
  issueId: 'wiring_fault',
  at: NOW - n * DAY,
  guaranteeUntil: NOW - n * DAY + 30 * DAY,
  cameBack: false,
  witness: 'on_site',
  marks: ['done', 'done', 'done', 'done'],
  ...over,
});

test('a job counts as held only after its guarantee runs out', () => {
  const reports = fieldReports([proof(10), proof(40)], NOW);
  assert.equal(reports.length, 1);
  assert.equal(reports[0]!.job, 'r_40');
  assert.equal(reports[0]!.rating, 'good');
});

test('a callback is a poor report at once, in HunarPass job-report shape', () => {
  const [r] = fieldReports([proof(5, { cameBack: true })], NOW);
  assert.deepEqual(Object.keys(r!).sort(), ['at', 'by', 'job', 'rating', 'reason']);
  assert.equal(r!.rating, 'poor');
});

test('fresh field proof keeps a card live', () => {
  const p = pulse({ issuedAt: NOW - 300 * DAY, revoked: false }, [proof(20)], NOW);
  assert.equal(p.status, 'live');
  assert.equal(p.usable, true);
});

test('a new card with no field work yet is usable on its test alone', () => {
  const p = pulse({ issuedAt: NOW - 30 * DAY, revoked: false }, [], NOW);
  assert.equal(p.status, 'test_only');
  assert.equal(p.usable, true);
});

test('with no field proof for 180 days the card fades and stops unlocking gated jobs', () => {
  const p = pulse({ issuedAt: NOW - 400 * DAY, revoked: false }, [], NOW);
  assert.equal(p.status, 'fading');
  assert.equal(p.usable, false);
  assert.equal(p.fadesAt, NOW - 400 * DAY + FADE_MS);
});

test('an old field proof still counts towards fading, not towards live', () => {
  const p = pulse({ issuedAt: NOW - 400 * DAY, revoked: false }, [proof(120)], NOW);
  assert.equal(p.status, 'test_only');
  assert.equal(p.lastProvenAt, NOW - 120 * DAY);
});

test('three callbacks in a row put the card under review, by the HunarPass rule', () => {
  const p = pulse({ issuedAt: NOW - 100 * DAY, revoked: false }, [proof(3, { cameBack: true }), proof(6, { cameBack: true }), proof(9, { cameBack: true }), proof(60)], NOW);
  assert.equal(p.status, 'under_review');
  assert.equal(p.usable, false);
  assert.equal(p.poorStreak, 3);
});

test('a held job between callbacks breaks the streak', () => {
  const p = pulse({ issuedAt: NOW - 200 * DAY, revoked: false }, [proof(3, { cameBack: true }), proof(50), proof(80, { cameBack: true }), proof(90, { cameBack: true })], NOW);
  assert.notEqual(p.status, 'under_review');
});

test('a revoked card is never usable', () => {
  assert.equal(pulse({ issuedAt: NOW - DAY, revoked: true }, [proof(1)], NOW).status, 'revoked');
});

test('clean proofs need the customer on site, nothing back, and no step marked not done', () => {
  assert.equal(cleanProof(proof(1)), true);
  assert.equal(cleanProof(proof(1, { witness: 'confirmed' })), false);
  assert.equal(cleanProof(proof(1, { cameBack: true })), false);
  assert.equal(cleanProof(proof(1, { marks: ['done', 'not_done'] })), false);
  assert.equal(cleanProof(proof(1, { marks: ['cant_tell', 'done'] })), true);
  assert.equal(cleanProof(proof(1, { marks: [] })), false);
});

test('three clean proofs earn the referral', () => {
  assert.equal(referral([proof(1), proof(2)]).ready, false);
  const r = referral([proof(1), proof(2), proof(3, { cameBack: true }), proof(4)]);
  assert.equal(r.ready, true);
  assert.deepEqual(r.receiptIds, ['r_1', 'r_2', 'r_4']);
});

test('missing X-ray steps are listed in rubric order', () => {
  const shot = { sha256: 'x', mark: 'done' as const, note: '', noteHi: '', by: 'none' as const, at: 0 };
  assert.deepEqual(xrayMissing(['isolate', 'twist', 'insulate'], { twist: shot }), ['isolate', 'insulate']);
  assert.deepEqual(xrayMissing(['a'], undefined), ['a']);
});

test('card links are read from HunarPass URLs or bare ids', () => {
  assert.equal(cardIdFrom('https://hunarpass.in/c/c_AbC123xyz'), 'c_AbC123xyz');
  assert.equal(cardIdFrom('http://localhost:8787/c/c_AbC123xyz/'), 'c_AbC123xyz');
  assert.equal(cardIdFrom('c_AbC123xyz'), 'c_AbC123xyz');
  assert.equal(cardIdFrom('https://evil.example/x/c_AbC123xyz'), null);
  assert.equal(cardIdFrom(''), null);
});

test('a card matches the account by first name', () => {
  assert.equal(sameWorker('Ramesh K', 'Ramesh Kumar'), true);
  assert.equal(sameWorker('Salim S', 'Ramesh Kumar'), false);
});
