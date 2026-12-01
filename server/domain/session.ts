import { randomInt } from 'node:crypto';

export const CODE_TTL_MS = 10 * 60 * 1000;

export function newCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

export type CodeState = 'open' | 'expired' | 'used';

export function codeState(issuedAt: number, usedAt: number | null, now: number): CodeState {
  if (usedAt !== null) return 'used';
  return now - issuedAt > CODE_TTL_MS ? 'expired' : 'open';
}
