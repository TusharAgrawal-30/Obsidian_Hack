import { km, type Point } from './geo.ts';
import { bayes, type RatingSum } from './rating.ts';

// Each wave pings a few nearby workers at once; the first to accept gets the job.
export const WAVE_MS = 30_000;
export const WAVE_RADII_KM = [2, 4, 8];
export const PER_WAVE = 3;

export type Candidate = {
  id: string;
  at: Point;
  trades: string[];
  online: boolean;
  busy: boolean;
  verified: boolean;
  rating: RatingSum;
  jobsToday: number;
  // Confirmed jobs near this house: the neighbours' trust.
  jobsNearby: number;
  // HunarPass rubrics whose card is live for this worker (see setu.ts).
  passes?: string[];
};

export type Wave = { at: number; radiusKm: number; ids: string[] };
export type Dispatch = { waves: Wave[]; preferredId?: string | null };

// Close, skilled, well rated, and not already busy all day. The last factor spreads work
// to people who have had none yet, instead of feeding whoever is on top.
export function weight(c: Candidate, distanceKm: number): number {
  return (
    Math.exp(-distanceKm / 2) *
    (c.verified ? 1.5 : 1) *
    (bayes(c.rating) / 5) *
    (1 / (1 + c.jobsToday)) *
    (1 + 0.1 * Math.min(c.jobsNearby, 10))
  );
}

// needs: a risky job goes only to workers whose HunarPass card for that rubric is still live.
export function eligible(c: Candidate, trade: string, origin: Point, radiusKm: number, pinged: Set<string>, needs: string | null = null): boolean {
  if (needs && !c.passes?.includes(needs)) return false;
  return c.online && !c.busy && c.trades.includes(trade) && !pinged.has(c.id) && km(c.at, origin) <= radiusKm;
}

// Weighted lottery without replacement. random() returns [0, 1) and is injectable for tests.
export function draw(pool: { id: string; w: number }[], n: number, random: () => number): string[] {
  const left = pool.filter((p) => p.w > 0);
  const picked: string[] = [];
  while (picked.length < n && left.length) {
    const total = left.reduce((s, p) => s + p.w, 0);
    let r = random() * total;
    let i = 0;
    while (i < left.length - 1 && r >= left[i]!.w) r -= left[i++]!.w;
    picked.push(left[i]!.id);
    left.splice(i, 1);
  }
  return picked;
}

export const pingedIds = (d: Dispatch) => new Set(d.waves.flatMap((w) => w.ids));

export function liveWave(d: Dispatch, now: number): Wave | null {
  const last = d.waves.at(-1);
  return last && last.ids.length && now - last.at < WAVE_MS ? last : null;
}

// Moves the search forward to now. Called on every poll, so no timer is needed.
// An empty wave is skipped at once; once the widest wave has run out, nobody is left.
export function step(
  d: Dispatch,
  pool: Candidate[],
  trade: string,
  origin: Point,
  now: number,
  random: () => number,
  needs: string | null = null,
): { dispatch: Dispatch; exhausted: boolean } {
  let current = d;
  for (;;) {
    if (liveWave(current, now)) return { dispatch: current, exhausted: false };
    if (current.waves.length >= WAVE_RADII_KM.length) return { dispatch: current, exhausted: true };
    const radiusKm = WAVE_RADII_KM[current.waves.length]!;
    const pinged = pingedIds(current);
    const options = pool.filter((c) => eligible(c, trade, origin, radiusKm, pinged, needs));
    // A guarantee callback goes first to the worker who did the job, alone.
    const preferred = current.waves.length === 0 && d.preferredId ? options.find((c) => c.id === d.preferredId) : undefined;
    const ids = preferred
      ? [preferred.id]
      : draw(options.map((c) => ({ id: c.id, w: weight(c, km(c.at, origin)) })), PER_WAVE, random);
    current = { ...current, waves: [...current.waves, { at: now, radiusKm, ids }] };
  }
}

export function isPinged(d: Dispatch, workerId: string, now: number): boolean {
  return liveWave(d, now)?.ids.includes(workerId) ?? false;
}
