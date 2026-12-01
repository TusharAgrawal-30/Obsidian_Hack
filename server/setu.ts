// The HunarPass end of Setu, the bridge to HunarGo (the repair app in ./hunargo).
//
// With HUNARGO_URL set (e.g. http://localhost:8790), HunarPass reads two things from HunarGo and checks
// each one against HunarGo's published key (GET /api/keys) before showing it:
//   GET /api/setu/field/:id     the jobs a card holder has done since the test, for the card page
//   GET /api/setu/referral/:id  a worker whose field work earned a place at the test, for an assessor
// Only HUNARGO_URL is ever fetched, with redirects refused, and only for ids this server already knows
// or that match HunarGo's id format. HUNARGO_PUBLIC_URL is the address shown in links, when it differs.
import { Router, type Request, type Response as Reply } from 'express';
import { createHash, createPublicKey, type KeyObject } from 'node:crypto';
import { signatureValid } from './domain/credential.ts';
import { checkField, checkReferral } from './domain/setu.ts';
import { store } from './backend.ts';
import { rubrics } from './rubrics.ts';

const clean = (v: string | undefined) => v?.trim().replace(/\/+$/, '') || null;
export const HUNARGO_URL = clean(process.env.HUNARGO_URL);
export const HUNARGO_PUBLIC_URL = clean(process.env.HUNARGO_PUBLIC_URL) ?? HUNARGO_URL;

type Json = Parameters<typeof signatureValid>[0];
const ID = /^[A-Za-z0-9_-]{4,64}$/;

class Unreachable extends Error {}

async function fromHunarGo<T>(path: string): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${HUNARGO_URL}/api${path}`, { signal: AbortSignal.timeout(8000), redirect: 'error' });
  } catch {
    throw new Unreachable();
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Unreachable();
  return (await res.json()) as T;
}

const fingerprintOf = (key: KeyObject) =>
  createHash('sha256')
    .update(key.export({ type: 'spki', format: 'der' }))
    .digest('hex')
    .slice(0, 16)
    .replace(/(.{4})(?!$)/g, '$1 ');

let hunargoKey: { key: KeyObject; fingerprint: string } | null = null;

async function keyOfHunarGo() {
  if (hunargoKey) return hunargoKey;
  const k = await fromHunarGo<{ publicKeyPem: string }>('/keys');
  if (!k?.publicKeyPem) throw new Unreachable();
  const key = createPublicKey(k.publicKeyPem);
  hunargoKey = { key, fingerprint: fingerprintOf(key) };
  return hunargoKey;
}

function signedBy(key: KeyObject, payload: unknown, signature: unknown): boolean {
  if (typeof signature !== 'string' || payload === null || typeof payload !== 'object') return false;
  try {
    return signatureValid(payload as Json, signature, key);
  } catch {
    return false;
  }
}

type Handler = (req: Request<{ id: string }>, res: Reply) => Promise<void>;
const safe =
  (fn: Handler): Handler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof Unreachable) {
        res.status(502).json({ error: 'hunargo_unreachable' });
        return;
      }
      console.error('Setu:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'server_error' });
    }
  };

export function setuRoutes(): Router {
  const r = Router();
  r.use((_req, res, next) => {
    res.set('cache-control', 'no-store');
    next();
  });

  r.get('/', (_req, res) => {
    res.json({ connected: Boolean(HUNARGO_URL), hunargoUrl: HUNARGO_PUBLIC_URL });
  });

  // The card's life after the test, as HunarGo signed it.
  r.get(
    '/field/:id',
    safe(async (req, res) => {
      const id = req.params.id;
      if (!ID.test(id) || !(await store.get('credentials', id))) {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      if (!HUNARGO_URL) {
        res.json({ connected: false });
        return;
      }
      const pulse = await fromHunarGo<{ field: { payload: unknown; signature: unknown } | null }>(`/pulse/${id}`);
      const pulseUrl = `${HUNARGO_PUBLIC_URL}/p/${id}`;
      if (!pulse?.field) {
        res.json({ connected: true, linked: false, linkUrl: `${HUNARGO_PUBLIC_URL}/w?card=${id}` });
        return;
      }
      const { key, fingerprint } = await keyOfHunarGo();
      const check = checkField(pulse.field.payload, signedBy(key, pulse.field.payload, pulse.field.signature), id);
      if (!check.ok) {
        res.json({ connected: true, linked: true, status: check.error, keyFingerprint: fingerprint, pulseUrl });
        return;
      }
      res.json({
        connected: true,
        linked: true,
        status: 'valid',
        field: check.field,
        poorRun: check.poorRun,
        needsReview: check.needsReview,
        keyFingerprint: fingerprint,
        pulseUrl,
      });
    }),
  );

  // A referral from HunarGo, checked here before an assessor opens a test from it.
  r.get(
    '/referral/:id',
    safe(async (req, res) => {
      const id = req.params.id;
      if (!/^f_[A-Za-z0-9_-]{4,62}$/.test(id) || !HUNARGO_URL) {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      const answer = await fromHunarGo<{ payload: unknown; signature: unknown }>(`/referrals/${id}`);
      if (!answer) {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      const { key, fingerprint } = await keyOfHunarGo();
      const ok = signedBy(key, answer.payload, answer.signature);
      const check = checkReferral(answer.payload, ok, id, Object.keys(rubrics), Date.now());
      res.json({
        status: check.ok ? 'valid' : check.error,
        referral: check.ok ? check.referral : null,
        cleanJobs: check.ok ? check.cleanJobs : 0,
        keyFingerprint: fingerprint,
        referralUrl: `${HUNARGO_PUBLIC_URL}/f/${id}`,
      });
    }),
  );

  return r;
}
