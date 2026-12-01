import express, { Router, type Request, type Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { z } from 'zod';
import { rubricSchema, type Rubric } from './domain/rubric.ts';
import { codeState, CODE_TTL_MS, newCode } from './domain/session.ts';
import { codeSpoken, CODE_WINDOW_S } from './domain/spoken-code.ts';
import { issueBlockers, missingSteps, outcome, testsWithoutTime, type CodeCheck } from './domain/score.ts';
import { displayName, signatureValid, signPayload } from './domain/credential.ts';
import { DATA_DIR, load, newId, save, type Assessment, type CredentialPayload } from './store.ts';
import { decodeHashes, findReuse } from './reuse.ts';
import { extractAudio, frameHashes, writeThumbnails } from './media.ts';
import { scribeConfigured, transcribe } from './scribe.ts';
import { keyFingerprint, privateKey, publicKey } from './keys.ts';

const ROOT = join(import.meta.dirname, '..');
const MEDIA_DIR = join(DATA_DIR, 'media');

const rubrics: Record<string, Rubric> = {
  'wire-joint': rubricSchema.parse(JSON.parse(readFileSync(join(ROOT, 'rubrics', 'wire-joint.json'), 'utf8'))),
};

const witnessSchema = z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), pin: z.string() }));
const witnesses = witnessSchema.parse(JSON.parse(readFileSync(join(ROOT, 'config', 'witnesses.json'), 'utf8')));

const VIDEO_TYPES: Record<string, string> = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };

class HttpError extends Error {
  status: number;
  body: object;
  constructor(status: number, body: object) {
    super(JSON.stringify(body));
    this.status = status;
    this.body = body;
  }
}

function pinMatches(expected: string, given: string): boolean {
  const a = createHash('sha256').update(expected).digest();
  const b = createHash('sha256').update(given).digest();
  return timingSafeEqual(a, b);
}

function rubricOf(id: string): Rubric {
  const r = rubrics[id];
  if (!r) throw new HttpError(404, { error: 'unknown_rubric' });
  return r;
}

async function checkCode(video: string, dir: string, code: string): Promise<{ codeCheck: CodeCheck; heard: string | null }> {
  if (!scribeConfigured()) return { codeCheck: 'not_checked', heard: null };
  const audio = join(dir, 'audio.mp3');
  if (!(await extractAudio(video, audio))) return { codeCheck: 'not_checked', heard: null };
  try {
    const words = await transcribe(audio);
    const heard = words.filter((w) => w.start <= CODE_WINDOW_S).map((w) => w.text).join(' ').trim();
    return { codeCheck: codeSpoken(words, code) ? 'heard' : 'not_heard', heard: heard || null };
  } catch (err) {
    console.error('Speech check failed:', err instanceof Error ? err.message : err);
    return { codeCheck: 'not_checked', heard: null };
  }
}

function mediaVisible(a: Assessment): boolean {
  return a.consent || a.credentialId === null;
}

function frameUrls(a: Assessment): string[] {
  return Array.from({ length: a.frameCount }, (_, i) => `/media/${a.id}/frames/${String(i + 1).padStart(3, '0')}.jpg`);
}

function origin(req: Request): string {
  return process.env.PUBLIC_BASE_URL ?? `${req.protocol}://${req.get('host')}`;
}

export function apiRoutes(): Router {
  const r = Router();
  r.use(express.json({ limit: '64kb' }));

  r.get('/setup', (_req, res) => {
    res.json({
      rubrics: Object.values(rubrics),
      witnesses: witnesses.map(({ id, name, role }) => ({ id, name, role })),
      speechCheck: scribeConfigured(),
    });
  });

  const newSession = z.object({
    workerName: z.string().trim().min(1).max(80),
    batch: z.string().trim().min(1).max(40),
    rubricId: z.string(),
    witnessId: z.string(),
    consent: z.boolean(),
  });

  r.post('/sessions', (req, res) => {
    const body = newSession.parse(req.body);
    rubricOf(body.rubricId);
    if (!witnesses.some((w) => w.id === body.witnessId)) throw new HttpError(400, { error: 'unknown_witness' });
    const db = load();
    const session = { id: newId('s'), ...body, code: newCode(), issuedAt: Date.now(), usedAt: null };
    db.sessions[session.id] = session;
    save(db);
    res.status(201).json({ id: session.id });
  });

  r.get('/sessions/:id', (req, res) => {
    const s = load().sessions[req.params.id];
    if (!s) throw new HttpError(404, { error: 'not_found' });
    res.json({
      id: s.id,
      code: s.code,
      state: codeState(s.issuedAt, s.usedAt, Date.now()),
      expiresAt: s.issuedAt + CODE_TTL_MS,
      workerName: s.workerName,
      batch: s.batch,
      rubric: rubricOf(s.rubricId),
    });
  });

  r.post(
    '/sessions/:id/video',
    express.raw({ type: () => true, limit: '300mb' }),
    async (req: Request<{ id: string }>, res: Response) => {
      const db = load();
      const session = db.sessions[req.params.id];
      if (!session) throw new HttpError(404, { error: 'not_found' });
      const state = codeState(session.issuedAt, session.usedAt, Date.now());
      if (state !== 'open') throw new HttpError(409, { error: `code_${state}` });

      const ext = VIDEO_TYPES[(req.get('content-type') ?? '').split(';')[0]!.trim()];
      if (!ext || !Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(415, { error: 'not_a_video' });
      const source = req.query.source === 'camera' ? 'camera' : 'file';

      const sha256 = createHash('sha256').update(req.body).digest('hex');
      const same = Object.values(db.assessments).find((a) => a.sha256 === sha256);
      if (same) {
        throw new HttpError(409, {
          error: 'duplicate',
          earlier: { workerName: displayName(same.workerName), batch: same.batch, createdAt: same.createdAt },
        });
      }

      const id = newId('a');
      const dir = join(MEDIA_DIR, id);
      mkdirSync(dir, { recursive: true });
      const video = join(dir, `video.${ext}`);
      writeFileSync(video, req.body);

      const [hashes, speech] = await Promise.all([
        frameHashes(video),
        checkCode(video, dir, session.code),
        writeThumbnails(video, join(dir, 'frames')),
      ]);

      const fresh = decodeHashes(hashes);
      const assessment: Assessment = {
        id,
        sessionId: session.id,
        workerName: session.workerName,
        batch: session.batch,
        rubricId: session.rubricId,
        witnessId: session.witnessId,
        consent: session.consent,
        code: session.code,
        source,
        sha256,
        frameCount: hashes.length,
        hashes,
        ...speech,
        reusedFrom: findReuse(fresh, Object.values(db.assessments)),
        createdAt: Date.now(),
        review: null,
        credentialId: null,
      };

      const latest = load();
      latest.assessments[id] = assessment;
      latest.sessions[session.id] = { ...session, usedAt: Date.now() };
      save(latest);
      const copy = assessment.reusedFrom ? `${Math.round(assessment.reusedFrom.ratio * 100)}% like ${assessment.reusedFrom.assessmentId}` : 'none';
      console.log(`Upload ${id}: ${source}, ${hashes.length} frames, copy ${copy}, code ${speech.codeCheck}`);
      res.status(201).json({ assessmentId: id });
    },
  );

  r.get('/assessments/:id', (req, res) => {
    const a = load().assessments[req.params.id];
    if (!a) throw new HttpError(404, { error: 'not_found' });
    const witness = witnesses.find((w) => w.id === a.witnessId);
    res.json({
      id: a.id,
      workerName: a.workerName,
      batch: a.batch,
      code: a.code,
      source: a.source,
      codeCheck: a.codeCheck,
      heard: a.heard,
      reusedFrom: a.reusedFrom,
      createdAt: a.createdAt,
      frames: mediaVisible(a) ? frameUrls(a) : [],
      video: mediaVisible(a) ? `/media/${a.id}/video` : null,
      rubric: rubricOf(a.rubricId),
      witness: witness ? { name: witness.name, role: witness.role } : null,
      review: a.review,
      credentialId: a.credentialId,
      blockers: issueBlockers(a.reusedFrom?.assessmentId ?? null, a.codeCheck),
    });
  });

  const reviewBody = z.object({
    pin: z.string().min(1).max(20),
    marks: z.record(
      z.string(),
      z.object({ mark: z.enum(['done', 'not_done', 'cant_tell']), at: z.number().int().min(0).max(600).nullable() }),
    ),
  });

  r.post('/assessments/:id/review', (req, res) => {
    const body = reviewBody.parse(req.body);
    const db = load();
    const a = db.assessments[req.params.id];
    if (!a) throw new HttpError(404, { error: 'not_found' });
    if (a.review) throw new HttpError(409, { error: 'already_reviewed' });
    const witness = witnesses.find((w) => w.id === a.witnessId);
    if (!witness || !pinMatches(witness.pin, body.pin)) throw new HttpError(403, { error: 'wrong_pin' });

    const rubric = rubricOf(a.rubricId);
    const missing = missingSteps(rubric, body.marks);
    if (missing.length) throw new HttpError(400, { error: 'missing_marks', steps: missing });
    const untimed = testsWithoutTime(rubric, body.marks);
    if (untimed.length) throw new HttpError(400, { error: 'test_without_time', steps: untimed });

    const result = outcome(rubric, body.marks);
    const blockers = issueBlockers(a.reusedFrom?.assessmentId ?? null, a.codeCheck);
    a.review = { marks: body.marks, outcome: result, reviewedAt: Date.now() };

    if (result === 'pass' && blockers.length === 0) {
      const payload: CredentialPayload = {
        v: 1,
        id: newId('c'),
        assessmentId: a.id,
        worker: displayName(a.workerName),
        trade: rubric.trade,
        task: rubric.task,
        batch: a.batch,
        outcome: 'pass',
        steps: rubric.steps.map((s) => ({ id: s.id, label: s.label, ...body.marks[s.id]! })),
        codeCheck: a.codeCheck,
        source: a.source,
        witness: { name: witness.name, role: witness.role },
        videoSha256: a.sha256,
        issuedAt: new Date().toISOString(),
      };
      db.credentials[payload.id] = { payload, signature: signPayload(payload, privateKey) };
      a.credentialId = payload.id;
    }
    save(db);
    res.json({ outcome: result, blockers, credentialId: a.credentialId });
  });

  r.get('/credentials/:id', (req, res) => {
    const db = load();
    const c = db.credentials[req.params.id];
    if (!c) throw new HttpError(404, { error: 'not_found' });
    const a = db.assessments[c.payload.assessmentId];
    const valid = signatureValid(c.payload, c.signature, publicKey);
    res.json({
      status: valid ? 'valid' : 'invalid_signature',
      card: c.payload,
      keyFingerprint,
      frames: valid && a?.consent ? frameUrls(a) : [],
      video: valid && a?.consent ? `/media/${a.id}/video` : null,
    });
  });

  r.get('/credentials/:id/qr.svg', async (req, res) => {
    if (!load().credentials[req.params.id]) throw new HttpError(404, { error: 'not_found' });
    const svg = await QRCode.toString(`${origin(req)}/c/${req.params.id}`, { type: 'svg', margin: 1, color: { dark: '#14181c' } });
    res.type('image/svg+xml').send(svg);
  });

  return r;
}

export function mediaRoutes(): Router {
  const r = Router();
  const visible = (id: string) => {
    const a = load().assessments[id];
    if (!a || !mediaVisible(a)) throw new HttpError(404, { error: 'not_found' });
    return a;
  };
  r.get('/:id/frames/:file', (req, res) => {
    const a = visible(req.params.id);
    if (!/^\d{3}\.jpg$/.test(req.params.file)) throw new HttpError(404, { error: 'not_found' });
    res.sendFile(join(MEDIA_DIR, a.id, 'frames', req.params.file), { dotfiles: 'allow' });
  });
  r.get('/:id/video', (req, res) => {
    const a = visible(req.params.id);
    const file = Object.values(VIDEO_TYPES)
      .map((ext) => join(MEDIA_DIR, a.id, `video.${ext}`))
      .find(existsSync);
    if (!file) throw new HttpError(404, { error: 'not_found' });
    res.sendFile(file, { dotfiles: 'allow' });
  });
  return r;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: express.NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json(err.body);
  } else if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'invalid_request', issues: err.issues.map((i) => i.path.join('.')) });
  } else if (err instanceof Error && 'type' in err && err.type === 'entity.too.large') {
    res.status(413).json({ error: 'too_large' });
  } else {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  }
}
