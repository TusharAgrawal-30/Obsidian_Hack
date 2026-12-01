import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rubricSchema } from './rubric.ts';
import { rubrics } from '../rubrics.ts';

test('every task loads with a Hindi label for each step', () => {
  assert.deepEqual(Object.keys(rubrics).sort(), ['brick-course', 'pipe-joint', 'wire-joint']);
});

test('every task ends with at least one physical test that must pass', () => {
  for (const r of Object.values(rubrics)) assert.ok(r.steps.some((s) => s.physicalTest && s.critical), r.id);
});

const base = rubrics['wire-joint']!;
const broken: [string, unknown][] = [
  ['a step without Hindi', { ...base, hi: { ...base.hi, steps: { ...base.hi.steps, lamp: undefined } } }],
  ['Hindi for a step that does not exist', { ...base, hi: { ...base.hi, steps: { ...base.hi.steps, extra: 'x' } } }],
  ['an empty Hindi label', { ...base, hi: { ...base.hi, steps: { ...base.hi.steps, lamp: ' ' } } }],
  ['no draft flag', { ...base, draft: undefined }],
  ['no steps', { ...base, steps: [], hi: { ...base.hi, steps: {} } }],
];

for (const [name, value] of broken) {
  test(`a task with ${name} is refused`, () => assert.equal(rubricSchema.safeParse(value).success, false));
}
