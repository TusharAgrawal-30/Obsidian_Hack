import { sign, verify, type KeyObject } from 'node:crypto';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

// Sorted keys, no whitespace: the same card always produces the same bytes to sign.
export function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k]!)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function signPayload(payload: Json, privateKey: KeyObject): string {
  return sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64url');
}

export function signatureValid(payload: Json, signature: string, publicKey: KeyObject): boolean {
  return verify(null, Buffer.from(canonical(payload)), publicKey, Buffer.from(signature, 'base64url'));
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Public pages show "Imran S", never a full name.
export function displayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/u);
  const first = parts[0] ?? '';
  if (parts.length === 1) return first;
  const [initial] = graphemes.segment(parts.at(-1)!);
  return initial ? `${first} ${initial.segment.toUpperCase()}` : first;
}

// A key generated on one computer fails the live site's check, so cards for a shared database need the deployment's key.
export function maySign(sharedDatabase: boolean, keyFromEnv: boolean): boolean {
  return !sharedDatabase || keyFromEnv;
}

export type CardStatus = 'valid' | 'revoked' | 'invalid_signature';

// A changed card is reported as changed even if it was also revoked: that is the stronger warning.
export function cardStatus(signatureOk: boolean, revoked: boolean): CardStatus {
  if (!signatureOk) return 'invalid_signature';
  return revoked ? 'revoked' : 'valid';
}
