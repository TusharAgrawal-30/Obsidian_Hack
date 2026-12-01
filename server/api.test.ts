// Runs the real server against a throwaway local data folder, with real videos made by ffmpeg.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'hunarpass-test-'));
process.env.HUNARPASS_DATA_DIR = data;
for (const name of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ELEVENLABS_API_KEY', 'VERCEL', 'SIGNING_KEY_PEM', 'AUTH_SECRET']) {
  delete process.env[name];
}

const { app } = await import('./app.ts');
const { localStore: store, newId } = await import('./store.ts');
const { hashPassword } = await import('./domain/auth.ts');

const PASSWORD = 'test-password-1';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
let server: Server;
let base: string;
let liveVideo: Buffer;
let fileVideo: Buffer;

function makeVideo(source: string): Buffer {
  const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
  const out = join(data, `${source}.webm`);
  execFileSync(ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i', `${source}=size=320x240:rate=5`, '-f', 'lavfi', '-i', 'sine=frequency=300',
    '-t', '40', '-c:v', 'libvpx', '-b:v', '200k', '-deadline', 'realtime', '-c:a', 'libopus', out,
  ]);
  return readFileSync(out);
}

async function account(email: string, org: string): Promise<void> {
  const orgId = newId('o');
  await store.put('organisations', { id: orgId, name: org, kind: 'agency', createdAt: Date.now() });
  await store.put('members', {
    id: newId('m'), orgId, email, name: 'Test Assessor', role: 'Assessor', passwordHash: hashPassword(PASSWORD), createdAt: Date.now(),
  });
}

before(async () => {
  await account('a@test.test', 'Agency A');
  await account('b@test.test', 'Agency B');
  await account('locked@test.test', 'Agency C');
  liveVideo = makeVideo('testsrc2');
  fileVideo = makeVideo('mandelbrot');
  server = app.listen(0);
  await new Promise((done) => server.once('listening', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  rmSync(data, { recursive: true, force: true });
});

type Reply = { status: number; body: any; headers: Headers };

async function call(method: string, path: string, cookie: string | null, body?: unknown, type = 'application/json'): Promise<Reply> {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { ...(cookie && { cookie }), ...(body !== undefined && { 'content-type': type }) },
    body: body === undefined ? undefined : raw ? new Uint8Array(body) : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  const json = res.headers.get('content-type')?.includes('json');
  return { status: res.status, body: json ? JSON.parse(text) : text, headers: res.headers };
}

async function signIn(email: string): Promise<string> {
  const res = await call('POST', '/login', null, { email, password: PASSWORD });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

async function newSession(cookie: string, workerName = 'Imran Shaikh', consent = false): Promise<string> {
  const res = await call('POST', '/sessions', cookie, { workerName, batch: 'B-1', rubricId: 'wire-joint', consent, idSeen: 'voter_id' });
  assert.equal(res.status, 201);
  return res.body.id;
}

const photo = (id: string, cookie: string | null) => call('PUT', `/sessions/${id}/photo`, cookie, JPEG, 'image/jpeg');
const piece = (id: string, index: number, body: Buffer) => call('PUT', `/sessions/${id}/chunks/${index}`, null, body, 'application/octet-stream');

// Moves a recording into the past, standing in for the time a real take needs.
async function backdate(id: string, ms: number): Promise<void> {
  await store.update('sessions', id, (s) => {
    const rec = s.recording!;
    return {
      ...s,
      startedAt: s.startedAt! - ms,
      recording: { ...rec, startedAt: rec.startedAt - ms, challengeShownAt: rec.challengeShownAt && rec.challengeShownAt - ms },
    };
  });
}

async function uploadFile(id: string, video: Buffer): Promise<void> {
  const target = await call('POST', `/sessions/${id}/upload`, null, { contentType: 'video/webm', size: video.length });
  assert.equal(target.status, 200);
  assert.equal((await call('PUT', `/sessions/${id}/file`, null, video, 'video/webm')).status, 204);
}

function reviewFor(assessment: any) {
  const marks = Object.fromEntries(assessment.rubric.steps.map((s: { id: string }, i: number) => [s.id, { mark: 'done', at: i }]));
  const at = assessment.live.challengeAtS;
  return {
    marks,
    challenge: at === null ? null : { mark: 'done', at },
    samePerson: 'yes',
    faceNote: null,
    publicSteps: ['isolate'],
  };
}

const faceScores = { scores: { startVsPhoto: 0.9, endVsPhoto: 0.9, startVsEnd: 0.9 }, embedding: null };

test('replies carry security headers and API errors are JSON', async () => {
  const res = await call('GET', '/setup', null);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(res.headers.get('content-security-policy')!, /default-src 'self'/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await call('GET', '/nothing-here', null)).body, { error: 'not_found' });
  assert.equal((await call('POST', '/login', null, '{"email":')).status, 400);
  assert.equal((await call('GET', '/sessions/__proto__', null)).status, 404);
  assert.equal((await call('GET', '/me', 'hp_auth=%E0%A4%A')).status, 401);
});

test('ten wrong passwords lock the account, even when sent at once', async () => {
  const guesses = await Promise.all(
    Array.from({ length: 25 }, () => call('POST', '/login', null, { email: 'locked@test.test', password: 'wrong' })),
  );
  assert.equal(guesses.filter((g) => g.status === 401).length, 10);
  assert.equal(guesses.filter((g) => g.status === 429).length, 15);
  assert.equal((await call('POST', '/login', null, { email: 'locked@test.test', password: PASSWORD })).status, 429);
});

test('a live recording becomes a signed card that only its agency can withdraw', async () => {
  const a = await signIn('a@test.test');
  const b = await signIn('b@test.test');
  const id = await newSession(a);

  assert.equal((await call('POST', `/sessions/${id}/recording`, null, { contentType: 'video/webm' })).body.error, 'no_photo');
  assert.equal((await photo(id, null)).status, 401);
  assert.equal((await photo(id, b)).status, 403);
  assert.equal((await photo(id, a)).status, 204);
  assert.equal((await call('POST', `/sessions/${id}/recording`, null, { contentType: 'video/webm' })).status, 201);
  assert.equal((await photo(id, a)).body.error, 'already_recording');

  const atS = (await store.get('sessions', id))!.recording!.challenge.atS;
  await backdate(id, atS * 1000 + 200);
  const size = Math.ceil(liveVideo.length / 6);
  const parts = Array.from({ length: 6 }, (_, i) => liveVideo.subarray(i * size, (i + 1) * size));
  // The phone asks for the instruction while pieces are still uploading; neither write may lose the other.
  const [first, shown] = await Promise.all([piece(id, 0, parts[0]!), call('GET', `/sessions/${id}/challenge`, null)]);
  assert.equal(first.status, 204);
  assert.ok(shown.body.text);
  await backdate(id, 45_000);
  assert.equal((await piece(id, 3, parts[3]!)).body.expected, 1);
  for (let i = 1; i < parts.length; i++) assert.equal((await piece(id, i, parts[i]!)).status, 204);

  const done = await call('POST', `/sessions/${id}/process`, null, {});
  assert.equal(done.status, 201, JSON.stringify(done.body));
  const assessmentId: string = done.body.assessmentId;
  assert.equal((await call('POST', `/sessions/${id}/process`, null, {})).body.assessmentId, assessmentId);

  assert.equal((await call('GET', `/assessments/${assessmentId}`, null)).status, 401);
  assert.equal((await call('GET', `/assessments/${assessmentId}`, b)).status, 404);
  const seen = (await call('GET', `/assessments/${assessmentId}`, a)).body;
  assert.equal(seen.live.status, 'live', JSON.stringify(seen.live));
  assert.ok(seen.faceStart.length > 0 && seen.faceEnd.length > 0);
  assert.equal((await fetch(base + seen.photo)).status, 200);
  assert.equal((await fetch(base + seen.photo.replace(/s=[^&]+/, 's=forged'))).status, 404);

  const review = reviewFor(seen);
  const sign = (body: unknown) => call('POST', `/assessments/${assessmentId}/review`, a, body);
  assert.equal((await sign(review)).body.error, 'face_not_checked');
  assert.equal((await call('POST', `/assessments/${assessmentId}/face`, a, faceScores)).status, 200);
  assert.equal((await sign({ ...review, marks: { ...review.marks, lamp: { mark: 'done', at: 500 } } })).body.error, 'time_out_of_range');
  assert.equal((await sign({ ...review, samePerson: 'no' })).body.error, 'face_note_needed');
  for (const step of ['isolate', 'lamp']) {
    assert.equal((await call('PUT', `/assessments/${assessmentId}/public/${step}`, a, JPEG, 'image/jpeg')).status, 204);
  }

  const twice = await Promise.all([sign(review), sign(review)]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
  const cardId: string = twice.find((r) => r.status === 200)!.body.credentialId;
  assert.equal((await store.find('credentials', 'orgId', (await store.get('sessions', id))!.orgId)).length, 1);

  const card = (await call('GET', `/credentials/${cardId}`, null)).body;
  assert.equal(card.status, 'valid');
  assert.equal(card.card.worker, 'Imran S');
  assert.equal(card.card.live, 'live');
  assert.equal(card.video, null);
  assert.deepEqual(Object.keys(card.evidence), ['isolate']);
  assert.ok(!existsSync(join(data, 'media', assessmentId, 'public', 'lamp.jpg')));

  const reason = { reason: 'Issued in a test' };
  assert.equal((await call('POST', `/credentials/${cardId}/revoke`, b, reason)).status, 404);
  assert.equal((await call('POST', `/credentials/${cardId}/revoke`, a, reason)).status, 200);
  assert.equal((await call('POST', `/credentials/${cardId}/revoke`, a, reason)).status, 409);
  const after = (await call('GET', `/credentials/${cardId}`, null)).body;
  assert.equal(after.status, 'revoked');
  assert.deepEqual(after.evidence, {});

  await store.update('credentials', cardId, (c) => ({ ...c, payload: { ...c.payload, worker: 'Someone E' } }));
  assert.equal((await call('GET', `/credentials/${cardId}`, null)).body.status, 'invalid_signature');
});

test('a take started before the code expired can still be finished', async () => {
  const a = await signIn('a@test.test');
  const late = await newSession(a);
  await store.update('sessions', late, (s) => ({ ...s, issuedAt: s.issuedAt - 11 * 60_000 }));
  assert.equal((await photo(late, a)).body.error, 'code_expired');

  const id = await newSession(a);
  await photo(id, a);
  await call('POST', `/sessions/${id}/recording`, null, { contentType: 'video/webm' });
  await store.update('sessions', id, (s) => ({ ...s, issuedAt: s.issuedAt - 11 * 60_000 }));
  assert.equal((await piece(id, 0, Buffer.from('abc'))).status, 204);
});

test('an upload that is not a video is rejected and the session can be retried', async () => {
  const a = await signIn('a@test.test');
  const id = await newSession(a, 'File Worker', true);
  await photo(id, a);
  // A playlist pointing at a local file, dressed up as a video.
  await uploadFile(id, Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n'));
  const bad = await call('POST', `/sessions/${id}/process`, null, {});
  assert.equal(bad.status, 422, JSON.stringify(bad.body));
  assert.equal(bad.body.error, 'unreadable_video');

  await uploadFile(id, fileVideo);
  const good = await call('POST', `/sessions/${id}/process`, null, {});
  assert.equal(good.status, 201, JSON.stringify(good.body));
  const seen = (await call('GET', `/assessments/${good.body.assessmentId}`, a)).body;
  assert.equal(seen.live.status, 'file');

  const again = await newSession(a);
  await photo(again, a);
  await uploadFile(again, fileVideo);
  assert.equal((await call('POST', `/sessions/${again}/process`, null, {})).body.error, 'duplicate');
});

test('photos from abandoned sessions are removed', async () => {
  const a = await signIn('a@test.test');
  const id = await newSession(a);
  await photo(id, a);
  const stored = join(data, 'media', 'sessions', id, 'photo.jpg');
  assert.ok(existsSync(stored));
  await store.update('sessions', id, (s) => ({ ...s, issuedAt: s.issuedAt - 25 * 60 * 60_000 }));
  await newSession(a);
  assert.ok(!existsSync(stored));
  assert.equal((await store.get('sessions', id))!.hasPhoto, false);
});
