import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { canonical, displayName, signatureValid, signPayload } from './credential.ts';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const card = { worker: 'Imran S', outcome: 'pass', steps: [{ id: 'lamp', at: 42 }] };

test('canonical form ignores key order', () => {
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: 3 }] }), canonical({ a: [{ c: 3, d: 2 }], b: 1 }));
});

test('signed card verifies', () => {
  assert.ok(signatureValid(card, signPayload(card, privateKey), publicKey));
});

const edits: [string, object][] = [
  ['outcome changed', { ...card, outcome: 'not_passed' }],
  ['name changed', { ...card, worker: 'Someone E' }],
  ['timestamp moved', { ...card, steps: [{ id: 'lamp', at: 43 }] }],
];

for (const [name, edited] of edits) {
  test(`edited card fails: ${name}`, () => {
    assert.equal(signatureValid(edited as typeof card, signPayload(card, privateKey), publicKey), false);
  });
}

test('signature from another key fails', () => {
  const other = generateKeyPairSync('ed25519');
  assert.equal(signatureValid(card, signPayload(card, other.privateKey), publicKey), false);
});

const names: [string, string][] = [
  ['Imran Shaikh', 'Imran S'],
  ['  Lakshmi  ', 'Lakshmi'],
  ['Ravi Kumar Gowda', 'Ravi G'],
  ['ರಮೇಶ್ ಕುಮಾರ್', 'ರಮೇಶ್ ಕು'],
];

for (const [input, expected] of names) {
  test(`display name: ${input.trim()}`, () => assert.equal(displayName(input), expected));
}
