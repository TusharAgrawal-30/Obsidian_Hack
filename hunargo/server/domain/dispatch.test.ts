import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draw, isPinged, liveWave, step, weight, WAVE_MS, type Candidate } from './dispatch.ts';

const home = { lat: 12.97, lng: 77.59 };
// About 1.1 km per 0.01 degree of latitude.
const at = (dLat: number) => ({ lat: home.lat + dLat, lng: home.lng });

function worker(id: string, dLat: number, extra: Partial<Candidate> = {}): Candidate {
  return {
    id,
    at: at(dLat),
    trades: ['plumber'],
    online: true,
    busy: false,
    verified: false,
    rating: { sum: 0, count: 0 },
    jobsToday: 0,
    jobsNearby: 0,
    ...extra,
  };
}

// Deterministic stand-in for Math.random.
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

test('draw picks without repeats and never more than asked', () => {
  const ids = draw(
    [
      { id: 'a', w: 1 },
      { id: 'b', w: 1 },
      { id: 'c', w: 1 },
      { id: 'd', w: 0 },
    ],
    5,
    seeded(1),
  );
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 3);
  assert.ok(!ids.includes('d'));
});

test('a worker with no jobs today usually beats an equally placed one with many', () => {
  const idle = worker('idle', 0.005);
  const busy = worker('busy', 0.005, { jobsToday: 6 });
  assert.ok(weight(idle, 0.5) > weight(busy, 0.5) * 5);
  const random = seeded(7);
  let idleFirst = 0;
  for (let i = 0; i < 500; i++) {
    const [first] = draw([
      { id: 'idle', w: weight(idle, 0.5) },
      { id: 'busy', w: weight(busy, 0.5) },
    ], 1, random);
    if (first === 'idle') idleFirst++;
  }
  assert.ok(idleFirst > 400, `idle first ${idleFirst} of 500`);
});

test('the first wave only reaches workers within 2 km, of the right trade, online and free', () => {
  const pool = [
    worker('near', 0.01),
    worker('far', 0.05),
    worker('offline', 0.01, { online: false }),
    worker('busy', 0.01, { busy: true }),
    worker('electric', 0.01, { trades: ['electrician'] }),
  ];
  const { dispatch, exhausted } = step({ waves: [] }, pool, 'plumber', home, 0, seeded(3));
  assert.equal(exhausted, false);
  assert.deepEqual(dispatch.waves[0]!.ids, ['near']);
  assert.ok(isPinged(dispatch, 'near', 1000));
  assert.ok(!isPinged(dispatch, 'near', WAVE_MS));
});

test('waves widen after 30 seconds and skip anyone already pinged', () => {
  const pool = [worker('near', 0.01), worker('mid', 0.03), worker('far', 0.06)];
  let d = step({ waves: [] }, pool, 'plumber', home, 0, seeded(3)).dispatch;
  d = step(d, pool, 'plumber', home, WAVE_MS, seeded(3)).dispatch;
  assert.deepEqual(d.waves[1]!.ids, ['mid']);
  const last = step(d, pool, 'plumber', home, 2 * WAVE_MS, seeded(3));
  assert.deepEqual(last.dispatch.waves[2]!.ids, ['far']);
  assert.equal(step(last.dispatch, pool, 'plumber', home, 3 * WAVE_MS, seeded(3)).exhausted, true);
});

test('empty waves are skipped at once instead of making the customer wait', () => {
  const pool = [worker('far', 0.06)];
  const { dispatch } = step({ waves: [] }, pool, 'plumber', home, 0, seeded(3));
  assert.equal(dispatch.waves.length, 3);
  assert.deepEqual(liveWave(dispatch, 0)!.ids, ['far']);
});

test('nobody in range ends the search', () => {
  assert.equal(step({ waves: [] }, [], 'plumber', home, 0, seeded(3)).exhausted, true);
});

test('a guarantee callback goes to the original worker alone first', () => {
  const pool = [worker('a', 0.001), worker('b', 0.001), worker('orig', 0.015)];
  const { dispatch } = step({ waves: [], preferredId: 'orig' }, pool, 'plumber', home, 0, seeded(3));
  assert.deepEqual(dispatch.waves[0]!.ids, ['orig']);
});

test('a gated job pings only workers with a live card for its rubric', () => {
  const origin = { lat: 18.5, lng: 73.8 };
  const base = { at: origin, trades: ['electrician'], online: true, busy: false, verified: false, rating: { sum: 0, count: 0 }, jobsToday: 0, jobsNearby: 0 };
  const pool = [
    { ...base, id: 'a', passes: ['wire-joint'] },
    { ...base, id: 'b', passes: [] },
    { ...base, id: 'c' },
  ];
  const { dispatch } = step({ waves: [] }, pool, 'electrician', origin, 0, () => 0.5, 'wire-joint');
  assert.deepEqual(dispatch.waves[0]!.ids, ['a']);
  const open = step({ waves: [] }, pool, 'electrician', origin, 0, () => 0.5);
  assert.equal(open.dispatch.waves[0]!.ids.length, 3);
});
