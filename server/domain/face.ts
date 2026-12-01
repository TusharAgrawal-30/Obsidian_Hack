export type FaceResult = 'match' | 'unsure' | 'no_match' | 'no_face';
// The witness's own judgement after comparing their photo with the video. This decides; the model only advises.
export type SamePerson = 'yes' | 'no' | 'cant_tell';
export const SAME_PERSON = ['yes', 'no', 'cant_tell'] as const;

export const EMBEDDING_LENGTH = 1024;
// Advisory only. On real takes in indoor light this model scored the same person 0.68 to 0.90 and different
// people 0.75 to 0.84, so no threshold separates them; the witness decides.
export const MATCH_AT = 0.6;
export const UNSURE_AT = 0.45;

const WINDOW_S = 15;

export type Window = { from: number; length: number };

// The first and last 15 seconds. Short takes are halved so a moment is never compared with itself.
export function faceWindows(seconds: number): { start: Window; end: Window } {
  const length = Math.max(1, Math.min(WINDOW_S, Math.floor(seconds / 2)));
  return { start: { from: 0, length }, end: { from: Math.max(0, seconds - length), length } };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function classify(score: number | null): FaceResult {
  if (score === null) return 'no_face';
  if (score >= MATCH_AT) return 'match';
  return score >= UNSURE_AT ? 'unsure' : 'no_match';
}

const SEVERITY: FaceResult[] = ['match', 'unsure', 'no_face', 'no_match'];

// The card reports the weakest of the comparisons.
export function overall(results: FaceResult[]): FaceResult {
  return results.reduce<FaceResult>((worst, r) => (SEVERITY.indexOf(r) > SEVERITY.indexOf(worst) ? r : worst), 'match');
}

export type StoredFace = { assessmentId: string; workerName: string; batch: string; embedding: number[] };

// One person tested under several names: earlier faces in the same agency that look like this one.
export function lookalikes(embedding: number[], earlier: StoredFace[], workerName: string) {
  return earlier
    .filter((f) => f.workerName.trim().toLowerCase() !== workerName.trim().toLowerCase())
    .map((f) => ({ assessmentId: f.assessmentId, workerName: f.workerName, batch: f.batch, score: cosine(embedding, f.embedding) }))
    .filter((f) => f.score >= MATCH_AT)
    .sort((a, b) => b.score - a.score);
}
