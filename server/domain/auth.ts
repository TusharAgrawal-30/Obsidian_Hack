import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export function hashPassword(password: string, salt = randomBytes(16)): string {
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, 32).toString('base64url')}`;
}

export function passwordMatches(stored: string, password: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const given = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(expected, given);
}

function mac(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

export function signToken(memberId: string, expiresAt: number, secret: string): string {
  const body = `${memberId}.${expiresAt}`;
  return `${body}.${mac(body, secret)}`;
}

export function readToken(token: string, secret: string, now: number): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [memberId, expiresAt, given] = parts as [string, string, string];
  const expected = Buffer.from(mac(`${memberId}.${expiresAt}`, secret));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return Number(expiresAt) > now ? memberId : null;
}

function decoded(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return decoded(part.slice(eq + 1).trim());
  }
  return null;
}

export const MAX_ATTEMPTS = 10;
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export function recentAttempts(attempts: number[], now: number): number[] {
  return attempts.filter((t) => now - t < ATTEMPT_WINDOW_MS);
}
