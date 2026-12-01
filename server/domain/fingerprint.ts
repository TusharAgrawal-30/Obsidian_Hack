// Difference hash of a 33x32 greyscale frame: each bit says whether a pixel is brighter than its right neighbour.
// Measured on two real takes from the same spot and a re-encoded copy: copies differ in at most 5.4% of bits,
// different takes in at least 13.3%. A 9x8 hash could not tell them apart.

export const FRAME_W = 33;
export const FRAME_H = 32;
export const HASH_BITS = (FRAME_W - 1) * FRAME_H;
export const NEAR_SHARE = 0.09;
export const REUSE_RATIO = 0.5;
export const MIN_FRAMES = 3;
const MIN_CONTRAST = 6;

const POPCOUNT = Uint8Array.from({ length: 256 }, (_, n) => {
  let c = 0;
  for (let x = n; x; x >>= 1) c += x & 1;
  return c;
});

// Returns null for flat frames (black, covered lens), which would otherwise match each other.
export function frameHash(pixels: Uint8Array): Uint8Array | null {
  if (pixels.length !== FRAME_W * FRAME_H) throw new Error(`expected ${FRAME_W * FRAME_H} pixels`);
  const mean = pixels.reduce((a, b) => a + b, 0) / pixels.length;
  const variance = pixels.reduce((a, b) => a + (b - mean) ** 2, 0) / pixels.length;
  if (Math.sqrt(variance) < MIN_CONTRAST) return null;
  const hash = new Uint8Array(HASH_BITS / 8);
  let bit = 0;
  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W - 1; x++, bit++) {
      const i = y * FRAME_W + x;
      if (pixels[i]! > pixels[i + 1]!) hash[bit >> 3]! |= 0x80 >> (bit & 7);
    }
  }
  return hash;
}

export function hammingDistance(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) n += POPCOUNT[a[i]! ^ b[i]!]!;
  return n;
}

// Share of the new video's frames that closely match some frame of the earlier video.
export function reuseRatio(fresh: Uint8Array[], earlier: Uint8Array[]): number {
  if (fresh.length < MIN_FRAMES || earlier.length < MIN_FRAMES) return 0;
  const limit = Math.floor(HASH_BITS * NEAR_SHARE);
  const near = fresh.filter((f) => earlier.some((e) => hammingDistance(f, e) <= limit));
  return near.length / fresh.length;
}

export function looksReused(fresh: Uint8Array[], earlier: Uint8Array[]): boolean {
  return reuseRatio(fresh, earlier) >= REUSE_RATIO;
}
