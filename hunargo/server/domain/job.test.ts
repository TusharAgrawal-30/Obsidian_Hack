import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountOk, maskPhone, mobileNumber, nextStatus, startCode, upiId, upiLink } from './job.ts';

test('a booked job moves from ping to confirmed in order', () => {
  let s = nextStatus('pinging', 'accept');
  assert.equal(s, 'assigned');
  s = nextStatus(s!, 'arrive');
  assert.equal(s, 'arrived');
  s = nextStatus(s!, 'finish');
  assert.equal(s, 'awaiting_confirm');
  assert.equal(nextStatus(s!, 'confirm'), 'completed');
});

test('illegal moves are refused', () => {
  assert.equal(nextStatus('pinging', 'finish'), null);
  assert.equal(nextStatus('assigned', 'confirm'), null);
  assert.equal(nextStatus('completed', 'cancel'), null);
  // Once the worker is inside the house, the customer cannot cancel the job away.
  assert.equal(nextStatus('arrived', 'cancel'), null);
});

test('start codes are four digits', () => {
  for (let i = 0; i < 50; i++) assert.match(startCode(), /^\d{4}$/);
});

test('amounts are whole rupees within limits', () => {
  assert.ok(amountOk(300));
  assert.ok(!amountOk(0));
  assert.ok(!amountOk(12.5));
  assert.ok(!amountOk(1_000_000));
  assert.ok(!amountOk('300'));
});

test('phones and UPI IDs', () => {
  assert.equal(mobileNumber('+91 98765 43210'), '9876543210');
  assert.equal(mobileNumber('12345'), null);
  assert.equal(maskPhone('9876543210'), '98•••••210');
  assert.equal(upiId(' Ramesh.K@okaxis '), 'ramesh.k@okaxis');
  assert.equal(upiId('not a upi'), null);
  assert.match(upiLink('r@ok', 'Ramesh K', 300, 'HunarGo'), /^upi:\/\/pay\?pa=r%40ok&pn=Ramesh\+K&am=300&cu=INR/);
});
