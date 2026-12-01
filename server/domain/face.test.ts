import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, cosine, faceWindows, lookalikes, overall, type FaceResult } from './face.ts';

const windows: [number, number, number][] = [
  [180, 15, 165],
  [30, 15, 15],
  [22, 11, 11],
  [9, 4, 5],
  [1, 1, 0],
];

for (const [seconds, length, endFrom] of windows) {
  test(`face windows for ${seconds} s`, () => {
    assert.deepEqual(faceWindows(seconds), { start: { from: 0, length }, end: { from: endFrom, length } });
  });
}

test('cosine', () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0, 0], [1, 0]), 0);
});

const scores: [number | null, FaceResult][] = [
  [0.9, 'match'],
  [0.6, 'match'],
  [0.5, 'unsure'],
  [0.2, 'no_match'],
  [null, 'no_face'],
];
for (const [score, expected] of scores) test(`classify ${score}`, () => assert.equal(classify(score), expected));

const combos: [FaceResult[], FaceResult][] = [
  [['match', 'match', 'match'], 'match'],
  [['match', 'unsure'], 'unsure'],
  [['unsure', 'no_face'], 'no_face'],
  [['match', 'no_match', 'no_face'], 'no_match'],
];
for (const [results, expected] of combos) test(`overall ${results.join('+')}`, () => assert.equal(overall(results), expected));

test('lookalikes skip the same name and weak scores', () => {
  const me = [1, 0, 0];
  const earlier = [
    { assessmentId: 'a1', workerName: 'Ravi Kumar', batch: 'B1', embedding: [1, 0, 0] },
    { assessmentId: 'a2', workerName: 'ravi kumar ', batch: 'B2', embedding: [1, 0, 0] },
    { assessmentId: 'a3', workerName: 'Someone Else', batch: 'B3', embedding: [0, 1, 0] },
    { assessmentId: 'a4', workerName: 'Imran Shaikh', batch: 'B4', embedding: [0.9, 0.1, 0] },
  ];
  assert.deepEqual(
    lookalikes(me, earlier, 'Ravi Kumar').map((l) => l.assessmentId),
    ['a4'],
  );
});
