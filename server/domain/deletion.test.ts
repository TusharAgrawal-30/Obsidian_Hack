import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Assessment } from '../store.ts';
import { assessmentFiles, deleteKey, deleteKeyValid, scrubbed } from './deletion.ts';

const SECRET = 'test-secret';
const key = deleteKey('c_1', SECRET);

const keys: [string, string, string, boolean][] = [
  ['the key made for this card', 'c_1', key, true],
  ['the key of another card', 'c_1', deleteKey('c_2', SECRET), false],
  ['a key made with another secret', 'c_1', deleteKey('c_1', 'other'), false],
  ['a shortened key', 'c_1', key.slice(0, -1), false],
  ['an empty key', 'c_1', '', false],
];

for (const [name, id, given, expected] of keys) {
  test(`delete key: ${name}`, () => assert.equal(deleteKeyValid(id, given, SECRET), expected));
}

test('delete key is long enough that it cannot be guessed', () => assert.ok(key.length >= 32));

const stored: Parameters<typeof assessmentFiles>[0] = {
  id: 'a_1',
  frameCount: 2,
  faceFrames: { start: 1, end: 2 },
  videoExt: 'webm',
  publicFrames: { lamp: 'a_1/public/lamp.jpg' },
};

const fileCases: [string, typeof stored, string[]][] = [
  [
    'a reviewed live recording',
    stored,
    [
      'a_1/video.webm',
      'a_1/photo.jpg',
      'a_1/frames/001.jpg',
      'a_1/frames/002.jpg',
      'a_1/faces/start-01.jpg',
      'a_1/faces/end-01.jpg',
      'a_1/faces/end-02.jpg',
      'a_1/public/lamp.jpg',
    ],
  ],
  [
    'an upload with no face stills or card photos',
    { ...stored, frameCount: 1, faceFrames: { start: 0, end: 0 }, videoExt: 'mp4', publicFrames: {} },
    ['a_1/video.mp4', 'a_1/photo.jpg', 'a_1/frames/001.jpg'],
  ],
];

for (const [name, a, expected] of fileCases) {
  test(`files to delete: ${name}`, () => assert.deepEqual(assessmentFiles(a), expected));
}

test('deleting keeps the marks and frame fingerprints, and drops the name and face data', () => {
  const before = {
    ...stored,
    workerName: 'Imran Shaikh',
    heard: 'four two one seven',
    face: { result: 'match' },
    faceEmbedding: [0.1, 0.2],
    hashes: ['abc'],
    review: { marks: {}, outcome: 'pass', reviewedAt: 1 },
  } as unknown as Assessment;
  const after = scrubbed(before, 99);
  const kept = { workerName: '', heard: null, face: null, faceEmbedding: null, publicFrames: {}, deletedAt: 99 };
  for (const [field, value] of Object.entries(kept)) assert.deepEqual(after[field as keyof Assessment], value, field);
  assert.deepEqual(after.faceFrames, { start: 0, end: 0 });
  assert.deepEqual(after.hashes, ['abc']);
  assert.deepEqual(after.review, before.review);
});
