import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileNumber, nextStatus, type RequestEvent, type RequestStatus } from './request.ts';

const moves: [RequestStatus, RequestEvent, RequestStatus | null][] = [
  ['open', 'start', 'in_progress'],
  ['open', 'cancel', 'cancelled'],
  ['open', 'card_issued', null],
  ['in_progress', 'start', 'in_progress'],
  ['in_progress', 'card_issued', 'done'],
  ['in_progress', 'cancel', null],
  ['done', 'start', null],
  ['done', 'cancel', null],
  ['cancelled', 'start', null],
  ['cancelled', 'card_issued', null],
];

for (const [from, event, to] of moves) {
  test(`request ${from} + ${event} -> ${to}`, () => assert.equal(nextStatus(from, event), to));
}

const numbers: [string, string | null][] = [
  ['9876543210', '9876543210'],
  ['+91 98765 43210', '9876543210'],
  ['091-9876543210', null],
  ['09876543210', '9876543210'],
  ['919876543210', '9876543210'],
  ['(+91) 98765-43210', '9876543210'],
  ['5876543210', null],
  ['98765', null],
  ['98765432101', null],
  ['abc', null],
];

for (const [raw, expected] of numbers) {
  test(`mobile number "${raw}"`, () => assert.equal(mobileNumber(raw), expected));
}
