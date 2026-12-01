import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { addRating, bayes, NO_RATINGS, shown } from './rating.ts';
import { LATE_AFTER_MS, payerScore, type PayerEvent } from './payer.ts';
import { guaranteeOpen, receiptValid, signReceipt, witness, type ReceiptPayload } from './receipt.ts';
import { monthsBack, summarise } from './kamai.ts';
import { km } from './geo.ts';

test('a newcomer with one bad rating is not buried below the prior', () => {
  const one = addRating(NO_RATINGS, 1);
  assert.ok(bayes(one) > 3);
  assert.equal(shown(one), 1);
  assert.equal(shown(NO_RATINGS), null);
  assert.throws(() => addRating(NO_RATINGS, 6));
});

test('payer score flags customers who leave workers unpaid', () => {
  const now = 10 * LATE_AFTER_MS;
  const unpaid: PayerEvent = { at: 0, paid: 'later', paidAt: null, workerSays: null };
  const ok: PayerEvent = { at: 0, paid: 'now', paidAt: null, workerSays: 'good' };
  assert.equal(payerScore([ok, ok], now).flagged, false);
  assert.equal(payerScore([unpaid], now).flagged, false);
  const two = payerScore([unpaid, unpaid, ok], now);
  assert.equal(two.flagged, true);
  assert.equal(two.unpaidLate, 2);
  // Paying late but within three days counts as on time.
  assert.equal(payerScore([{ ...unpaid, paidAt: LATE_AFTER_MS - 1 }], now).paidOnTime, 1);
  const poor: PayerEvent = { ...ok, workerSays: 'poor' };
  assert.equal(payerScore([ok, poor, poor, poor], now).flagged, true);
  assert.equal(payerScore([poor, poor, poor, ok], now).flagged, false);
});

const payload: ReceiptPayload = {
  v: 1,
  id: 'r_1',
  jobId: 'j_1',
  kind: 'walk_in',
  worker: { id: 'w_1', name: 'Ramesh K' },
  customer: '98•••••210',
  trade: 'electrician',
  issueId: 'fan_repair',
  work: 'Ceiling fan not running or slow',
  amount: 250,
  currency: 'INR',
  payment: 'now',
  method: 'upi',
  area: { lat: 12.97, lng: 77.59 },
  witness: 'on_site',
  distanceM: 12,
  stars: 5,
  afterPhotoSha256: null,
  guaranteeUntil: '2027-01-01T00:00:00.000Z',
  issuedAt: '2026-12-01T00:00:00.000Z',
};

test('a receipt changed after signing fails its check', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const sig = signReceipt(payload, privateKey);
  assert.ok(receiptValid(payload, sig, publicKey));
  assert.ok(!receiptValid({ ...payload, amount: 2500 }, sig, publicKey));
  assert.ok(!receiptValid(payload, 'not-a-signature', publicKey));
});

test('witness strength', () => {
  assert.equal(witness(50, false), 'on_site');
  assert.equal(witness(5000, false), 'confirmed');
  assert.equal(witness(null, true), 'on_site');
  assert.equal(witness(null, false), 'confirmed');
});

test('guarantee window', () => {
  assert.ok(guaranteeOpen(payload, Date.parse('2026-12-15')));
  assert.ok(!guaranteeOpen(payload, Date.parse('2027-02-01')));
  assert.ok(!guaranteeOpen({ ...payload, guaranteeUntil: null }, 0));
});

test('income summary counts only money that was paid', () => {
  const rows = [
    { payload, received: false },
    { payload: { ...payload, id: 'r_2', payment: 'later' as const, amount: 400 }, received: false },
    { payload: { ...payload, id: 'r_3', payment: 'later' as const, amount: 600, issuedAt: '2026-11-10T00:00:00.000Z' }, received: true },
  ];
  const s = summarise(rows, Date.parse('2026-10-01'), Date.parse('2026-12-31'));
  assert.equal(s.jobs, 2);
  assert.equal(s.total, 850);
  assert.deepEqual(s.months, [
    { month: '2026-11', jobs: 1, total: 600 },
    { month: '2026-12', jobs: 1, total: 250 },
  ]);
  assert.equal(s.trades.electrician, 2);
  assert.ok(monthsBack(Date.parse('2026-12-01'), 6) < Date.parse('2026-06-02'));
});

test('distance', () => {
  const d = km({ lat: 12.97, lng: 77.59 }, { lat: 12.98, lng: 77.59 });
  assert.ok(d > 1.0 && d < 1.2);
});
