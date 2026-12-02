import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { z } from 'zod';
import { catalog, issues, tradeIds } from './catalog.ts';
import { diagnose, diagnoseConfigured } from './diagnose.ts';
import { authSecret, keyFingerprint, privateKey, publicKey, publicKeyPem } from './keys.ts';
import { store, newId, MEDIA_DIR, type Customer, type Job, type StoredReceipt, type Worker } from './store.ts';
import { displayName, signPayload, signatureValid } from './domain/credential.ts';
import { cookieValue, hashPassword, MAX_ATTEMPTS, passwordMatches, readToken, recentAttempts, signToken } from './domain/auth.ts';
import { coarse, km, validPoint, type Point } from './domain/geo.ts';
import { addRating, shown, validStars } from './domain/rating.ts';
import { payerScore, type PayerScore } from './domain/payer.ts';
import { isPinged, liveWave, step, WAVE_MS, type Candidate } from './domain/dispatch.ts';
import { ACTIVE, amountOk, GUARANTEE_MS, maskPhone, mobileNumber, nextStatus, startCode, upiId, upiLink, type JobEvent } from './domain/job.ts';
import { guaranteeOpen, receiptValid, signReceipt, witness, type ReceiptPayload } from './domain/receipt.ts';
import { monthsBack, PERIODS, REPORT_TTL_MS, summarise, type KamaiPayload } from './domain/kamai.ts';
import { cardIdFrom, pulse, referral, REFERRAL_TTL_MS, sameWorker, xrayMissing, xrayRecord, type FieldProof } from './domain/setu.ts';
import { gateFor, rubricFor, rubrics, setu, type SetuRubric } from './setu.ts';
import { cardLink, checkCard, HUNARPASS_PUBLIC_URL, HUNARPASS_URL, ISSUER } from './passcard.ts';
import { premark } from './xray-ai.ts';
import type { LinkedCard, ReferralPayload } from './store.ts';

const WORKER_COOKIE = 'hg_w';
const CUSTOMER_COOKIE = 'hg_c';
const DEVICE_COOKIE = 'hg_dev';
const WORKER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CUSTOMER_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const NEARBY_KM = 1;
// India Standard Time, for "today" on a worker's screen.
const IST_OFFSET_MS = 330 * 60 * 1000;

class HttpError extends Error {
  status: number;
  body: object;
  constructor(status: number, body: object) {
    super(JSON.stringify(body));
    this.status = status;
    this.body = body;
  }
}

const notFound = () => new HttpError(404, { error: 'not_found' });
const conflict = (error: string) => new HttpError(409, { error });

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json(err.body);
  } else if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'bad_request', issues: err.issues.map((i) => i.path.join('.')) });
  } else if (err instanceof SyntaxError || (err as { type?: string })?.type === 'entity.too.large') {
    res.status(400).json({ error: 'bad_request' });
  } else {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  }
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (h: Handler) => (req: Request, res: Response, next: NextFunction) => {
  h(req, res).catch(next);
};

function istDayStart(now: number): number {
  const day = 24 * 60 * 60 * 1000;
  return Math.floor((now + IST_OFFSET_MS) / day) * day - IST_OFFSET_MS;
}

// ---------- cookies and who is asking ----------

function setCookie(req: Request, res: Response, name: string, value: string, maxAgeMs: number): void {
  const secure = req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`);
}

function clearCookie(res: Response, name: string): void {
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// One random id per browser. A job confirmed from the same browser that opened it is refused.
function deviceOf(req: Request, res: Response): string {
  const known = cookieValue(req.get('cookie'), DEVICE_COOKIE);
  if (known && /^[A-Za-z0-9_-]{16,64}$/.test(known)) return known;
  const fresh = randomBytes(18).toString('base64url');
  setCookie(req, res, DEVICE_COOKIE, fresh, 5 * 365 * 24 * 60 * 60 * 1000);
  return fresh;
}

function tokenId(req: Request, cookie: string, prefix: string): string | null {
  const token = cookieValue(req.get('cookie'), cookie);
  const id = token && readToken(token, authSecret, Date.now());
  return id && id.startsWith(prefix) ? id : null;
}

async function workerOf(req: Request): Promise<Worker | null> {
  const id = tokenId(req, WORKER_COOKIE, 'w_');
  return id ? store.get('workers', id) : null;
}

async function customerOf(req: Request): Promise<Customer | null> {
  const id = tokenId(req, CUSTOMER_COOKIE, 'c_');
  return id ? store.get('customers', id) : null;
}

async function mustWorker(req: Request): Promise<Worker> {
  const w = await workerOf(req);
  if (!w) throw new HttpError(401, { error: 'sign_in' });
  return w;
}

async function mustCustomer(req: Request): Promise<Customer> {
  const c = await customerOf(req);
  if (!c) throw new HttpError(401, { error: 'sign_in' });
  return c;
}

function signInWorker(req: Request, res: Response, w: Worker): void {
  const exp = Date.now() + WORKER_TTL_MS;
  setCookie(req, res, WORKER_COOKIE, signToken(w.id, exp, authSecret), WORKER_TTL_MS);
}

function signInCustomer(req: Request, res: Response, c: Customer): void {
  const exp = Date.now() + CUSTOMER_TTL_MS;
  setCookie(req, res, CUSTOMER_COOKIE, signToken(c.id, exp, authSecret), CUSTOMER_TTL_MS);
}

async function customerByPhone(name: string, phone: string): Promise<Customer> {
  const [existing] = await store.find('customers', 'phone', phone);
  if (existing) return existing;
  const c: Customer = { id: newId('c'), name: name.trim(), phone, createdAt: Date.now() };
  await store.put('customers', c);
  return c;
}

// ---------- views ----------

function workerCard(w: Worker) {
  return {
    id: w.id,
    name: displayName(w.name),
    trades: w.trades,
    verified: w.verified,
    rating: shown(w.rating),
    ratings: w.rating.count,
    since: w.createdAt,
  };
}

async function payerOf(customerId: string | null, now: number): Promise<PayerScore | null> {
  if (!customerId) return null;
  const receipts = await store.find('receipts', 'customerId', customerId);
  return payerScore(
    receipts.map((r) => ({ at: r.createdAt, paid: r.payload.payment, paidAt: r.receivedAt, workerSays: r.workerSays })),
    now,
  );
}

function issueView(issueId: string) {
  const i = issues.get(issueId)!;
  const rubric = rubricFor(issueId);
  return {
    id: i.id,
    trade: i.trade,
    en: i.en,
    hi: i.hi,
    min: i.min,
    max: i.max,
    parts: i.parts,
    partsHi: i.partsHi,
    safety: i.safety,
    safetyHi: i.safetyHi,
    // Setu: the HunarPass rubric this job exercises, and whether only live card holders get it.
    pass: rubric ? { rubricId: rubric.id, task: rubric.task, taskHi: rubric.taskHi, gated: rubric.gated.includes(i.id) } : null,
  };
}

async function completedNear(workerId: string, at: Point | null): Promise<number> {
  if (!at) return 0;
  const jobs = await store.find('jobs', 'workerId', workerId);
  return jobs.filter((j) => j.status === 'completed' && j.at && km(j.at, at) <= NEARBY_KM).length;
}

// ---------- Setu: HunarPass cards kept alive by HunarGo receipts ----------

function proofOf(r: StoredReceipt): FieldProof | null {
  const x = r.payload.xray;
  if (!x) return null;
  return {
    receiptId: r.id,
    issueId: r.payload.issueId,
    at: Date.parse(r.payload.issuedAt),
    guaranteeUntil: r.payload.guaranteeUntil ? Date.parse(r.payload.guaranteeUntil) : null,
    cameBack: r.callbackJobId !== null,
    witness: r.payload.witness,
    marks: x.steps.map((s) => s.mark),
  };
}

// Field proofs per worker, per rubric. Only receipts whose signature still holds count.
function proofsByWorker(receipts: StoredReceipt[]): Map<string, Map<string, FieldProof[]>> {
  const out = new Map<string, Map<string, FieldProof[]>>();
  for (const r of receipts) {
    const p = proofOf(r);
    if (!p || receiptStatus(r) !== 'valid') continue;
    const byRubric = out.get(r.workerId) ?? new Map<string, FieldProof[]>();
    const list = byRubric.get(r.payload.xray!.rubricId) ?? [];
    list.push(p);
    byRubric.set(r.payload.xray!.rubricId, list);
    out.set(r.workerId, byRubric);
  }
  return out;
}

function passView(card: LinkedCard, proofs: FieldProof[], now: number) {
  const rubric = rubrics.get(card.rubricId);
  const p = pulse({ issuedAt: card.issuedAt, revoked: card.revoked !== null }, proofs, now);
  return {
    credentialId: card.credentialId,
    rubricId: card.rubricId,
    trade: card.trade,
    task: card.task,
    taskHi: rubric?.taskHi ?? card.task,
    issuedAt: card.issuedAt,
    issuer: card.issuer,
    link: cardLink(card.credentialId, card.issuer),
    status: p.status,
    usable: p.usable,
    lastProvenAt: p.lastProvenAt,
    fadesAt: p.fadesAt,
    proofs: p.proofs,
    held: p.held,
    cameBack: p.cameBack,
    pending: p.pending,
    stepsDone: p.stepsDone,
    stepsShown: p.stepsShown,
  };
}
type PassView = ReturnType<typeof passView>;

async function passesOf(w: Worker, now: number, receipts?: StoredReceipt[]): Promise<PassView[]> {
  if (!w.cards?.length) return [];
  const mine = proofsByWorker(receipts ?? (await store.find('receipts', 'workerId', w.id))).get(w.id);
  return w.cards.map((c) => passView(c, mine?.get(c.rubricId) ?? [], now));
}

// The X-ray checklist for a job, with whatever has been photographed so far.
function xrayView(job: Job) {
  const rubric = rubricFor(job.issueId);
  if (!rubric) return null;
  return {
    rubricId: rubric.id,
    task: rubric.task,
    taskHi: rubric.taskHi,
    required: job.kind !== 'walk_in',
    steps: rubric.steps.map((s) => {
      const shot = job.xray?.[s.id];
      return {
        id: s.id,
        en: s.en,
        hi: s.hi,
        rubric: s.rubric,
        shot: shot ? { mark: shot.mark, note: shot.note, noteHi: shot.noteHi, by: shot.by, photo: `/api/jobs/${job.id}/xray/${s.id}` } : null,
      };
    }),
  };
}

type Viewer = { worker: Worker | null; customer: Customer | null };

async function jobView(job: Job, who: Viewer, now: number) {
  const isCustomer = !!who.customer && who.customer.id === job.customerId;
  const isWorker = !!who.worker && who.worker.id === job.workerId;
  const pinged = !!who.worker && job.status === 'pinging' && !!job.dispatch && isPinged(job.dispatch, who.worker.id, now);
  const worker = job.workerId ? await store.get('workers', job.workerId) : null;
  const customer = job.customerId ? await store.get('customers', job.customerId) : null;
  const wave = job.dispatch ? liveWave(job.dispatch, now) : null;
  const base = {
    id: job.id,
    kind: job.kind,
    status: job.status,
    issue: issueView(job.issueId),
    note: job.note,
    amount: job.amount,
    diagnosis: job.diagnosis,
    problemPhoto: job.problemPhoto,
    afterPhoto: job.afterPhotoSha256 !== null,
    receiptId: job.receiptId,
    createdAt: job.createdAt,
    worker: worker ? { ...workerCard(worker), upi: worker.upi, passes: await passesOf(worker, now) } : null,
    role: isCustomer ? 'customer' : isWorker ? 'worker' : pinged ? 'pinged' : 'other',
    xray: xrayView(job),
  };
  if (isCustomer) {
    return {
      ...base,
      code: job.status === 'assigned' ? job.code : null,
      address: job.address,
      workerPhone: worker && ACTIVE.includes(job.status) ? worker.phone : null,
      workerNearby: worker ? await completedNear(worker.id, job.at) : 0,
      distanceKm: worker && job.at ? Math.round(km(worker.at, job.at) * 10) / 10 : null,
      search: job.dispatch
        ? { waves: job.dispatch.waves.length, radiusKm: wave?.radiusKm ?? null, pinged: wave?.ids.length ?? 0, endsIn: wave ? Math.max(0, wave.at + WAVE_MS - now) : 0 }
        : null,
      dispute: job.dispute,
      upi: worker?.upi && job.amount ? upiLink(worker.upi, displayName(worker.name), job.amount, `HunarGo ${job.id}`) : null,
    };
  }
  if (isWorker || pinged) {
    const viewer = who.worker!;
    return {
      ...base,
      // The exact address is shared only once this worker has the job.
      address: isWorker ? job.address : null,
      at: isWorker ? job.at : job.at && coarse(job.at),
      distanceKm: job.at ? Math.round(km(viewer.at, job.at) * 10) / 10 : null,
      customer: customer ? { name: displayName(customer.name), phone: isWorker && job.status !== 'completed' ? customer.phone : null } : null,
      payer: await payerOf(job.customerId, now),
      pingEndsIn: pinged && wave ? Math.max(0, wave.at + WAVE_MS - now) : null,
      confirmPath: isWorker && job.status === 'awaiting_confirm' ? `/j/${job.id}` : null,
    };
  }
  // Anyone holding the link: the person about to confirm a job, before they have an account here.
  return { ...base, confirmable: job.status === 'awaiting_confirm' };
}

// ---------- dispatch ----------

async function candidatePool(origin: Point, now: number): Promise<Candidate[]> {
  const [workers, jobs, receipts] = await Promise.all([store.list('workers'), store.list('jobs'), store.list('receipts')]);
  const proofs = proofsByWorker(receipts);
  const busy = new Set(jobs.filter((j) => ACTIVE.includes(j.status) && j.workerId).map((j) => j.workerId));
  const today = istDayStart(now);
  const done = jobs.filter((j) => j.status === 'completed' && j.workerId);
  return workers.map((w) => ({
    id: w.id,
    at: w.at,
    trades: w.trades,
    online: w.online,
    busy: busy.has(w.id),
    verified: w.verified !== null,
    rating: w.rating,
    jobsToday: done.filter((j) => j.workerId === w.id && j.updatedAt >= today).length,
    jobsNearby: done.filter((j) => j.workerId === w.id && j.at && km(j.at, origin) <= NEARBY_KM).length,
    passes: (w.cards ?? []).filter((c) => passView(c, proofs.get(w.id)?.get(c.rubricId) ?? [], now).usable).map((c) => c.rubricId),
  }));
}

// Moves a booking's search forward to now. Safe to call from any poll.
async function advance(job: Job, now: number): Promise<Job> {
  if (job.status !== 'pinging' || !job.dispatch || !job.at) return job;
  const at = job.at;
  const live = liveWave(job.dispatch, now);
  if (live) return job;
  const pool = await candidatePool(at, now);
  const { dispatch, exhausted } = step(job.dispatch, pool, job.trade, at, now, Math.random, gateFor(job.issueId));
  const updated = await store.update('jobs', job.id, (j) => {
    if (j.status !== 'pinging') return j;
    const status = exhausted ? nextStatus(j.status, 'give_up')! : j.status;
    return { ...j, dispatch, status, updatedAt: now };
  });
  return updated ?? job;
}

async function advanceAll(now: number): Promise<void> {
  for (const j of await store.find('jobs', 'status', 'pinging')) await advance(j, now);
}

// ---------- shared helpers ----------

async function getJob(id: string): Promise<Job> {
  const job = await store.get('jobs', id);
  if (!job) throw notFound();
  return job;
}

// Applies one move of the state machine to the latest copy, or explains why not.
async function move(id: string, event: JobEvent, change: (j: Job) => Partial<Job> = () => ({}), guard?: (j: Job) => void): Promise<Job> {
  let refused: string | null = null;
  const updated = await store.update('jobs', id, (j) => {
    const status = nextStatus(j.status, event);
    if (!status) {
      refused = `cannot_${event}`;
      throw new Error(refused);
    }
    guard?.(j);
    return { ...j, ...change(j), status, updatedAt: Date.now() };
  }).catch((err: unknown) => {
    if (err instanceof HttpError) throw err;
    if (refused) throw conflict(refused);
    throw err;
  });
  if (!updated) throw notFound();
  return updated;
}

const photoFile = (jobId: string, which: string) => join(MEDIA_DIR, jobId, `${which}.jpg`);

async function savePhoto(jobId: string, which: string, body: unknown): Promise<string> {
  if (!Buffer.isBuffer(body) || body.length < 100) throw new HttpError(400, { error: 'photo_needed' });
  // JPEG files start with FF D8 FF.
  if (body[0] !== 0xff || body[1] !== 0xd8 || body[2] !== 0xff) throw new HttpError(400, { error: 'jpeg_only' });
  mkdirSync(join(MEDIA_DIR, jobId), { recursive: true });
  await writeFile(photoFile(jobId, which), body);
  return createHash('sha256').update(body).digest('hex');
}

function baseUrl(req: Request): string {
  return process.env.PUBLIC_BASE_URL ?? `${req.protocol}://${req.get('host')}`;
}

const PointBody = z.object({ lat: z.number(), lng: z.number() }).refine(validPoint);
const Pin = z.string().regex(/^\d{4,6}$/);
const Phone = z.string().transform((s, ctx) => mobileNumber(s) ?? (ctx.addIssue({ code: 'custom', message: 'phone' }), z.NEVER));
const Name = z.string().trim().min(2).max(60);

// What a receipt's X-ray shows, with the rubric's own words beside each photo.
function xrayOfReceipt(rec: StoredReceipt) {
  const x = rec.payload.xray;
  if (!x) return null;
  const rubric = rubrics.get(x.rubricId);
  return {
    rubricId: x.rubricId,
    task: rubric?.task ?? x.rubricId,
    taskHi: rubric?.taskHi ?? x.rubricId,
    steps: x.steps.map((s) => {
      const step = rubric?.steps.find((r) => r.id === s.id);
      return { id: s.id, en: step?.en ?? s.id, hi: step?.hi ?? s.id, rubric: step?.rubric ?? '', mark: s.mark, by: s.by, sha256: s.sha256, photo: existsSync(photoFile(rec.jobId, `xray-${s.id}`)) ? `/api/jobs/${rec.jobId}/xray/${s.id}` : '' };
    }),
  };
}

function receiptStatus(r: StoredReceipt): 'valid' | 'invalid_signature' {
  return receiptValid(r.payload, r.signature, publicKey) ? 'valid' : 'invalid_signature';
}

// ---------- routes ----------

export function apiRoutes(): Router {
  const r = Router();
  r.use(express.json({ limit: '6mb' }));
  const jpeg = express.raw({ type: 'image/jpeg', limit: MAX_PHOTO_BYTES });

  r.get('/setup', (_req, res) => {
    res.json({
      catalog,
      diagnosis: diagnoseConfigured(),
      periods: PERIODS,
      setu: { issuer: ISSUER, demoIssuer: !HUNARPASS_URL, rubrics: setu.rubrics, hunarpassUrl: HUNARPASS_PUBLIC_URL },
    });
  });

  r.get('/keys', (_req, res) => {
    res.json({ publicKeyPem, fingerprint: keyFingerprint });
  });

  // The landing dashboard: counts only, no names, phone numbers or ids. Everything is read from the records.
  r.get(
    '/hub',
    wrap(async (_req, res) => {
      const now = Date.now();
      const [workers, receipts] = await Promise.all([store.list('workers'), store.list('receipts')]);
      const proofs = proofsByWorker(receipts);
      const cards: Record<string, number> = {};
      for (const w of workers) {
        for (const c of w.cards ?? []) {
          const s = passView(c, proofs.get(w.id)?.get(c.rubricId) ?? [], now).status;
          cards[s] = (cards[s] ?? 0) + 1;
        }
      }
      const rated = receipts.filter((x) => x.payload.stars !== null);
      res.set('Cache-Control', 'no-store').json({
        workers: workers.length,
        workersOnline: workers.filter((w) => w.online).length,
        workersTested: workers.filter((w) => w.verified !== null).length,
        receipts: receipts.length,
        onSite: receipts.filter((x) => x.payload.witness === 'on_site').length,
        rupees: receipts.reduce((t, x) => t + x.payload.amount, 0),
        rating: rated.length ? rated.reduce((t, x) => t + (x.payload.stars ?? 0), 0) / rated.length : null,
        cards,
        latestReceiptId: receipts.length ? receipts.reduce((a, b) => (b.createdAt > a.createdAt ? b : a)).id : null,
      });
    }),
  );

  r.get(
    '/me',
    wrap(async (req, res) => {
      deviceOf(req, res);
      const [worker, customer] = await Promise.all([workerOf(req), customerOf(req)]);
      res.json({
        worker: worker && { ...workerCard(worker), fullName: worker.name, phone: worker.phone, upi: worker.upi, online: worker.online },
        customer: customer && { id: customer.id, name: customer.name, phone: customer.phone },
      });
    }),
  );

  r.post('/logout', (req, res) => {
    const who = String(req.query.who ?? 'all');
    if (who !== 'customer') clearCookie(res, WORKER_COOKIE);
    if (who !== 'worker') clearCookie(res, CUSTOMER_COOKIE);
    res.json({ ok: true });
  });

  // ----- workers -----

  r.post(
    '/worker/signup',
    wrap(async (req, res) => {
      const body = z
        .object({ name: Name, phone: Phone, pin: Pin, trades: z.array(z.string()).min(1).max(5), upi: z.string().optional(), at: PointBody })
        .parse(req.body);
      if (!body.trades.every((t) => tradeIds.has(t))) throw new HttpError(400, { error: 'unknown_trade' });
      const upi = body.upi?.trim() ? upiId(body.upi) : null;
      if (body.upi?.trim() && !upi) throw new HttpError(400, { error: 'bad_upi' });
      if ((await store.find('workers', 'phone', body.phone)).length) throw conflict('phone_taken');
      const w: Worker = {
        id: newId('w'),
        name: body.name,
        phone: body.phone,
        pinHash: hashPassword(body.pin),
        trades: [...new Set(body.trades)],
        upi,
        at: body.at,
        online: true,
        seenAt: Date.now(),
        verified: null,
        rating: { sum: 0, count: 0 },
        createdAt: Date.now(),
      };
      await store.put('workers', w);
      signInWorker(req, res, w);
      res.status(201).json({ id: w.id });
    }),
  );

  r.post(
    '/worker/login',
    wrap(async (req, res) => {
      const body = z.object({ phone: Phone, pin: z.string().max(10) }).parse(req.body);
      const now = Date.now();
      const [w] = await store.find('workers', 'phone', body.phone);
      if (!w) throw new HttpError(401, { error: 'wrong_login' });
      if (recentAttempts(w.attempts ?? [], now).length >= MAX_ATTEMPTS) throw new HttpError(429, { error: 'too_many_attempts' });
      if (!passwordMatches(w.pinHash, body.pin)) {
        await store.update('workers', w.id, (x) => ({ ...x, attempts: [...recentAttempts(x.attempts ?? [], now), now] }));
        throw new HttpError(401, { error: 'wrong_login' });
      }
      await store.update('workers', w.id, (x) => ({ ...x, attempts: [] }));
      signInWorker(req, res, w);
      res.json({ id: w.id });
    }),
  );

  r.post(
    '/worker/status',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const body = z.object({ online: z.boolean(), at: PointBody.optional() }).parse(req.body);
      await store.update('workers', me.id, (w) => ({ ...w, online: body.online, at: body.at ?? w.at, seenAt: Date.now() }));
      res.json({ ok: true });
    }),
  );

  r.get(
    '/worker/home',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const now = Date.now();
      await store.update('workers', me.id, (w) => ({ ...w, seenAt: now }));
      await advanceAll(now);
      const jobs = await store.list('jobs');
      const who: Viewer = { worker: me, customer: null };
      const pings = jobs.filter((j) => j.status === 'pinging' && j.dispatch && isPinged(j.dispatch, me.id, now));
      const mine = jobs.filter((j) => j.workerId === me.id);
      const active = mine.filter((j) => [...ACTIVE, 'awaiting_confirm'].includes(j.status)).sort((a, b) => b.updatedAt - a.updatedAt);
      const receipts = (await store.find('receipts', 'workerId', me.id)).sort((a, b) => b.createdAt - a.createdAt);
      const today = istDayStart(now);
      const todays = receipts.filter((x) => x.createdAt >= today);
      res.json({
        worker: { ...workerCard(me), fullName: me.name, upi: me.upi, online: me.online, at: me.at, passes: await passesOf(me, now) },
        earnedToday: todays.filter((x) => x.payload.payment === 'now' || x.receivedAt).reduce((s, x) => s + x.payload.amount, 0),
        jobsToday: todays.length,
        totalJobs: receipts.length,
        pings: await Promise.all(pings.map((j) => jobView(j, who, now))),
        active: await Promise.all(active.map((j) => jobView(j, who, now))),
        receipts: receipts.slice(0, 20).map((x) => ({
          id: x.id,
          work: x.payload.work,
          issueId: x.payload.issueId,
          amount: x.payload.amount,
          payment: x.payload.payment,
          receivedAt: x.receivedAt,
          workerSays: x.workerSays,
          witness: x.payload.witness,
          at: x.createdAt,
          customer: x.payload.customer,
        })),
      });
    }),
  );

  // A job the worker found on their own: the naka, a regular customer, a phone call.
  r.post(
    '/worker/walkin',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const body = z.object({ issueId: z.string(), amount: z.number(), note: z.string().max(300).default(''), at: PointBody.optional() }).parse(req.body);
      if (!issues.has(body.issueId)) throw new HttpError(400, { error: 'unknown_issue' });
      if (!amountOk(body.amount)) throw new HttpError(400, { error: 'bad_amount' });
      const now = Date.now();
      const job: Job = {
        id: newId('j'),
        kind: 'walk_in',
        status: 'awaiting_confirm',
        customerId: null,
        workerId: me.id,
        trade: issues.get(body.issueId)!.trade,
        issueId: body.issueId,
        note: body.note.trim(),
        at: body.at ?? null,
        address: '',
        amount: body.amount,
        diagnosis: null,
        dispatch: null,
        code: null,
        codeOk: false,
        workerDevice: deviceOf(req, res),
        workerAt: body.at ?? null,
        problemPhoto: false,
        afterPhotoSha256: null,
        callbackOf: null,
        receiptId: null,
        dispute: null,
        createdAt: now,
        updatedAt: now,
      };
      await store.put('jobs', job);
      res.status(201).json({ id: job.id, confirmPath: `/j/${job.id}` });
    }),
  );

  r.post(
    '/worker/kamai',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const { months } = z.object({ months: z.union([z.literal(3), z.literal(6), z.literal(12)]) }).parse(req.body);
      const now = Date.now();
      const receipts = (await store.find('receipts', 'workerId', me.id)).filter((x) => receiptStatus(x) === 'valid');
      const from = monthsBack(now, months);
      const summary = summarise(receipts.map((x) => ({ payload: x.payload, received: x.receivedAt !== null })), from, now);
      const payload: KamaiPayload = {
        v: 1,
        id: newId('m'),
        worker: { id: me.id, name: me.name },
        from: new Date(from).toISOString(),
        to: new Date(now).toISOString(),
        ...summary,
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + REPORT_TTL_MS).toISOString(),
      };
      const signature = signPayload(payload as unknown as Parameters<typeof signPayload>[0], privateKey);
      await store.put('reports', { id: payload.id, workerId: me.id, payload, signature, createdAt: now });
      res.status(201).json({ id: payload.id, path: `/m/${payload.id}` });
    }),
  );

  // ----- customers -----

  r.post(
    '/customer/session',
    wrap(async (req, res) => {
      const body = z.object({ name: Name, phone: Phone }).parse(req.body);
      const c = await customerByPhone(body.name, body.phone);
      signInCustomer(req, res, c);
      res.json({ id: c.id, name: c.name });
    }),
  );

  r.get(
    '/customer/home',
    wrap(async (req, res) => {
      const me = await mustCustomer(req);
      const now = Date.now();
      const jobs = (await store.find('jobs', 'customerId', me.id)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
      const receipts = (await store.find('receipts', 'customerId', me.id)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
      res.json({
        customer: { id: me.id, name: me.name, phone: me.phone },
        jobs: jobs.map((j) => ({ id: j.id, status: j.status, issue: issueView(j.issueId), createdAt: j.createdAt })),
        receipts: receipts.map((x) => ({ id: x.id, work: x.payload.work, worker: x.payload.worker.name, amount: x.payload.amount, at: x.createdAt, guarantee: guaranteeOpen(x.payload, now) })),
      });
    }),
  );

  // Photo of the problem -> one catalog issue. Advice only: the customer can change it.
  r.post(
    '/diagnose',
    wrap(async (req, res) => {
      const body = z.object({ photo: z.string().max(5_000_000).optional(), note: z.string().max(500).default('') }).parse(req.body);
      const photo = body.photo ? Buffer.from(body.photo, 'base64') : null;
      if (photo && (photo[0] !== 0xff || photo[1] !== 0xd8)) throw new HttpError(400, { error: 'jpeg_only' });
      const d = await diagnose(photo, body.note);
      res.json({ diagnosis: d, issue: d ? issueView(d.issueId) : null });
    }),
  );

  r.post(
    '/bookings',
    wrap(async (req, res) => {
      const me = await mustCustomer(req);
      const body = z
        .object({
          issueId: z.string(),
          note: z.string().max(300).default(''),
          at: PointBody,
          address: z.string().trim().min(3).max(200),
          diagnosis: z
            .object({ source: z.enum(['ai', 'picked']), confidence: z.number().nullable(), note: z.string().max(300), noteHi: z.string().max(300) })
            .nullable()
            .default(null),
        })
        .parse(req.body);
      if (!issues.has(body.issueId)) throw new HttpError(400, { error: 'unknown_issue' });
      const now = Date.now();
      const open = (await store.find('jobs', 'customerId', me.id)).filter((j) => ['pinging', ...ACTIVE].includes(j.status));
      if (open.length >= 3) throw conflict('too_many_open_jobs');
      const job: Job = {
        id: newId('j'),
        kind: 'booked',
        status: 'pinging',
        customerId: me.id,
        workerId: null,
        trade: issues.get(body.issueId)!.trade,
        issueId: body.issueId,
        note: body.note.trim(),
        at: body.at,
        address: body.address,
        amount: null,
        diagnosis: body.diagnosis ? { ...body.diagnosis, issueId: body.issueId } : null,
        dispatch: { waves: [] },
        code: startCode(),
        codeOk: false,
        workerDevice: null,
        workerAt: null,
        problemPhoto: false,
        afterPhotoSha256: null,
        callbackOf: null,
        receiptId: null,
        dispute: null,
        createdAt: now,
        updatedAt: now,
      };
      await store.put('jobs', job);
      await advance(job, now);
      res.status(201).json({ id: job.id });
    }),
  );

  // ----- one job -----

  r.get(
    '/jobs/:id',
    wrap(async (req, res) => {
      deviceOf(req, res);
      const now = Date.now();
      const job = await advance(await getJob(String(req.params.id)), now);
      const [worker, customer] = await Promise.all([workerOf(req), customerOf(req)]);
      res.json(await jobView(job, { worker, customer }, now));
    }),
  );

  r.post(
    '/jobs/:id/photo/:which',
    jpeg,
    wrap(async (req, res) => {
      const which = req.params.which === 'after' ? 'after' : req.params.which === 'problem' ? 'problem' : null;
      if (!which) throw notFound();
      const job = await getJob(String(req.params.id));
      if (which === 'problem') {
        const me = await mustCustomer(req);
        if (job.customerId !== me.id || job.status !== 'pinging') throw new HttpError(403, { error: 'not_yours' });
        await savePhoto(job.id, which, req.body);
        await store.update('jobs', job.id, (j) => ({ ...j, problemPhoto: true }));
      } else {
        const me = await mustWorker(req);
        if (job.workerId !== me.id || !['arrived', 'awaiting_confirm'].includes(job.status)) throw new HttpError(403, { error: 'not_yours' });
        const sha = await savePhoto(job.id, which, req.body);
        await store.update('jobs', job.id, (j) => ({ ...j, afterPhotoSha256: sha }));
      }
      res.json({ ok: true });
    }),
  );

  // The job id is the secret: whoever holds the link (customer, assigned or pinged worker) may see its photos.
  r.get(
    '/jobs/:id/photo/:which',
    wrap(async (req, res) => {
      const which = req.params.which === 'after' ? 'after' : 'problem';
      const job = await getJob(String(req.params.id));
      if (which === 'problem' ? !job.problemPhoto : !job.afterPhotoSha256) throw notFound();
      const bytes = await readFile(photoFile(job.id, which)).catch(() => null);
      if (!bytes) throw notFound();
      res.set('content-type', 'image/jpeg').set('cache-control', 'private, max-age=300').send(bytes);
    }),
  );

  r.post(
    '/jobs/:id/accept',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const now = Date.now();
      const job = await advance(await getJob(String(req.params.id)), now);
      const busy = (await store.find('jobs', 'workerId', me.id)).some((j) => ACTIVE.includes(j.status));
      if (busy) throw conflict('finish_current_job');
      // Atomic: if two workers accept together, the second finds the job already assigned.
      const updated = await move(
        job.id,
        'accept',
        () => ({ workerId: me.id, workerDevice: deviceOf(req, res) }),
        (j) => {
          if (!j.dispatch || !isPinged(j.dispatch, me.id, now)) throw conflict('ping_expired');
        },
      );
      res.json(await jobView(updated, { worker: me, customer: null }, now));
    }),
  );

  r.post(
    '/jobs/:id/arrive',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const body = z.object({ code: z.string().regex(/^\d{4}$/), at: PointBody.optional() }).parse(req.body);
      const job = await move(
        String(req.params.id),
        'arrive',
        () => ({ codeOk: true, workerAt: body.at ?? null }),
        (j) => {
          if (j.workerId !== me.id) throw new HttpError(403, { error: 'not_yours' });
          if (j.code !== body.code) throw new HttpError(400, { error: 'wrong_code' });
        },
      );
      res.json(await jobView(job, { worker: me, customer: null }, Date.now()));
    }),
  );

  r.post(
    '/jobs/:id/finish',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const body = z.object({ amount: z.number(), at: PointBody.optional() }).parse(req.body);
      const job = await move(
        String(req.params.id),
        'finish',
        (j) => ({ amount: body.amount, workerAt: body.at ?? j.workerAt }),
        (j) => {
          if (j.workerId !== me.id) throw new HttpError(403, { error: 'not_yours' });
          const free = j.kind === 'callback' && body.amount === 0;
          if (!free && !amountOk(body.amount)) throw new HttpError(400, { error: 'bad_amount' });
          // Setu: the hidden work is photographed before it is closed up, or the job cannot be finished.
          const rubric = rubricFor(j.issueId);
          const missing = rubric ? xrayMissing(rubric.steps.map((s) => s.id), j.xray) : [];
          if (missing.length) throw new HttpError(400, { error: 'xray_missing', steps: missing });
        },
      );
      res.json(await jobView(job, { worker: me, customer: null }, Date.now()));
    }),
  );

  r.post(
    '/jobs/:id/cancel',
    wrap(async (req, res) => {
      const [worker, customer] = await Promise.all([workerOf(req), customerOf(req)]);
      const job = await move(String(req.params.id), 'cancel', () => ({}), (j) => {
        const owner = (customer && j.customerId === customer.id) || (worker && j.workerId === worker.id && j.kind === 'walk_in');
        if (!owner) throw new HttpError(403, { error: 'not_yours' });
      });
      res.json({ status: job.status });
    }),
  );

  r.post(
    '/jobs/:id/dispute',
    wrap(async (req, res) => {
      const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
      const customer = await customerOf(req);
      const job = await move(String(req.params.id), 'dispute', () => ({ dispute: reason }), (j) => {
        if (j.kind !== 'walk_in' && (!customer || j.customerId !== customer.id)) throw new HttpError(403, { error: 'not_yours' });
      });
      res.json({ status: job.status });
    }),
  );

  // The customer, on their own phone, says the work is done. This is what makes the receipt worth something.
  r.post(
    '/jobs/:id/confirm',
    wrap(async (req, res) => {
      const body = z
        .object({
          name: Name.optional(),
          phone: Phone.optional(),
          paid: z.enum(['now', 'later']),
          method: z.enum(['upi', 'cash']).nullable().default(null),
          stars: z.number().refine(validStars),
          at: PointBody.optional(),
        })
        .parse(req.body);
      const device = deviceOf(req, res);
      const now = Date.now();
      const [signedWorker, signedCustomer] = await Promise.all([workerOf(req), customerOf(req)]);
      const job = await getJob(String(req.params.id));
      if (job.status !== 'awaiting_confirm') throw conflict('not_ready');
      if (!job.workerId) throw conflict('not_ready');
      if (signedWorker?.id === job.workerId || device === job.workerDevice) throw new HttpError(403, { error: 'worker_cannot_confirm' });
      let customer: Customer;
      if (job.customerId) {
        if (signedCustomer?.id !== job.customerId) throw new HttpError(403, { error: 'not_yours' });
        customer = signedCustomer;
      } else {
        if (!body.name || !body.phone) throw new HttpError(400, { error: 'name_and_phone' });
        customer = await customerByPhone(body.name, body.phone);
        const worker = await store.get('workers', job.workerId);
        if (worker?.phone === customer.phone) throw new HttpError(403, { error: 'worker_cannot_confirm' });
        signInCustomer(req, res, customer);
      }
      const worker = (await store.get('workers', job.workerId))!;
      const issue = issues.get(job.issueId)!;
      const distanceM = body.at && job.workerAt ? Math.round(km(body.at, job.workerAt) * 1000) : null;
      const receiptId = newId('r');
      const rubric = rubricFor(job.issueId);
      const stepIds = rubric?.steps.map((s) => s.id) ?? [];
      const xray = rubric && job.xray && xrayMissing(stepIds, job.xray).length === 0 ? xrayRecord(rubric.id, stepIds, job.xray) : null;
      const payload: ReceiptPayload = {
        v: 1,
        id: receiptId,
        jobId: job.id,
        kind: job.kind,
        worker: { id: worker.id, name: displayName(worker.name) },
        customer: `${displayName(customer.name)} · ${maskPhone(customer.phone)}`,
        trade: job.trade,
        issueId: job.issueId,
        work: issue.en,
        amount: job.amount ?? 0,
        currency: 'INR',
        payment: body.paid,
        method: body.paid === 'now' ? body.method ?? 'cash' : null,
        area: job.at ? coarse(job.at) : body.at ? coarse(body.at) : null,
        witness: witness(distanceM, job.codeOk),
        distanceM,
        stars: body.stars,
        afterPhotoSha256: job.afterPhotoSha256,
        guaranteeUntil: job.kind === 'walk_in' ? null : new Date(now + GUARANTEE_MS).toISOString(),
        issuedAt: new Date(now).toISOString(),
        ...(xray && { xray }),
      };
      // Claim the job first, so two confirmations cannot make two receipts.
      await move(job.id, 'confirm', (j) => ({ customerId: customer.id, receiptId, at: j.at ?? body.at ?? null }));
      await store.put('receipts', {
        id: receiptId,
        workerId: worker.id,
        customerId: customer.id,
        jobId: job.id,
        payload,
        signature: signReceipt(payload, privateKey),
        receivedAt: null,
        workerSays: null,
        callbackJobId: null,
        createdAt: now,
      });
      await store.update('workers', worker.id, (w) => ({ ...w, rating: addRating(w.rating, body.stars) }));
      res.status(201).json({ receiptId, path: `/r/${receiptId}` });
    }),
  );

  // ----- receipts -----

  r.get(
    '/receipts/:id',
    wrap(async (req, res) => {
      const rec = await store.get('receipts', String(req.params.id));
      if (!rec) throw notFound();
      const [worker, customer] = await Promise.all([workerOf(req), customerOf(req)]);
      const now = Date.now();
      res.json({
        payload: rec.payload,
        // Public by design: anyone can check the signature against /api/keys.
        signature: rec.signature,
        status: receiptStatus(rec),
        receivedAt: rec.receivedAt,
        workerSays: rec.workerSays,
        guaranteeOpen: guaranteeOpen(rec.payload, now) && !rec.callbackJobId,
        callbackJobId: rec.callbackJobId,
        afterPhoto: rec.payload.afterPhotoSha256 ? `/api/jobs/${rec.jobId}/photo/after` : null,
        viewer: worker?.id === rec.workerId ? 'worker' : customer?.id === rec.customerId ? 'customer' : 'other',
        keyFingerprint,
        xray: xrayOfReceipt(rec),
      });
    }),
  );

  r.post(
    '/receipts/:id/received',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const rec = await store.update('receipts', String(req.params.id), (x) => {
        if (x.workerId !== me.id) throw new HttpError(403, { error: 'not_yours' });
        return x.receivedAt ? x : { ...x, receivedAt: Date.now() };
      });
      if (!rec) throw notFound();
      res.json({ receivedAt: rec.receivedAt });
    }),
  );

  // The worker's word on the customer. Once per job, so one bad day cannot be counted twice.
  r.post(
    '/receipts/:id/worker-says',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const { says } = z.object({ says: z.enum(['good', 'poor']) }).parse(req.body);
      const rec = await store.update('receipts', String(req.params.id), (x) => {
        if (x.workerId !== me.id) throw new HttpError(403, { error: 'not_yours' });
        if (x.workerSays) throw conflict('already_rated');
        return { ...x, workerSays: says };
      });
      if (!rec) throw notFound();
      res.json({ workerSays: rec.workerSays });
    }),
  );

  // "The problem came back": a free visit, offered first to the same worker.
  r.post(
    '/receipts/:id/callback',
    wrap(async (req, res) => {
      const me = await mustCustomer(req);
      const rec = await store.get('receipts', String(req.params.id));
      if (!rec) throw notFound();
      if (rec.customerId !== me.id) throw new HttpError(403, { error: 'not_yours' });
      if (!guaranteeOpen(rec.payload, Date.now())) throw conflict('guarantee_over');
      const original = await getJob(rec.jobId);
      if (!original.at) throw conflict('no_location');
      const now = Date.now();
      const id = newId('j');
      let claimed = false;
      await store.update('receipts', rec.id, (x) => {
        if (x.callbackJobId) return x;
        claimed = true;
        return { ...x, callbackJobId: id };
      });
      if (!claimed) throw conflict('callback_exists');
      const job: Job = {
        ...original,
        id,
        kind: 'callback',
        status: 'pinging',
        workerId: null,
        note: `Came back after ${rec.payload.work}`,
        amount: 0,
        dispatch: { waves: [], preferredId: rec.workerId },
        code: startCode(),
        codeOk: false,
        workerDevice: null,
        workerAt: null,
        problemPhoto: false,
        afterPhotoSha256: null,
        callbackOf: rec.id,
        receiptId: null,
        dispute: null,
        createdAt: now,
        updatedAt: now,
      };
      await store.put('jobs', job);
      await advance(job, now);
      res.status(201).json({ id });
    }),
  );

  // ----- public records -----

  r.get(
    '/khata/:id',
    wrap(async (req, res) => {
      const w = await store.get('workers', String(req.params.id));
      if (!w) throw notFound();
      const receipts = (await store.find('receipts', 'workerId', w.id)).filter((x) => receiptStatus(x) === 'valid').sort((a, b) => b.createdAt - a.createdAt);
      const byIssue: Record<string, number> = {};
      for (const x of receipts) byIssue[x.payload.issueId] = (byIssue[x.payload.issueId] ?? 0) + 1;
      const areas = new Set(receipts.filter((x) => x.payload.area).map((x) => `${x.payload.area!.lat},${x.payload.area!.lng}`));
      const near = PointBody.safeParse({ lat: Number(req.query.lat), lng: Number(req.query.lng) });
      res.json({
        worker: { ...workerCard(w), passes: await passesOf(w, Date.now()) },
        jobs: receipts.length,
        onSite: receipts.filter((x) => x.payload.witness === 'on_site').length,
        areas: areas.size,
        nearby: near.success ? await completedNear(w.id, near.data) : null,
        byIssue: Object.entries(byIssue)
          .sort(([, a], [, b]) => b - a)
          .map(([id, n]) => ({ issue: issueView(id), jobs: n })),
        // Amounts and customers stay private; the record shows the work and how it was witnessed.
        recent: receipts.slice(0, 12).map((x) => ({ id: x.id, work: x.payload.work, issueId: x.payload.issueId, witness: x.payload.witness, stars: x.payload.stars, at: x.payload.issuedAt })),
      });
    }),
  );

  r.get(
    '/kamai/:id',
    wrap(async (req, res) => {
      const rep = await store.get('reports', String(req.params.id));
      if (!rep) throw notFound();
      const expired = Date.parse(rep.payload.expiresAt) < Date.now();
      if (expired) return res.status(410).json({ error: 'expired' });
      const ok = signatureValid(rep.payload as unknown as Parameters<typeof signatureValid>[0], rep.signature, publicKey);
      res.json({ payload: rep.payload, status: ok ? 'valid' : 'invalid_signature', keyFingerprint });
    }),
  );

  r.get(
    '/qr.svg',
    wrap(async (req, res) => {
      const path = String(req.query.path ?? '');
      // Only links into this site, so the endpoint cannot be used to make QR codes for anything else.
      if (!/^\/[a-z]\/[A-Za-z0-9_-]{4,40}$/.test(path)) throw new HttpError(400, { error: 'bad_path' });
      const svg = await QRCode.toString(`${baseUrl(req)}${path}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      res.set('content-type', 'image/svg+xml').set('cache-control', 'private, max-age=3600').send(svg);
    }),
  );

  // For the demo's live map: rough positions only.
  r.get(
    '/ops',
    wrap(async (_req, res) => {
      const now = Date.now();
      await advanceAll(now);
      const [workers, jobs] = await Promise.all([store.list('workers'), store.list('jobs')]);
      const busy = new Set(jobs.filter((j) => ACTIVE.includes(j.status)).map((j) => j.workerId));
      const live = jobs.filter((j) => ['pinging', ...ACTIVE, 'awaiting_confirm'].includes(j.status) && j.at);
      res.json({
        workers: workers.map((w) => ({ id: w.id, name: displayName(w.name), trades: w.trades, at: w.at, online: w.online, busy: busy.has(w.id), verified: !!w.verified })),
        jobs: live.map((j) => ({
          id: j.id,
          status: j.status,
          trade: j.trade,
          at: j.at,
          workerId: j.workerId,
          pinged: j.dispatch ? liveWave(j.dispatch, now)?.ids ?? [] : [],
          radiusKm: j.dispatch ? liveWave(j.dispatch, now)?.radiusKm ?? null : null,
        })),
        receiptsToday: (await store.list('receipts')).filter((x) => x.createdAt >= istDayStart(now)).length,
      });
    }),
  );

  // ----- Setu: the bridge to HunarPass -----

  // A photo of one HunarPass rubric step on a real job, pre-marked by the AI co-assessor.
  r.post(
    '/jobs/:id/xray/:step',
    jpeg,
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const job = await getJob(String(req.params.id));
      if (job.workerId !== me.id) throw new HttpError(403, { error: 'not_yours' });
      const open = job.status === 'arrived' || (job.kind === 'walk_in' && job.status === 'awaiting_confirm');
      if (!open) throw conflict('not_ready');
      const rubric = rubricFor(job.issueId);
      const step = rubric?.steps.find((s) => s.id === req.params.step);
      if (!rubric || !step) throw notFound();
      // One photo can't prove two steps.
      const sha256 = Buffer.isBuffer(req.body) ? createHash('sha256').update(req.body).digest('hex') : '';
      if (Object.entries(job.xray ?? {}).some(([id, s]) => id !== step.id && s.sha256 === sha256)) throw conflict('xray_same_photo');
      await savePhoto(job.id, `xray-${step.id}`, req.body);
      const ai = await premark(req.body as Buffer, rubric, step);
      const shot = {
        sha256,
        mark: ai?.mark ?? ('cant_tell' as const),
        note: ai?.note ?? '',
        noteHi: ai?.noteHi ?? '',
        by: ai ? ('ai' as const) : ('none' as const),
        at: Date.now(),
      };
      await store.update('jobs', job.id, (j) => ({ ...j, xray: { ...j.xray, [step.id]: shot } }));
      res.json(shot);
    }),
  );

  // Like the other job photos, the job id is the secret. Receipts link here so the customer can see inside.
  r.get(
    '/jobs/:id/xray/:step',
    wrap(async (req, res) => {
      const job = await getJob(String(req.params.id));
      const step = String(req.params.step);
      if (!/^[a-z_-]{2,30}$/.test(step) || !job.xray?.[step]) throw notFound();
      const bytes = await readFile(photoFile(job.id, `xray-${step}`)).catch(() => null);
      if (!bytes) throw notFound();
      res.set('content-type', 'image/jpeg').set('cache-control', 'private, max-age=300').send(bytes);
    }),
  );

  // A worker links their HunarPass card. HunarGo checks the issuer's signature itself.
  r.post(
    '/worker/cards',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const { link } = z.object({ link: z.string().max(300) }).parse(req.body);
      const id = cardIdFrom(link);
      if (!id) throw new HttpError(400, { error: 'bad_card_link' });
      const check = await checkCard(id);
      if (!check.ok) {
        const status = check.error === 'issuer_unreachable' ? 502 : check.error === 'card_not_found' ? 404 : 400;
        throw new HttpError(status, { error: check.error });
      }
      if (check.revoked) throw conflict('card_revoked');
      const card = check.card;
      const rubric = (card.rubricId && rubrics.get(card.rubricId)) || setu.rubrics.find((x) => x.task === card.task);
      if (!rubric) throw new HttpError(400, { error: 'rubric_not_on_hunargo' });
      if (!sameWorker(card.worker, me.name)) throw new HttpError(403, { error: 'name_mismatch' });
      const others = (await store.list('workers')).filter((w) => w.id !== me.id && w.cards?.some((c) => c.credentialId === card.id));
      if (others.length) throw conflict('card_linked_elsewhere');
      const now = Date.now();
      const linked: LinkedCard = {
        credentialId: card.id,
        rubricId: rubric.id,
        trade: rubric.trade,
        task: card.task,
        cardName: card.worker,
        issuedAt: Date.parse(card.issuedAt),
        issuer: ISSUER,
        keyFingerprint: check.fingerprint,
        linkedAt: now,
        checkedAt: now,
        revoked: null,
      };
      const updated = await store.update('workers', me.id, (w) => ({
        ...w,
        trades: w.trades.includes(rubric.trade) ? w.trades : [...w.trades, rubric.trade],
        cards: [...(w.cards ?? []).filter((c) => c.credentialId !== card.id), linked],
        verified: w.verified ?? { by: 'HunarPass', trade: rubric.trade, cardUrl: cardLink(card.id) ?? `/p/${card.id}` },
      }));
      res.status(201).json((await passesOf(updated!, now)).find((x) => x.credentialId === card.id));
    }),
  );

  async function demandNear(rubric: SetuRubric, at: Point, now: number) {
    const RADIUS = 3;
    const [jobs, workers, receipts] = await Promise.all([store.list('jobs'), store.list('workers'), store.list('receipts')]);
    const proofs = proofsByWorker(receipts);
    return {
      radiusKm: RADIUS,
      jobs30d: jobs.filter((j) => rubric.covers.includes(j.issueId) && j.at && km(j.at, at) <= RADIUS && now - j.createdAt <= 30 * 24 * 60 * 60 * 1000).length,
      liveCardsNearby: workers.filter(
        (w) =>
          km(w.at, at) <= RADIUS &&
          (w.cards ?? []).some((c) => c.rubricId === rubric.id && passView(c, proofs.get(w.id)?.get(c.rubricId) ?? [], now).usable),
      ).length,
    };
  }

  // The worker's side of the bridge: each rubric for their trades, the card (if any) and its pulse,
  // or the field proofs that count towards a referral to the test.
  r.get(
    '/worker/setu',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const now = Date.now();
      const receipts = await store.find('receipts', 'workerId', me.id);
      const mine = proofsByWorker(receipts).get(me.id);
      const passes = await passesOf(me, now, receipts);
      const tickets = await store.find('referrals', 'workerId', me.id);
      const relevant = setu.rubrics.filter((x) => me.trades.includes(x.trade) || passes.some((p) => p.rubricId === x.id));
      res.json({
        issuer: ISSUER,
        demoIssuer: !HUNARPASS_URL,
        rubrics: await Promise.all(
          relevant.map(async (x) => {
            const pass = passes.find((p) => p.rubricId === x.id) ?? null;
            const proofs = mine?.get(x.id) ?? [];
            const ticket = tickets
              .filter((t) => t.payload.rubricId === x.id && Date.parse(t.payload.expiresAt) > now)
              .sort((a, b) => b.createdAt - a.createdAt)[0];
            return {
              rubric: { id: x.id, task: x.task, taskHi: x.taskHi, trade: x.trade, gated: x.gated, covers: x.covers },
              pass,
              referral: pass?.usable ? null : referral(proofs),
              ticket: ticket ? { id: ticket.id, path: `/f/${ticket.id}` } : null,
              demand: await demandNear(x, me.at, now),
            };
          }),
        ),
      });
    }),
  );

  // From HunarGo to HunarPass: a signed note that this worker's field work has earned a place at the test.
  r.post(
    '/worker/referral',
    wrap(async (req, res) => {
      const me = await mustWorker(req);
      const { rubricId } = z.object({ rubricId: z.string().max(60) }).parse(req.body);
      const rubric = rubrics.get(rubricId);
      if (!rubric) throw notFound();
      const now = Date.now();
      const receipts = await store.find('receipts', 'workerId', me.id);
      if ((await passesOf(me, now, receipts)).some((p) => p.rubricId === rubricId && p.usable)) throw conflict('already_certified');
      const proofs = proofsByWorker(receipts).get(me.id)?.get(rubricId) ?? [];
      const ready = referral(proofs);
      if (!ready.ready) throw conflict('not_enough_proofs');
      const byId = new Map(receipts.map((x) => [x.id, x]));
      const payload: ReferralPayload = {
        v: 1,
        id: newId('f'),
        kind: 'hunarpass_referral',
        worker: { id: me.id, name: displayName(me.name) },
        rubricId,
        task: rubric.task,
        proofs: ready.receiptIds.map((id) => {
          const x = byId.get(id)!.payload;
          return { receiptId: id, issueId: x.issueId, issuedAt: x.issuedAt, witness: x.witness, marks: x.xray!.steps.map((s) => s.mark) };
        }),
        demand: await demandNear(rubric, me.at, now),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + REFERRAL_TTL_MS).toISOString(),
      };
      const signature = signPayload(payload as unknown as Parameters<typeof signPayload>[0], privateKey);
      await store.put('referrals', { id: payload.id, workerId: me.id, payload, signature, createdAt: now });
      res.status(201).json({ id: payload.id, path: `/f/${payload.id}` });
    }),
  );

  r.get(
    '/referrals/:id',
    wrap(async (req, res) => {
      const f = await store.get('referrals', String(req.params.id));
      if (!f) throw notFound();
      const ok = signatureValid(f.payload as unknown as Parameters<typeof signatureValid>[0], f.signature, publicKey);
      res.json({ payload: f.payload, signature: f.signature, status: ok ? 'valid' : 'invalid_signature', expired: Date.parse(f.payload.expiresAt) < Date.now(), keyFingerprint });
    }),
  );

  // Public: one HunarPass card, two kinds of proof. The test day from HunarPass, the field life from HunarGo,
  // and the field life written as HunarPass job reports so the issuer can read it in its own format.
  r.get(
    '/pulse/:credentialId',
    wrap(async (req, res) => {
      const id = String(req.params.credentialId);
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw notFound();
      const owner = (await store.list('workers')).find((w) => w.cards?.some((c) => c.credentialId === id));
      const issuer = owner?.cards?.find((c) => c.credentialId === id)?.issuer ?? ISSUER;
      const check = await checkCard(id, issuer);
      if (!check.ok && !owner) throw new HttpError(check.error === 'card_not_found' ? 404 : 502, { error: check.error });
      const now = Date.now();
      // The issuer may have withdrawn the card since it was linked.
      if (owner && check.ok) {
        await store.update('workers', owner.id, (w) => ({
          ...w,
          cards: (w.cards ?? []).map((c) => (c.credentialId === id ? { ...c, checkedAt: now, revoked: check.revoked } : c)),
        }));
      }
      const fresh = owner ? await store.get('workers', owner.id) : null;
      const linked = fresh?.cards?.find((c) => c.credentialId === id) ?? null;
      const receipts = fresh ? await store.find('receipts', 'workerId', fresh.id) : [];
      const proofs = fresh && linked ? (proofsByWorker(receipts).get(fresh.id)?.get(linked.rubricId) ?? []) : [];
      const p = linked ? pulse({ issuedAt: linked.issuedAt, revoked: linked.revoked !== null }, proofs, now) : null;
      // The same field life, signed by HunarGo, so HunarPass can show it on its own card page and check it there.
      // A JSON round trip first: the bytes signed must be exactly the bytes HunarPass receives.
      const fieldPayload =
        linked && p
          ? JSON.parse(
              JSON.stringify({
                v: 1,
                kind: 'hunargo_field',
                credentialId: id,
                status: p.status,
                proofs: p.proofs,
                held: p.held,
                cameBack: p.cameBack,
                pending: p.pending,
                stepsDone: p.stepsDone,
                stepsShown: p.stepsShown,
                poorStreak: p.poorStreak,
                lastProvenAt: new Date(p.lastProvenAt).toISOString(),
                reports: p.reports,
                checkedAt: new Date(now).toISOString(),
              }),
            )
          : null;
      res.json({
        field: fieldPayload && { payload: fieldPayload, signature: signPayload(fieldPayload, privateKey), keyFingerprint },
        card: check.ok ? check.card : null,
        cardStatus: check.ok ? (check.revoked ? 'revoked' : 'valid') : check.error,
        issuer,
        demoIssuer: issuer === 'demo',
        issuerKeyFingerprint: check.ok ? check.fingerprint : null,
        link: cardLink(id, issuer),
        worker: fresh ? workerCard(fresh) : null,
        pass: linked ? passView(linked, proofs, now) : null,
        poorStreak: p?.poorStreak ?? 0,
        // HunarPass JobReport shape: { job, rating, reason, at, by }.
        reports: p?.reports ?? [],
        proofs: [...proofs]
          .sort((a, b) => b.at - a.at)
          .slice(0, 20)
          .map((x) => ({
            receiptId: x.receiptId,
            issue: issueView(x.issueId),
            at: x.at,
            cameBack: x.cameBack,
            witness: x.witness,
            marks: x.marks,
            guaranteeUntil: x.guaranteeUntil,
          })),
      });
    }),
  );

  r.use((_req, _res, next) => next(notFound()));
  return r;
}
