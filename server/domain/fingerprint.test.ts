import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRAME_H, FRAME_W, HASH_BITS, frameHash, hammingDistance, looksReused, reuseRatio } from './fingerprint.ts';

const frame = (f: (x: number, y: number) => number) => {
  const px = new Uint8Array(FRAME_W * FRAME_H);
  for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) px[y * FRAME_W + x] = f(x, y);
  return px;
};

// Pseudo-random generator (mulberry32), so each seed gives an unrelated scene.
const rng = (seed: number) => {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
};

const scene = (seed: number) => {
  const r = rng(seed);
  return frame(() => Math.floor(r() * 256));
};

// Flips a given share of the hash bits, standing in for compression noise or a new take.
const perturb = (hash: Uint8Array, share: number, seed: number) => {
  const out = hash.slice();
  const r = rng(seed);
  const flips = new Set<number>();
  while (flips.size < Math.round(HASH_BITS * share)) flips.add(Math.floor(r() * HASH_BITS));
  for (const bit of flips) out[bit >> 3]! ^= 0x80 >> (bit & 7);
  return out;
};

test('flat frames give no hash', () => {
  assert.equal(frameHash(frame(() => 0)), null);
  assert.equal(frameHash(frame(() => 128)), null);
});

test('small brightness changes keep the hash close', () => {
  const base = scene(1);
  const brighter = frame((x, y) => Math.min(255, base[y * FRAME_W + x]! + 2));
  assert.ok(hammingDistance(frameHash(base)!, frameHash(brighter)!) <= HASH_BITS * 0.05);
});

test('unrelated scenes are far apart', () => {
  assert.ok(hammingDistance(frameHash(scene(1))!, frameHash(scene(2))!) > HASH_BITS * 0.3);
});

const clip = (seeds: number[]) => seeds.map((s) => frameHash(scene(s))!);
const shifted = (hashes: Uint8Array[], share: number) => hashes.map((h, i) => perturb(h, share, 100 + i));

const original = clip([1, 2, 3, 4, 5]);

const cases: [string, Uint8Array[], Uint8Array[], boolean][] = [
  ['same clip', original, original, true],
  ['re-encoded copy (4% of bits changed)', shifted(original, 0.04), original, true],
  ['clip trimmed at the start', original.slice(2), original, true],
  ['new take in the same spot (13% changed)', shifted(original, 0.13), original, false],
  ['unrelated clip', clip([6, 7, 8, 9]), original, false],
  ['one shared frame only', [original[0]!, ...clip([6, 7, 8])], original, false],
  ['too few frames to judge', original.slice(0, 2), original, false],
];

for (const [name, fresh, earlier, expected] of cases) {
  test(`reuse: ${name}`, () => assert.equal(looksReused(fresh, earlier), expected, `ratio ${reuseRatio(fresh, earlier)}`));
}
