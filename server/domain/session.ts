import { randomInt } from 'node:crypto';
import { MAX_RECORDING_S } from './live.ts';

export const CODE_TTL_MS = 10 * 60 * 1000;
// Once a take starts, the code's own expiry must not cut it off; this bounds finishing and retries instead.
export const FINISH_WINDOW_MS = 20 * 60 * 1000;
// Slow connections are still sending pieces after the recording stops.
export const PIECE_GRACE_S = 120;
// A claim older than the longest a function may run belongs to a request that died.
export const PROCESSING_TTL_MS = 5 * 60 * 1000;
// Photos and pieces from sessions that never finished are removed after this.
export const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

export function newCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

export type SessionState = 'open' | 'started' | 'expired' | 'used';
export type SessionTimes = { issuedAt: number; startedAt: number | null; usedAt: number | null };

export function sessionState({ issuedAt, startedAt, usedAt }: SessionTimes, now: number): SessionState {
  if (usedAt !== null) return 'used';
  if (startedAt !== null) return now - startedAt > FINISH_WINDOW_MS ? 'expired' : 'started';
  return now - issuedAt > CODE_TTL_MS ? 'expired' : 'open';
}

export function pieceTooLate(recordingStartedAt: number, now: number): boolean {
  return now - recordingStartedAt > (MAX_RECORDING_S + PIECE_GRACE_S) * 1000;
}

export function processingElsewhere(processingAt: number | null, now: number): boolean {
  return processingAt !== null && now - processingAt < PROCESSING_TTL_MS;
}

export const photoPath = (sessionId: string) => `sessions/${sessionId}/photo.jpg`;
export const filePath = (sessionId: string) => `incoming/${sessionId}/file`;
export const piecePath = (sessionId: string, index: number) => `incoming/${sessionId}/chunks/${String(index).padStart(4, '0')}`;

export type Leftovers = { id: string; issuedAt: number; usedAt: number | null; hasPhoto: boolean; uploadExt: string | null; pieces: number };

// Stored files an unfinished session still holds once it is old enough to count as abandoned.
export function abandonedFiles(s: Leftovers, now: number): string[] {
  if (s.usedAt !== null || now - s.issuedAt < ABANDONED_AFTER_MS) return [];
  return [
    ...(s.hasPhoto ? [photoPath(s.id)] : []),
    ...(s.uploadExt ? [filePath(s.id)] : []),
    ...Array.from({ length: s.pieces }, (_, i) => piecePath(s.id, i)),
  ];
}
