import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { createReadStream, mkdirSync } from 'node:fs';
import { appendFile, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { Rubric } from './domain/rubric.ts';
import { rubrics } from './rubrics.ts';
import {
  abandonedFiles,
  CODE_TTL_MS,
  filePath,
  newCode,
  photoPath,
  piecePath,
  pieceTooLate,
  processingElsewhere,
  sessionState,
  type SessionState,
} from './domain/session.ts';
import { codeSpoken, CODE_WINDOW_S } from './domain/spoken-code.ts';
import { issueBlockers, missingSteps, outcome, testsWithoutTime, timesOutOfRange, type CodeCheck } from './domain/score.ts';
import { cardStatus, displayName, maySign, signatureValid, signPayload, type CardStatus } from './domain/credential.ts';
import { assessmentFiles, deleteKey, deleteKeyValid, facePaths, frameNames, scrubbed } from './domain/deletion.ts';
import { FREE_CREDITS, mobileNumber, nextStatus } from './domain/request.ts';
import { flagged, reportProblem, tally } from './domain/feedback.ts';
import {
  cookieValue,
  hashPassword,
  MAX_ATTEMPTS,
  passwordMatches,
  readToken,
  recentAttempts,
  signToken,
  TOKEN_TTL_MS,
} from './domain/auth.ts';
import { challengeOffsetS, challengeTimeOk, liveProblems, MAX_RECORDING_S, pickChallenge } from './domain/live.ts';
import { classify, EMBEDDING_LENGTH, lookalikes, overall, SAME_PERSON } from './domain/face.ts';
import {
  newId,
  StoreBusy,
  type Assessment,
  type AssessmentRequest,
  type CredentialPayload,
  type LiveCheck,
  type Member,
  type Organisation,
  type Session,
  type StoredCredential,
} from './store.ts';
import { decodeHashes, findReuse } from './reuse.ts';
import { extractAudio, frameHashes, isUnreadableVideo, writeFaceFrames, writeThumbnails } from './media.ts';
import { scribeConfigured, transcribe } from './scribe.ts';
import { authSecret, keyFingerprint, keyFromEnv, privateKey, publicKey, publicKeyPem } from './keys.ts';
import { hosted, store } from './backend.ts';
import { files, listDir, localLinkValid, MAX_VIDEO_BYTES, MEDIA_DIR, VIDEO_TYPES } from './files.ts';

const COOKIE = 'hp_auth';
// Copy checks compare against recent assessments of the same task.
const REUSE_WINDOW_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
const PIECES_AT_ONCE = 8;
const SWEEP_LIMIT = 10;
const ID_TYPES = ['aadhaar', 'voter_id', 'driving_licence', 'pan', 'ration_card', 'other', 'none'] as const;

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

function rubricOf(id: string): Rubric {
  const r = rubrics[id];
  if (!r) throw new HttpError(404, { error: 'unknown_rubric' });
  return r;
}

// Cleanup that failed is logged and left; it must not undo work that already succeeded.
async function bestEffort(what: string, work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (err) {
    console.error(`${what} failed:`, err instanceof Error ? err.message : err);
  }
}

type Signed = { member: Member; org: Organisation };

async function signedIn(req: Request): Promise<Signed | null> {
  const token = cookieValue(req.get('cookie'), COOKIE);
  const memberId = token && readToken(token, authSecret, Date.now());
  if (!memberId) return null;
  const member = await store.get('members', memberId);
  const org = member && (await store.get('organisations', member.orgId));
  return member && org ? { member, org } : null;
}

async function mustSignIn(req: Request): Promise<Signed> {
  const who = await signedIn(req);
  if (!who) throw new HttpError(401, { error: 'sign_in' });
  return who;
}

const tooManyAttempts = () => new HttpError(429, { error: 'too_many_attempts' });
const wrongLogin = () => new HttpError(401, { error: 'wrong_login' });

// Emails with no account are limited per instance, so their replies look like those for real accounts.
const strangers = new Map<string, number[]>();
// Checked when no account exists, so the reply takes as long as a wrong password.
const NO_ACCOUNT_HASH = hashPassword(randomBytes(18).toString('base64url'));

async function checkLogin(email: string, password: string, now: number): Promise<Member> {
  const [member] = await store.find('members', 'email', email);
  if (!member) {
    const recent = recentAttempts(strangers.get(email) ?? [], now);
    if (recent.length >= MAX_ATTEMPTS) throw tooManyAttempts();
    if (strangers.size >= 10_000) strangers.clear();
    strangers.set(email, [...recent, now]);
    passwordMatches(NO_ACCOUNT_HASH, password);
    throw wrongLogin();
  }
  // The attempt is counted before it is checked, so parallel guesses cannot slip past the limit.
  await store.update('members', member.id, (m) => {
    const recent = recentAttempts(m.attempts ?? [], now);
    if (recent.length >= MAX_ATTEMPTS) throw tooManyAttempts();
    return { ...m, attempts: [...recent, now] };
  });
  if (!passwordMatches(member.passwordHash, password)) throw wrongLogin();
  await store.update('members', member.id, (m) => ({ ...m, attempts: [] }));
  return member;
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
  } finally {
    await rm(audio, { force: true });
  }
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

function stateOf(s: Session): SessionState {
  return sessionState({ issuedAt: s.issuedAt, startedAt: s.startedAt ?? null, usedAt: s.usedAt }, Date.now());
}

function requireState(s: Session, allowed: SessionState[]): void {
  const state = stateOf(s);
  if (allowed.includes(state)) return;
  const error = state === 'started' ? 'already_recording' : state === 'open' ? 'not_recording' : `code_${state}`;
  throw new HttpError(409, { error });
}

async function findSession(id: string): Promise<Session> {
  const session = await store.get('sessions', id);
  if (!session) throw notFound();
  return session;
}

async function sessionIn(id: string, ...allowed: SessionState[]): Promise<Session> {
  const session = await findSession(id);
  requireState(session, allowed);
  return session;
}

// The state is checked again on the copy being written, so two requests cannot both pass it.
async function changeSession(id: string, allowed: SessionState[], change: (s: Session) => Session): Promise<Session> {
  const next = await store.update('sessions', id, (s) => {
    requireState(s, allowed);
    return change(s);
  });
  if (!next) throw notFound();
  return next;
}

async function removeAbandoned(orgId: string, now: number): Promise<void> {
  const stale = (await store.find('sessions', 'orgId', orgId))
    .map((s) => ({ id: s.id, paths: abandonedFiles({ ...s, pieces: s.recording?.chunks.length ?? 0 }, now) }))
    .filter((s) => s.paths.length)
    .slice(0, SWEEP_LIMIT);
  for (const { id, paths } of stale) {
    await files.remove(paths);
    await store.update('sessions', id, (s) => ({ ...s, hasPhoto: false, uploadExt: null, recording: null }));
  }
}

function isJpeg(data: unknown, max: number): data is Buffer {
  return Buffer.isBuffer(data) && data.length > 3 && data.length <= max && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
}

// Puts the video for a session into dest. Live recordings arrive as pieces and are joined in order.
async function receiveVideo(session: Session, dest: string): Promise<void> {
  const rec = session.recording;
  if (!rec) {
    if (!(await files.fetch(filePath(session.id), dest))) throw new HttpError(400, { error: 'no_upload' });
    return;
  }
  if (rec.chunks.length === 0) throw new HttpError(400, { error: 'no_upload' });
  for (let first = 0; first < rec.chunks.length; first += PIECES_AT_ONCE) {
    const parts = rec.chunks.slice(first, first + PIECES_AT_ONCE).map((_, i) => ({ index: first + i, local: `${dest}.${i}.part` }));
    const got = await Promise.all(parts.map((p) => files.fetch(piecePath(session.id, p.index), p.local)));
    if (got.includes(false)) throw new HttpError(400, { error: 'missing_piece' });
    for (const p of parts) {
      await appendFile(dest, await readFile(p.local));
      await rm(p.local, { force: true });
    }
  }
}

function liveCheck(session: Session, seconds: number): LiveCheck {
  const rec = session.recording;
  if (!rec) return { status: 'file', problems: [], challenge: null, challengeAtS: null };
  const problems = liveProblems(rec, seconds);
  return {
    status: problems.length ? 'not_live' : 'live',
    problems,
    challenge: rec.challengeShownAt === null ? null : rec.challenge.text,
    challengeAtS: challengeOffsetS(rec),
  };
}

const unreadable = () => new HttpError(422, { error: 'unreadable_video' });

async function inspect(video: string, dir: string, session: Session) {
  await receiveVideo(session, video);
  if ((await stat(video)).size > MAX_VIDEO_BYTES) throw new HttpError(413, { error: 'too_large' });
  const sha256 = await sha256Of(video);
  const [same] = await store.find('assessments', 'sha256', sha256);
  if (same) {
    const batch = same.orgId === session.orgId ? same.batch : '';
    throw new HttpError(409, {
      error: 'duplicate',
      earlier: { workerName: displayName(same.workerName), batch, createdAt: same.createdAt },
    });
  }
  const hashes = await frameHashes(video).catch((err: unknown) => {
    throw isUnreadableVideo(err) ? unreadable() : err;
  });
  if (hashes.length === 0) throw unreadable();
  const [speech] = await Promise.all([
    checkCode(video, dir, session.code),
    writeThumbnails(video, join(dir, 'frames')),
    writeFaceFrames(video, join(dir, 'faces'), hashes.length),
  ]);
  if (!(await files.fetch(photoPath(session.id), join(dir, 'photo.jpg')))) throw new HttpError(400, { error: 'no_photo' });
  const earlier = await store.find('assessments', 'rubricId', session.rubricId, Date.now() - REUSE_WINDOW_MS);
  const faceNames = await listDir(join(dir, 'faces'));
  return {
    sha256,
    hashes,
    speech,
    earlier,
    faceFrames: { start: faceNames.filter((n) => n.startsWith('start-')).length, end: faceNames.filter((n) => n.startsWith('end-')).length },
  };
}

async function createAssessment(session: Session, uploadExt: string): Promise<Assessment> {
  const id = newId('a');
  const dir = files.workDir(id);
  mkdirSync(dir, { recursive: true });
  try {
    const { sha256, hashes, speech, earlier, faceFrames } = await inspect(join(dir, `video.${uploadExt}`), dir, session);
    await files.publishDir(dir, id);
    const assessment: Assessment = {
      id,
      sessionId: session.id,
      orgId: session.orgId,
      assessorId: session.assessorId,
      workerName: session.workerName,
      batch: session.batch,
      rubricId: session.rubricId,
      consent: session.consent,
      code: session.code,
      source: session.recording ? 'camera' : 'file',
      live: liveCheck(session, hashes.length),
      idSeen: session.idSeen,
      sha256,
      videoExt: uploadExt,
      frameCount: hashes.length,
      faceFrames,
      face: null,
      faceEmbedding: null,
      publicFrames: {},
      hashes,
      ...speech,
      reusedFrom: findReuse(decodeHashes(hashes), earlier, session.orgId),
      createdAt: Date.now(),
      review: null,
      credentialId: null,
      requestId: session.requestId ?? null,
    };
    await store.put('assessments', assessment);
    return assessment;
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

// Records made before the live and face checks existed lack their fields.
function withDefaults(a: Assessment): Assessment {
  const fileOrUnproven: LiveCheck =
    a.source === 'file'
      ? { status: 'file', problems: [], challenge: null, challengeAtS: null }
      : { status: 'not_live', problems: ['no_chunks'], challenge: null, challengeAtS: null };
  return {
    ...a,
    live: a.live ?? fileOrUnproven,
    idSeen: a.idSeen ?? 'none',
    faceFrames: a.faceFrames ?? { start: 0, end: 0 },
    face: a.face ?? null,
    faceEmbedding: a.faceEmbedding ?? null,
    publicFrames: a.publicFrames ?? {},
  };
}

async function ownAssessment(req: Request<{ id: string }>): Promise<{ a: Assessment; who: Signed }> {
  const who = await mustSignIn(req);
  const a = await store.get('assessments', req.params.id);
  if (!a || a.orgId !== who.org.id) throw notFound();
  if (a.deletedAt) throw new HttpError(410, { error: 'deleted' });
  return { a: withDefaults(a), who };
}

const alreadyReviewed = () => new HttpError(409, { error: 'already_reviewed' });

// Changes before signing: only the assessor who opened the session, and only until the review is signed.
async function openForReview(req: Request<{ id: string }>) {
  const { a, who } = await ownAssessment(req);
  if (who.member.id !== a.assessorId) throw new HttpError(403, { error: 'not_your_assessment' });
  if (a.review) throw alreadyReviewed();
  return { a, who };
}

async function changeUnsigned(id: string, change: (a: Assessment) => Assessment): Promise<void> {
  const next = await store.update('assessments', id, (stored) => {
    if (stored.review) throw alreadyReviewed();
    return change(withDefaults(stored));
  });
  if (!next) throw notFound();
}

// The address printed into QR codes. A setting that is not a web address is ignored.
function origin(req: Request): string {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const set = z.url({ protocol: /^https?$/ }).safeParse(process.env.PUBLIC_BASE_URL?.trim());
  if (set.success) return set.data.replace(/\/$/, '');
  return production ? `https://${production}` : `${req.protocol}://${req.get('host')}`;
}

type CardState = CardStatus | 'deleted';

function stateOfCard(c: StoredCredential): CardState {
  if (c.deleted || !c.payload || !c.signature) return 'deleted';
  return cardStatus(signatureValid(c.payload, c.signature, publicKey), c.revoked !== null);
}

// Hindi for a card's task and steps, only when the signed English is exactly the rubric's current text.
function translationOf(card: CredentialPayload): Rubric['hi'] | null {
  const rubric = card.rubricId ? rubrics[card.rubricId] : Object.values(rubrics).find((r) => r.task === card.task);
  if (!rubric || rubric.task !== card.task) return null;
  const same = card.steps.every((s) => rubric.steps.find((r) => r.id === s.id)?.label === s.label);
  return same ? rubric.hi : null;
}

// What the employer who reported and the agency that signed may read, reasons included.
function feedbackOf(c: StoredCredential) {
  const reports = c.reports ?? [];
  return {
    ...tally(reports),
    flagged: flagged(reports, c.reviewed?.seen),
    reports: reports.map(({ job, rating, reason, at }) => ({ job, rating, reason, at })),
    review: c.reviewed ? { note: c.reviewed.note, at: c.reviewed.at } : null,
  };
}

function employerOnly(org: Organisation): Organisation & { agencyId: string } {
  if (org.kind !== 'employer') throw new HttpError(403, { error: 'employers_only' });
  if (!org.agencyId) throw new HttpError(409, { error: 'no_agency' });
  return { ...org, agencyId: org.agencyId };
}

const changeCredits = (orgId: string, by: number) =>
  store.update('organisations', orgId, (o) => {
    const credits = (o.credits ?? FREE_CREDITS) + by;
    if (credits < 0) throw new HttpError(402, { error: 'no_credits' });
    return { ...o, credits };
  });

export function apiRoutes(): Router {
  const r = Router();
  r.use((_req, res, next) => {
    res.set('cache-control', 'no-store');
    next();
  });
  r.use(express.json({ limit: '64kb' }));
  r.param('id', (_req, _res, next, id: string) => next(/^[A-Za-z0-9_-]{1,64}$/.test(id) ? undefined : notFound()));

  r.get('/setup', (_req, res) => {
    res.json({ rubrics: Object.values(rubrics), speechCheck: scribeConfigured(), hosted, idTypes: ID_TYPES });
  });

  const login = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(1).max(200) });

  r.post('/login', async (req, res) => {
    const { email, password } = login.parse(req.body);
    const now = Date.now();
    const member = await checkLogin(email, password, now);
    res.cookie(COOKIE, signToken(member.id, now + TOKEN_TTL_MS, authSecret), {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: TOKEN_TTL_MS,
      path: '/',
    });
    res.json({ ok: true });
  });

  r.post('/logout', (_req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  r.get('/me', async (req, res) => {
    const who = await mustSignIn(req);
    const agency = who.org.agencyId ? await store.get('organisations', who.org.agencyId) : null;
    res.json({
      member: { id: who.member.id, name: who.member.name, role: who.member.role, email: who.member.email },
      org: {
        id: who.org.id,
        name: who.org.name,
        kind: who.org.kind,
        credits: who.org.kind === 'employer' ? (who.org.credits ?? FREE_CREDITS) : null,
        agencyName: agency?.name ?? null,
      },
    });
  });

  r.get('/keys', (_req, res) => {
    res.json({ algorithm: 'Ed25519', fingerprint: keyFingerprint, publicKeyPem });
  });

  const newSession = z.object({
    workerName: z.string().trim().min(1).max(80),
    batch: z.string().trim().min(1).max(40),
    rubricId: z.string().max(60),
    consent: z.boolean(),
    idSeen: z.enum(ID_TYPES),
    // From an employer's request: the worker's name and the task then come from the request.
    requestId: z.string().max(64).nullable().default(null),
  });

  r.post('/sessions', async (req, res) => {
    const { member, org } = await mustSignIn(req);
    if (org.kind !== 'agency') throw new HttpError(403, { error: 'assessors_only' });
    const body = newSession.parse(req.body);
    const now = Date.now();
    const id = newId('s');
    let request: AssessmentRequest | null = null;
    if (body.requestId) {
      request = await store.update('requests', body.requestId, (q) => {
        if (q.agencyId !== org.id) throw notFound();
        const status = nextStatus(q.status, 'start');
        if (!status) throw new HttpError(409, { error: 'request_closed' });
        return { ...q, status, sessionId: id, updatedAt: now };
      });
      if (!request) throw notFound();
    }
    const rubricId = request?.rubricId ?? body.rubricId;
    rubricOf(rubricId);
    const session: Session = {
      id,
      orgId: org.id,
      assessorId: member.id,
      ...body,
      workerName: request?.workerName ?? body.workerName,
      rubricId,
      code: newCode(),
      issuedAt: now,
      startedAt: null,
      usedAt: null,
      hasPhoto: false,
      uploadExt: null,
      recording: null,
      createdAt: now,
    };
    await store.put('sessions', session);
    await bestEffort('Removing abandoned uploads', removeAbandoned(org.id, now));
    res.status(201).json({ id: session.id });
  });

  r.get('/sessions/:id', async (req, res) => {
    const s = await findSession(req.params.id);
    const who = await signedIn(req);
    res.json({
      id: s.id,
      code: s.code,
      state: stateOf(s),
      expiresAt: s.issuedAt + CODE_TTL_MS,
      workerName: s.workerName,
      batch: s.batch,
      rubric: rubricOf(s.rubricId),
      maxBytes: MAX_VIDEO_BYTES,
      maxSeconds: MAX_RECORDING_S,
      hasPhoto: s.hasPhoto,
      isAssessor: who?.member.id === s.assessorId,
      pieces: s.recording ? s.recording.chunks.length : null,
      assessmentId: s.assessmentId ?? null,
    });
  });

  // The reference photo is taken on the signed-in assessor's device, not the worker's.
  r.put(
    '/sessions/:id/photo',
    express.raw({ type: 'image/jpeg', limit: MAX_PHOTO_BYTES }),
    async (req: Request<{ id: string }>, res: Response) => {
      const { member } = await mustSignIn(req);
      const session = await sessionIn(req.params.id, 'open');
      if (session.assessorId !== member.id) throw new HttpError(403, { error: 'not_your_session' });
      if (!isJpeg(req.body, MAX_PHOTO_BYTES)) throw new HttpError(415, { error: 'not_a_photo' });
      await files.put(photoPath(session.id), req.body, 'image/jpeg');
      await changeSession(session.id, ['open'], (s) => ({ ...s, hasPhoto: true }));
      res.status(204).end();
    },
  );

  const startRecording = z.object({ contentType: z.string().max(100) });

  function videoType(contentType: string): { type: string; ext: string } {
    const type = contentType.split(';')[0]!.trim();
    const ext = VIDEO_TYPES[type];
    if (!ext) throw new HttpError(415, { error: 'not_a_video' });
    return { type, ext };
  }

  r.post('/sessions/:id/recording', async (req, res) => {
    const { type, ext } = videoType(startRecording.parse(req.body).contentType);
    const challenge = pickChallenge(() => randomInt(1_000_000) / 1_000_000);
    await changeSession(req.params.id, ['open'], (s) => {
      if (!s.hasPhoto) throw new HttpError(409, { error: 'no_photo' });
      const now = Date.now();
      const recording = { startedAt: now, contentType: type, chunks: [], challenge, challengeShownAt: null };
      return { ...s, startedAt: now, uploadExt: ext, recording };
    });
    res.status(201).json({ ok: true });
  });

  r.put(
    '/sessions/:id/chunks/:index',
    express.raw({ type: () => true, limit: MAX_CHUNK_BYTES }),
    async (req: Request<{ id: string; index: string }>, res: Response) => {
      const index = Number(req.params.index);
      const body: unknown = req.body;
      const now = Date.now();
      if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, { error: 'empty_piece' });
      const accept = (s: Session) => {
        const rec = s.recording;
        if (!rec) throw new HttpError(409, { error: 'not_recording' });
        if (pieceTooLate(rec.startedAt, now)) throw new HttpError(409, { error: 'too_long' });
        if (index !== rec.chunks.length) throw new HttpError(409, { error: 'wrong_piece', expected: rec.chunks.length });
        const total = rec.chunks.reduce((sum, c) => sum + c.size, 0) + body.length;
        if (total > MAX_VIDEO_BYTES) throw new HttpError(413, { error: 'too_large' });
        return rec;
      };
      const session = await sessionIn(req.params.id, 'started');
      const { contentType } = accept(session);
      await files.put(piecePath(session.id, index), body, contentType);
      await changeSession(session.id, ['started'], (s) => {
        const rec = accept(s);
        return { ...s, recording: { ...rec, chunks: [...rec.chunks, { at: now, size: body.length }] } };
      });
      res.status(204).end();
    },
  );

  r.get('/sessions/:id/challenge', async (req, res) => {
    const session = await sessionIn(req.params.id, 'started');
    const rec = session.recording;
    if (!rec) throw new HttpError(409, { error: 'not_recording' });
    const now = Date.now();
    if (now < rec.startedAt + rec.challenge.atS * 1000) {
      res.json({ text: null, hi: null });
      return;
    }
    if (rec.challengeShownAt === null) {
      await changeSession(session.id, ['started'], (s) => ({
        ...s,
        recording: s.recording && { ...s.recording, challengeShownAt: s.recording.challengeShownAt ?? now },
      }));
    }
    res.json({ text: rec.challenge.text, hi: rec.challenge.hi ?? null });
  });

  const uploadRequest = z.object({ contentType: z.string().max(100), size: z.number().int().positive() });

  r.post('/sessions/:id/upload', async (req, res) => {
    const { contentType, size } = uploadRequest.parse(req.body);
    const { type, ext } = videoType(contentType);
    if (size > MAX_VIDEO_BYTES) throw new HttpError(413, { error: 'too_large' });
    const session = await changeSession(req.params.id, ['open', 'started'], (s) => {
      if (!s.hasPhoto) throw new HttpError(409, { error: 'no_photo' });
      if (s.recording) throw new HttpError(409, { error: 'already_recording' });
      return { ...s, startedAt: s.startedAt ?? Date.now(), uploadExt: ext };
    });
    res.json(await files.uploadTarget(session.id, filePath(session.id), type));
  });

  // Upload endpoint for local runs; hosted runs upload straight to storage.
  r.put(
    '/sessions/:id/file',
    express.raw({ type: () => true, limit: MAX_VIDEO_BYTES }),
    async (req: Request<{ id: string }>, res: Response) => {
      if (hosted) throw notFound();
      const session = await sessionIn(req.params.id, 'started');
      if (!session.uploadExt || session.recording) throw new HttpError(409, { error: 'no_upload' });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(415, { error: 'not_a_video' });
      await files.put(filePath(session.id), req.body, 'application/octet-stream');
      res.status(204).end();
    },
  );

  r.post('/sessions/:id/process', async (req, res) => {
    const known = await findSession(req.params.id);
    // A repeat of a request that already succeeded, from a phone that lost the reply.
    if (known.assessmentId) {
      res.json({ assessmentId: known.assessmentId });
      return;
    }
    const session = await changeSession(known.id, ['started'], (s) => {
      if (!s.uploadExt) throw new HttpError(400, { error: 'no_upload' });
      const now = Date.now();
      if (processingElsewhere(s.processingAt ?? null, now)) throw new HttpError(409, { error: 'processing' });
      return { ...s, processingAt: now };
    });

    let a: Assessment;
    try {
      a = await createAssessment(session, session.uploadExt!);
    } catch (err) {
      await bestEffort('Releasing the session', store.update('sessions', session.id, (s) => ({ ...s, processingAt: null })));
      throw err;
    }
    await store.update('sessions', session.id, (s) => ({
      ...s,
      usedAt: Date.now(),
      processingAt: null,
      assessmentId: a.id,
      hasPhoto: false,
    }));
    const incoming = session.recording
      ? session.recording.chunks.map((_, i) => piecePath(session.id, i))
      : [filePath(session.id)];
    await bestEffort('Removing uploads', files.remove([...incoming, photoPath(session.id)]));
    const copy = a.reusedFrom ? `${Math.round(a.reusedFrom.ratio * 100)}% like ${a.reusedFrom.assessmentId}` : 'none';
    console.log(`Upload ${a.id}: ${a.source}, live ${a.live.status}, ${a.frameCount} s, copy ${copy}, code ${a.codeCheck}`);
    res.status(201).json({ assessmentId: a.id });
  });

  r.get('/assessments', async (req, res) => {
    const { org } = await mustSignIn(req);
    const mine = await store.find('assessments', 'orgId', org.id);
    res.json(
      mine
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50)
        .map((a) => ({
          id: a.id,
          workerName: a.workerName,
          batch: a.batch,
          createdAt: a.createdAt,
          outcome: a.review?.outcome ?? null,
          credentialId: a.credentialId,
          deleted: Boolean(a.deletedAt),
        })),
    );
  });

  r.get('/assessments/:id', async (req, res) => {
    const { a, who } = await ownAssessment(req);
    const assessor = await store.get('members', a.assessorId);
    const frames = frameNames(a.frameCount).map((f) => `${a.id}/frames/${f}`);
    const start = facePaths(a, 'start');
    const end = facePaths(a, 'end');
    const links = await files.links([...frames, ...start, ...end, `${a.id}/photo.jpg`, `${a.id}/video.${a.videoExt}`]);
    res.json({
      id: a.id,
      workerName: a.workerName,
      batch: a.batch,
      code: a.code,
      source: a.source,
      live: a.live,
      idSeen: a.idSeen,
      codeCheck: a.codeCheck,
      heard: a.heard,
      reusedFrom: a.reusedFrom,
      createdAt: a.createdAt,
      frames: links.slice(0, frames.length),
      faceStart: links.slice(frames.length, frames.length + start.length),
      faceEnd: links.slice(frames.length + start.length, frames.length + start.length + end.length),
      photo: links.at(-2) ?? null,
      video: links.at(-1) ?? null,
      face: a.face,
      rubric: rubricOf(a.rubricId),
      witness: assessor ? { name: assessor.name, role: `${assessor.role}, ${who.org.name}` } : null,
      canSign: who.member.id === a.assessorId,
      review: a.review,
      credentialId: a.credentialId,
      // For the worker: the public card, and a private link that deletes their data.
      links:
        a.credentialId && who.member.id === a.assessorId
          ? { card: `${origin(req)}/c/${a.credentialId}`, remove: `${origin(req)}/d/${a.credentialId}#${deleteKey(a.credentialId, authSecret)}` }
          : null,
      blockers: issueBlockers(a.reusedFrom?.assessmentId ?? null, a.codeCheck, a.face?.samePerson ?? null),
    });
  });

  const score = z.number().min(-1).max(1).nullable();
  const faceBody = z.object({
    scores: z.object({ startVsPhoto: score, endVsPhoto: score, startVsEnd: score }),
    embedding: z.array(z.number()).length(EMBEDDING_LENGTH).nullable(),
  });

  // Scores come from the assessor's device; the server classifies them and keeps the frames so an auditor can redo it.
  r.post('/assessments/:id/face', async (req, res) => {
    const { a, who } = await openForReview(req);
    const { scores, embedding } = faceBody.parse(req.body);
    const result = overall([classify(scores.startVsPhoto), classify(scores.endVsPhoto), classify(scores.startVsEnd)]);
    let found: { workerName: string; batch: string; score: number }[] = [];
    if (who.org.faceSearch && embedding) {
      const earlier = (await store.find('assessments', 'orgId', who.org.id))
        .filter((o) => o.id !== a.id && o.faceEmbedding)
        .map((o) => ({ assessmentId: o.id, workerName: o.workerName, batch: o.batch, embedding: o.faceEmbedding! }));
      found = lookalikes(embedding, earlier, a.workerName).map(({ workerName, batch, score: s }) => ({ workerName, batch, score: s }));
    }
    const face = { result, scores, samePerson: null, note: null, lookalikes: found };
    await changeUnsigned(a.id, (stored) => ({ ...stored, face, faceEmbedding: who.org.faceSearch ? embedding : null }));
    res.json(face);
  });

  // Step frames for the public card, with faces blurred on the assessor's device.
  r.put(
    '/assessments/:id/public/:stepId',
    express.raw({ type: 'image/jpeg', limit: MAX_PHOTO_BYTES }),
    async (req: Request<{ id: string; stepId: string }>, res: Response) => {
      const { a } = await openForReview(req);
      const { stepId } = req.params;
      if (!rubricOf(a.rubricId).steps.some((s) => s.id === stepId)) throw new HttpError(404, { error: 'unknown_step' });
      if (!isJpeg(req.body, MAX_PHOTO_BYTES)) throw new HttpError(415, { error: 'not_a_photo' });
      const path = `${a.id}/public/${stepId}.jpg`;
      await files.put(path, req.body, 'image/jpeg');
      await changeUnsigned(a.id, (stored) => ({ ...stored, publicFrames: { ...stored.publicFrames, [stepId]: path } }));
      res.status(204).end();
    },
  );

  const mark = z.object({ mark: z.enum(['done', 'not_done', 'cant_tell']), at: z.number().int().min(0).max(600).nullable() });
  const reviewBody = z.object({
    marks: z.record(z.string(), mark),
    challenge: mark.nullable(),
    samePerson: z.enum(SAME_PERSON),
    faceNote: z.string().trim().max(300).nullable(),
    // The step photos the assessor checked and kept for the public card.
    publicSteps: z.array(z.string()).max(50),
  });

  r.post('/assessments/:id/review', async (req, res) => {
    const { a, who } = await openForReview(req);
    const body = reviewBody.parse(req.body);

    const rubric = rubricOf(a.rubricId);
    const missing = missingSteps(rubric, body.marks);
    if (missing.length) throw new HttpError(400, { error: 'missing_marks', steps: missing });
    const marks = Object.fromEntries(rubric.steps.map((s) => [s.id, body.marks[s.id]!]));
    const untimed = testsWithoutTime(rubric, marks);
    if (untimed.length) throw new HttpError(400, { error: 'test_without_time', steps: untimed });
    const outside = timesOutOfRange(marks, a.frameCount);
    if (outside.length) throw new HttpError(400, { error: 'time_out_of_range', steps: outside });
    const checked = a.face;
    if (!checked) throw new HttpError(400, { error: 'face_not_checked' });
    if ((body.samePerson !== 'yes' || checked.result === 'no_match') && !body.faceNote) {
      throw new HttpError(400, { error: 'face_note_needed' });
    }

    const shownAt = a.live.challengeAtS;
    let challengeDone = false;
    if (shownAt !== null) {
      if (!body.challenge) throw new HttpError(400, { error: 'challenge_not_marked' });
      challengeDone = body.challenge.mark === 'done';
      const at = body.challenge.at;
      if (challengeDone && (at === null || at >= a.frameCount || !challengeTimeOk(at, shownAt))) {
        throw new HttpError(400, { error: 'challenge_time' });
      }
    }
    const live = a.live.status === 'live' && challengeDone ? 'live' : a.live.status === 'file' ? 'file' : 'not_live';

    const result = outcome(rubric, marks);
    const blockers = issueBlockers(a.reusedFrom?.assessmentId ?? null, a.codeCheck, body.samePerson);
    const issuesCard = result === 'pass' && blockers.length === 0;
    // Refuse before anything is saved, so the review can still be signed on the live site.
    if (issuesCard && !maySign(hosted, keyFromEnv)) throw new HttpError(409, { error: 'signing_off' });
    const now = Date.now();
    const payload: CredentialPayload | null = issuesCard
      ? {
          v: 2,
          id: newId('c'),
          assessmentId: a.id,
          worker: displayName(a.workerName),
          trade: rubric.trade,
          task: rubric.task,
          batch: a.batch,
          outcome: 'pass',
          steps: rubric.steps.map((s) => ({ id: s.id, label: s.label, ...marks[s.id]! })),
          codeCheck: a.codeCheck,
          source: a.source,
          live,
          challenge: live === 'live' && a.live.challenge ? { text: a.live.challenge, at: body.challenge!.at! } : null,
          face: 'witness_confirmed',
          idSeen: a.idSeen,
          witness: { name: who.member.name, role: `${who.member.role}, ${who.org.name}` },
          videoSha256: a.sha256,
          rubricId: rubric.id,
          ...(rubric.draft && { draftRubric: true as const }),
          issuedAt: new Date(now).toISOString(),
        }
      : null;

    // Signing claims the assessment first, so two requests cannot issue two cards.
    let dropped: string[] = [];
    await changeUnsigned(a.id, (stored) => {
      const frames = Object.entries(stored.publicFrames);
      dropped = frames.filter(([step]) => !body.publicSteps.includes(step)).map(([, path]) => path);
      return {
        ...stored,
        review: { marks, outcome: result, reviewedAt: now },
        face: { ...checked, samePerson: body.samePerson, note: body.faceNote },
        publicFrames: Object.fromEntries(frames.filter(([step]) => body.publicSteps.includes(step))),
        live: { ...stored.live, status: live },
        credentialId: payload?.id ?? null,
      };
    });
    if (payload) {
      try {
        await store.put('credentials', {
          id: payload.id,
          orgId: a.orgId,
          payload,
          signature: signPayload(payload, privateKey),
          revoked: null,
          createdAt: now,
        });
      } catch (err) {
        await store.update('assessments', a.id, (stored) => ({ ...stored, review: null, credentialId: null, live: a.live }));
        throw err;
      }
    }
    if (payload && a.requestId) {
      const marked = store.update('requests', a.requestId, (q) => {
        const status = nextStatus(q.status, 'card_issued');
        return status ? { ...q, status, credentialId: payload.id, phone: null, updatedAt: now } : q;
      });
      await bestEffort('Marking the request done', marked);
    }
    await bestEffort('Removing unused card photos', files.remove(dropped));
    res.json({ outcome: result, blockers, credentialId: payload?.id ?? null });
  });

  r.get('/credentials/:id', async (req, res) => {
    const c = await store.get('credentials', req.params.id);
    if (!c) throw notFound();
    const status = stateOfCard(c);
    if (status === 'deleted' || !c.payload) {
      res.json({ status: 'deleted', deletedAt: c.deleted?.at ?? null, issuerOrgId: c.orgId });
      return;
    }
    const a = await store.get('assessments', c.payload.assessmentId);
    let evidence: Record<string, string> = {};
    let video: string | null = null;
    if (status === 'valid' && a) {
      const steps = c.payload.steps.filter((s) => a.publicFrames?.[s.id]);
      const paths = steps.map((s) => a.publicFrames[s.id]!);
      const links = await files.links(a.consent ? [...paths, `${a.id}/video.${a.videoExt}`] : paths);
      evidence = Object.fromEntries(steps.map((s, i) => [s.id, links[i]!]));
      video = a.consent ? links.at(-1)! : null;
    }
    res.json({
      status,
      // Counts only: what an employer wrote is never public.
      jobs: { ...tally(c.reports ?? []), underReview: status === 'valid' && flagged(c.reports ?? [], c.reviewed?.seen) },
      card: c.payload,
      signature: c.signature,
      revoked: c.revoked && { at: c.revoked.at, reason: c.revoked.reason },
      issuerOrgId: c.orgId,
      keyFingerprint,
      evidence,
      video,
      hi: translationOf(c.payload),
    });
  });

  const revokeBody = z.object({ reason: z.string().trim().min(3).max(300) });

  r.post('/credentials/:id/revoke', async (req, res) => {
    const { member, org } = await mustSignIn(req);
    const { reason } = revokeBody.parse(req.body);
    const next = await store.update('credentials', req.params.id, (c) => {
      if (c.orgId !== org.id) throw notFound();
      if (c.deleted) throw new HttpError(409, { error: 'deleted' });
      if (c.revoked) throw new HttpError(409, { error: 'already_revoked' });
      return { ...c, revoked: { at: Date.now(), reason, by: member.id } };
    });
    if (!next) throw notFound();
    res.json({ ok: true });
  });

  const deleteBody = z.object({ key: z.string().max(100) });

  // The worker's own delete link. It works without an account; the key is in the link only the worker was given.
  r.post('/credentials/:id/delete', async (req, res) => {
    const { key } = deleteBody.parse(req.body);
    const c = await store.get('credentials', req.params.id);
    if (!c || !deleteKeyValid(c.id, key, authSecret)) throw new HttpError(403, { error: 'wrong_key' });
    if (c.deleted || !c.payload) {
      res.json({ ok: true });
      return;
    }
    const now = Date.now();
    const a = await store.get('assessments', c.payload.assessmentId);
    if (a) {
      // Files go first: if that fails, nothing is marked deleted and the worker can try again.
      await files.remove(assessmentFiles(withDefaults(a)));
      await store.update('assessments', a.id, (stored) => scrubbed(withDefaults(stored), now));
      await store.update('sessions', a.sessionId, (s) => ({ ...s, workerName: '' }));
      if (a.requestId) await store.update('requests', a.requestId, (q) => ({ ...q, workerName: '', phone: null, updatedAt: now }));
    }
    await store.update('credentials', c.id, (stored) => ({
      ...stored,
      payload: null,
      signature: null,
      reports: [],
      reviewed: null,
      deleted: { at: now },
    }));
    console.log(`Card ${c.id}: deleted by the worker`);
    res.json({ ok: true });
  });

  const newRequest = z.object({
    workerName: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(20).default(''),
    rubricId: z.string().max(60),
    note: z.string().trim().max(300).default(''),
  });

  r.post('/requests', async (req, res) => {
    const { member, org: signedOrg } = await mustSignIn(req);
    const org = employerOnly(signedOrg);
    const body = newRequest.parse(req.body);
    rubricOf(body.rubricId);
    const phone = body.phone ? mobileNumber(body.phone) : null;
    if (body.phone && !phone) throw new HttpError(400, { error: 'bad_phone' });
    const agency = await store.get('organisations', org.agencyId);
    if (!agency || agency.kind !== 'agency') throw new HttpError(409, { error: 'no_agency' });
    await changeCredits(org.id, -1);
    const now = Date.now();
    const request: AssessmentRequest = {
      id: newId('r'),
      employerId: org.id,
      employerName: org.name,
      agencyId: agency.id,
      requestedBy: member.id,
      workerName: body.workerName,
      phone,
      rubricId: body.rubricId,
      note: body.note,
      status: 'open',
      sessionId: null,
      credentialId: null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await store.put('requests', request);
    } catch (err) {
      await bestEffort('Returning the credit', changeCredits(org.id, 1));
      throw err;
    }
    res.status(201).json({ id: request.id });
  });

  // Employers see their own requests; agencies see the requests sent to them.
  r.get('/requests', async (req, res) => {
    const { org } = await mustSignIn(req);
    const mine = await store.find('requests', org.kind === 'employer' ? 'employerId' : 'agencyId', org.id);
    const shown = mine
      .filter((q) => org.kind === 'employer' || q.status !== 'cancelled')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 100);
    const cards = await Promise.all(shown.map((q) => (q.credentialId ? store.get('credentials', q.credentialId) : null)));
    res.json(
      shown.map((q, i) => {
        const card = cards[i];
        return {
          id: q.id,
          workerName: q.workerName,
          phone: q.phone,
          rubricId: q.rubricId,
          note: q.note,
          status: q.status,
          employerName: q.employerName,
          createdAt: q.createdAt,
          credentialId: q.credentialId,
          card: card ? stateOfCard(card) : null,
          feedback: card ? feedbackOf(card) : null,
        };
      }),
    );
  });

  r.post('/requests/:id/cancel', async (req, res) => {
    const { org } = await mustSignIn(req);
    const next = await store.update('requests', req.params.id, (q) => {
      if (q.employerId !== org.id) throw notFound();
      const status = nextStatus(q.status, 'cancel');
      if (!status) throw new HttpError(409, { error: 'request_started' });
      return { ...q, status, phone: null, updatedAt: Date.now() };
    });
    if (!next) throw notFound();
    await changeCredits(org.id, 1);
    res.json({ ok: true });
  });

  const reportBody = z.object({
    job: z.string().trim().min(2).max(80),
    rating: z.enum(['good', 'poor']),
    reason: z.string().trim().max(300).default(''),
  });

  r.post('/requests/:id/feedback', async (req, res) => {
    const { member, org: signedOrg } = await mustSignIn(req);
    const org = employerOnly(signedOrg);
    const body = reportBody.parse(req.body);
    const request = await store.get('requests', req.params.id);
    if (!request || request.employerId !== org.id) throw notFound();
    if (!request.credentialId) throw new HttpError(409, { error: 'no_card' });
    const next = await store.update('credentials', request.credentialId, (c) => {
      if (stateOfCard(c) !== 'valid') throw new HttpError(409, { error: 'card_not_valid' });
      const reports = c.reports ?? [];
      const problem = reportProblem(reports, body);
      if (problem) throw new HttpError(409, { error: problem });
      return { ...c, reports: [...reports, { ...body, at: Date.now(), by: member.id }] };
    });
    if (!next) throw notFound();
    res.status(201).json({ flagged: flagged(next.reports ?? [], next.reviewed?.seen) });
  });

  const keepBody = z.object({ note: z.string().trim().min(3).max(300) });

  // The signing agency read the reports and keeps the card. Withdrawing it instead uses the revoke route.
  r.post('/credentials/:id/feedback/keep', async (req, res) => {
    const { member, org } = await mustSignIn(req);
    const { note } = keepBody.parse(req.body);
    const next = await store.update('credentials', req.params.id, (c) => {
      if (c.orgId !== org.id) throw notFound();
      const reports = c.reports ?? [];
      if (stateOfCard(c) !== 'valid' || !flagged(reports, c.reviewed?.seen)) throw new HttpError(409, { error: 'not_flagged' });
      return { ...c, reviewed: { seen: reports.length, note, at: Date.now(), by: member.id } };
    });
    if (!next) throw notFound();
    res.json({ ok: true });
  });

  r.get('/credentials/:id/qr.svg', async (req, res) => {
    if (!(await store.get('credentials', req.params.id))) throw notFound();
    const svg = await QRCode.toString(`${origin(req)}/c/${req.params.id}`, { type: 'svg', margin: 1, color: { dark: '#14181c' } });
    res.type('image/svg+xml').send(svg);
  });

  r.use(() => {
    throw notFound();
  });

  return r;
}

// Local runs serve media only through links the API signed; hosted runs use Supabase's signed links.
export function mediaRoutes(): Router {
  const r = Router();
  r.get('/{*path}', async (req: Request<{ path: string[] }>, res) => {
    const segments = req.params.path;
    if (hosted || segments.some((s) => s === '..' || s === '' || s.includes('\\') || s.includes('/'))) throw notFound();
    const path = segments.join('/');
    if (!localLinkValid(path, Number(req.query.e), String(req.query.s ?? ''), Date.now())) throw notFound();
    res.sendFile(join(MEDIA_DIR, ...segments), { dotfiles: 'allow' });
  });
  return r;
}

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  // Errors from Express and its body parsers carry the status they intend.
  const status = err instanceof Error && 'status' in err && typeof err.status === 'number' ? err.status : 500;
  if (err instanceof HttpError) {
    res.status(err.status).json(err.body);
  } else if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'invalid_request', issues: err.issues.map((i) => i.path.join('.')) });
  } else if (err instanceof StoreBusy) {
    res.status(503).json({ error: 'busy' });
  } else if (status >= 400 && status < 500) {
    res.status(status).json({ error: status === 413 ? 'too_large' : status === 404 ? 'not_found' : 'invalid_request' });
  } else {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  }
}
