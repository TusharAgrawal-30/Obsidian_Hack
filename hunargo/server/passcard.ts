// Reads HunarPass cards and checks their signatures. HunarGo never trusts a badge it has not verified itself.
//
// With HUNARPASS_URL set (e.g. http://localhost:8787), cards and the public key come from that HunarPass
// server: GET /api/keys and GET /api/credentials/:id. Only that one address is ever fetched, whatever link a
// worker pastes. Without it, a local demo issuer stands in, labelled as such on every page.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signatureValid } from './domain/credential.ts';
import { DATA_DIR, store } from './store.ts';

export const HUNARPASS_URL = process.env.HUNARPASS_URL?.replace(/\/+$/, '') || null;
export const ISSUER = HUNARPASS_URL ?? 'demo';
// The address people open in a browser. Differs from HUNARPASS_URL when both apps run behind tunnels.
export const HUNARPASS_PUBLIC_URL = process.env.HUNARPASS_PUBLIC_URL?.replace(/\/+$/, '') || HUNARPASS_URL;

// The fields of a HunarPass card (CredentialPayload v2) that HunarGo reads. The rest is kept as signed.
export type PassCard = {
  v: number;
  id: string;
  worker: string;
  trade: string;
  task: string;
  outcome: 'pass';
  steps: { id: string; label: string; mark: string; at: number | null }[];
  witness: { name: string; role: string };
  rubricId?: string;
  issuedAt: string;
  [field: string]: unknown;
};

type CardAnswer = { status: string; card?: PassCard; signature?: string; revoked?: { at: number; reason: string } | null };

const fingerprintOf = (key: KeyObject) =>
  createHash('sha256')
    .update(key.export({ type: 'spki', format: 'der' }))
    .digest('hex')
    .slice(0, 16)
    .replace(/(.{4})(?!$)/g, '$1 ');

// ----- the demo issuer: a stand-in HunarPass for offline demos -----

const DEMO_KEY_FILE = join(DATA_DIR, 'hunarpass-demo-key.pem');

export function demoIssuerKey(): KeyObject {
  if (!existsSync(DEMO_KEY_FILE)) {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(DEMO_KEY_FILE, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), { mode: 0o600 });
  }
  return createPrivateKey(readFileSync(DEMO_KEY_FILE, 'utf8'));
}

async function demoCard(id: string): Promise<CardAnswer | null> {
  const c = await store.get('passcards', id);
  if (!c) return null;
  return { status: c.revoked ? 'revoked' : 'valid', card: c.payload, signature: c.signature, revoked: c.revoked };
}

// ----- the real HunarPass -----

async function getJson<T>(path: string): Promise<T | null> {
  if (!HUNARPASS_URL) throw new Error('No HUNARPASS_URL');
  const res = await fetch(`${HUNARPASS_URL}${path}`, { signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HunarPass answered ${res.status}`);
  return (await res.json()) as T;
}

const issuerKeyCache = new Map<string, { key: KeyObject; fingerprint: string }>();

// Each linked card remembers its issuer, so seeded demo cards keep working when the real HunarPass is connected.
export async function issuerKey(issuer: string = ISSUER): Promise<{ key: KeyObject; fingerprint: string }> {
  const cached = issuerKeyCache.get(issuer);
  if (cached) return cached;
  let key: KeyObject;
  if (issuer !== 'demo') {
    if (issuer !== HUNARPASS_URL) throw new Error(`Not connected to ${issuer}`);
    const k = await getJson<{ publicKeyPem: string }>('/api/keys');
    if (!k) throw new Error('HunarPass has no /api/keys');
    key = createPublicKey(k.publicKeyPem);
  } else key = createPublicKey(demoIssuerKey());
  const entry = { key, fingerprint: fingerprintOf(key) };
  issuerKeyCache.set(issuer, entry);
  return entry;
}

export type CardCheck =
  | { ok: true; card: PassCard; signature: string; revoked: { at: number; reason: string } | null; fingerprint: string }
  | { ok: false; error: 'card_not_found' | 'card_deleted' | 'card_changed' | 'issuer_unreachable' | 'card_unreadable' };

// Fetches the card and checks the issuer's signature here, not by taking the issuer's word for it.
export async function checkCard(id: string, issuer: string = ISSUER): Promise<CardCheck> {
  let answer: CardAnswer | null;
  let key: { key: KeyObject; fingerprint: string };
  try {
    answer = issuer === 'demo' ? await demoCard(id) : await getJson<CardAnswer>(`/api/credentials/${encodeURIComponent(id)}`);
    key = await issuerKey(issuer);
  } catch {
    return { ok: false, error: 'issuer_unreachable' };
  }
  if (!answer) return { ok: false, error: 'card_not_found' };
  if (answer.status === 'deleted') return { ok: false, error: 'card_deleted' };
  if (!answer.card || !answer.signature || answer.card.outcome !== 'pass') return { ok: false, error: 'card_unreadable' };
  let good = false;
  try {
    good = signatureValid(answer.card as unknown as Parameters<typeof signatureValid>[0], answer.signature, key.key);
  } catch {
    good = false;
  }
  if (!good) return { ok: false, error: 'card_changed' };
  return { ok: true, card: answer.card, signature: answer.signature, revoked: answer.revoked ?? null, fingerprint: key.fingerprint };
}

// Where a person can see the card itself.
export const cardLink = (id: string, issuer: string = ISSUER) =>
  issuer === 'demo' ? null : `${issuer === HUNARPASS_URL ? HUNARPASS_PUBLIC_URL : issuer}/c/${id}`;
