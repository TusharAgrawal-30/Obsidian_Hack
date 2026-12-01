import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fill, TEXT, type TextKey } from './i18n.ts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const keys = Object.keys(TEXT.en) as TextKey[];

test('every Hindi string is filled in', () => {
  for (const key of keys) assert.ok(TEXT.hi[key].trim(), key);
});

test('Hindi strings use the same blanks as the English', () => {
  for (const key of keys) assert.deepEqual(placeholders(TEXT.hi[key]), placeholders(TEXT.en[key]), key);
});

test('Hindi strings are not left in English', () => {
  const english = keys.filter((k) => TEXT.en[k] && TEXT.hi[k] === TEXT.en[k]);
  assert.deepEqual(english, []);
});

const fills: [string, string, Record<string, string | number>, string][] = [
  ['one blank', 'Batch {batch}', { batch: 'B-1' }, 'Batch B-1'],
  ['two blanks', '{a} and {b}', { a: 1, b: 2 }, '1 and 2'],
  ['a blank with no value stays', 'Step {n}', {}, 'Step {n}'],
  ['the same blank twice', '{x}{x}', { x: 'y' }, 'yy'],
];

for (const [name, template, values, expected] of fills) {
  test(`fill: ${name}`, () => assert.equal(fill(template, values), expected));
}
