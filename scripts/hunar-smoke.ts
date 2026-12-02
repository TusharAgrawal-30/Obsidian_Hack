// End-to-end smoke test of HunarPass + HunarGo together, through their real HTTP APIs.
//
//   npm run hunar:smoke
//
// Starts both apps on spare ports with throwaway data (the demo's .data folders are not touched), seeds them,
// then walks every link between the two apps, including the ways trust is meant to break. Needs both web
// builds (npm run hunar:build). Takes about a minute: one step records a short test video with ffmpeg.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GO_DIR, ROOT } from './hunar-config.ts';

const PASS_PORT = Number(process.env.SMOKE_PASS_PORT ?? 18787);
const GO_PORT = Number(process.env.SMOKE_GO_PORT ?? 18790);
const PASS = `http://localhost:${PASS_PORT}`;
const GO = `http://localhost:${GO_PORT}`;
const TMP = mkdtempSync(join(tmpdir(), 'hunar-smoke-'));
const PASS_DATA = join(TMP, 'pass');
const GO_DATA = join(TMP, 'go');
const keep = process.argv.includes('--keep');

// ----- reporting -----

let failed = 0;
let passed = 0;
function check(what: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? '✓' : '✗'} ${what}${ok || detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`);
}
const section = (name: string) => console.log(`\n${name}`);

// ----- HTTP with a cookie jar per person -----

type Answer = { status: number; body: any; text: string };
// Each person in the test is a separate phone: their own cookies and their own browser name, so the monitor
// counts them as separate devices (Node's own fetch name would be counted as server-to-server traffic).
let people = 0;
function client(base: string) {
  const jar = new Map<string, string>();
  const ua = `Mozilla/5.0 (hunar-smoke phone ${++people})`;
  return async (method: string, path: string, body?: unknown, type = 'application/json'): Promise<Answer> => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(`${base}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        'user-agent': ua,
        ...(jar.size && { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }),
        ...(body !== undefined && { 'content-type': type }),
      },
      body: body === undefined ? undefined : raw ? new Uint8Array(body as Buffer) : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const pair = c.split(';')[0]!;
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed, text };
  };
}
const anon = (base: string) => client(base);

// ----- servers -----

const children: ChildProcess[] = [];
const env = {
  ...process.env,
  PASS_PORT: String(PASS_PORT),
  GO_PORT: String(GO_PORT),
  HUNARPASS_DATA_DIR: PASS_DATA,
  HUNARGO_DATA_DIR: GO_DATA,
  // The smoke test checks the bridge, not the AI or speech services.
  GEMINI_API_KEY: '',
  ELEVENLABS_API_KEY: '',
  SUPABASE_URL: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  SIGNING_KEY_PEM: '',
  PUBLIC_BASE_URL: '',
  MONITOR_SALT: 'smoke-test-salt',
};

function start(name: string, cwd: string, extra: Record<string, string>): ChildProcess {
  const child = spawn(process.execPath, ['server/main.ts'], { cwd, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout!.on('data', (c: Buffer) => (log += c));
  child.stderr!.on('data', (c: Buffer) => (log += c));
  child.on('exit', (code) => {
    if (code && !stopping) console.log(`\n${name} exited (${code}):\n${log}`);
  });
  children.push(child);
  return child;
}
let stopping = false;
const startPass = () => start('HunarPass', ROOT, { PORT: String(PASS_PORT), HUNARGO_URL: GO, HUNARGO_PUBLIC_URL: GO });
const startGo = () => start('HunarGo', GO_DIR, { PORT: String(GO_PORT), HUNARPASS_URL: PASS, HUNARPASS_PUBLIC_URL: PASS });

async function ready(base: string) {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/setup`)).ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function finish(): never {
  stopping = true;
  for (const c of children) c.kill();
  if (!keep) rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${failed ? '✗' : '✓'} ${passed} passed, ${failed} failed${keep ? `   (data kept in ${TMP})` : ''}`);
  process.exit(failed ? 1 : 0);
}
process.on('SIGINT', finish);

// Edits a stored JSON database the way the tamper demos do: change one field, leave the signature.
function editDb(file: string, change: (db: any) => void) {
  const db = JSON.parse(readFileSync(file, 'utf8'));
  change(db);
  writeFileSync(file, JSON.stringify(db, null, 2));
}

const jpeg = (label: string, size = 600) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`${label}:${Date.now()}:${Math.random()}`.padEnd(size, '.')), Buffer.from([0xff, 0xd9])]);

const AT = { lat: 18.5074, lng: 73.8077 };

try {
  // ===== 1. seed and start =====
  section('Seed and start');
  execFileSync(process.execPath, ['scripts/hunar-seed.ts'], { cwd: ROOT, env, stdio: 'pipe' });
  const logins = readFileSync(join(PASS_DATA, 'hunar-logins.txt'), 'utf8');
  const password = /Password: (\S+)/.exec(logins)?.[1] ?? '';
  check('joint seed wrote logins for both apps', password.length > 6 && logins.includes('9800000001'));
  let pass = startPass();
  let go = startGo();
  check('HunarPass starts', await ready(PASS));
  check('HunarGo starts', await ready(GO));

  const p = anon(PASS);
  const g = anon(GO);

  // ===== 2. pages and wiring =====
  section('Pages and wiring');
  for (const [base, path] of [
    [GO, '/'],
    [GO, '/w'],
    [GO, '/p/c_demo00ramesh'],
    [PASS, '/'],
    [PASS, '/c/c_demo00ramesh'],
    [PASS, '/g/f_whatever1'],
  ] as const) {
    const res = await fetch(`${base}${path}`);
    const html = await res.text();
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    const jsRes = script ? await fetch(`${base}${script}`) : null;
    const js = jsRes?.status ?? 0;
    check(`${base === GO ? 'HunarGo' : 'HunarPass'} ${path} serves the app`, res.status === 200 && js === 200, { page: res.status, js });
    if (path === '/') {
      // Phones reach the demo over slow free tunnels: bundles must go compressed and be cached for good.
      const enc = jsRes?.headers.get('content-encoding');
      const cache = jsRes?.headers.get('cache-control') ?? '';
      check(`${base === GO ? 'HunarGo' : 'HunarPass'} sends its bundle compressed and cacheable`, (enc === 'br' || enc === 'gzip') && cache.includes('immutable'), { enc, cache });
    }
  }
  const passSetu = await p('GET', '/api/setu');
  check('HunarPass knows where HunarGo is', passSetu.body?.connected === true && passSetu.body?.hunargoUrl === GO, passSetu.body);
  const goSetup = await g('GET', '/api/setup');
  check('HunarGo knows where HunarPass is', goSetup.body?.setu?.hunarpassUrl === PASS && goSetup.body?.setu?.demoIssuer === false, goSetup.body?.setu);

  // ===== 3. seeded cards, checked from both sides =====
  section('Seeded cards (HunarPass signs, HunarGo checks)');
  const expected: Record<string, string> = {
    c_demo00ramesh: 'live',
    c_demo01salim: 'test_only',
    c_demo02suresh: 'under_review',
    c_demo03anita: 'fading',
  };
  for (const [id, status] of Object.entries(expected)) {
    const card = await p('GET', `/api/credentials/${id}`);
    const pulse = await g('GET', `/api/pulse/${id}`);
    check(
      `${id}: valid on HunarPass, ${status} on HunarGo, issued by ${PASS}`,
      card.body?.status === 'valid' && pulse.body?.cardStatus === 'valid' && pulse.body?.pass?.status === status && pulse.body?.issuer === PASS,
      { pass: card.body?.status, go: pulse.body?.cardStatus, pulse: pulse.body?.pass?.status, issuer: pulse.body?.issuer },
    );
    check(`${id}: HunarGo links back to the HunarPass card page`, pulse.body?.link === `${PASS}/c/${id}`, pulse.body?.link);
  }
  const keys = await p('GET', '/api/keys');
  const ramPulse = await g('GET', '/api/pulse/c_demo00ramesh');
  check('HunarGo uses the key HunarPass publishes', ramPulse.body?.issuerKeyFingerprint === keys.body?.fingerprint, [ramPulse.body?.issuerKeyFingerprint, keys.body?.fingerprint]);

  // ===== 4. field record on the HunarPass card =====
  section('Field record (HunarGo signs, HunarPass checks)');
  for (const [id, status] of Object.entries(expected)) {
    const f = await p('GET', `/api/setu/field/${id}`);
    check(`${id}: field record valid and says ${status}`, f.body?.status === 'valid' && f.body?.field?.status === status, { status: f.body?.status, field: f.body?.field?.status });
  }
  const suresh = await p('GET', '/api/setu/field/c_demo02suresh');
  check('Suresh: HunarPass applies its own rule (3 poor in a row) and asks for review', suresh.body?.needsReview === true && suresh.body?.poorRun >= 3, suresh.body?.poorRun);
  const ramesh = await p('GET', '/api/setu/field/c_demo00ramesh');
  check('Ramesh: no review needed, jobs counted', ramesh.body?.needsReview === false && ramesh.body?.field?.proofs > 0, ramesh.body?.field?.proofs);
  check('field record links to the HunarGo pulse page', ramesh.body?.pulseUrl === `${GO}/p/c_demo00ramesh`, ramesh.body?.pulseUrl);
  const goKeys = await g('GET', '/api/keys');
  check('HunarPass uses the key HunarGo publishes', ramesh.body?.keyFingerprint === goKeys.body?.fingerprint, [ramesh.body?.keyFingerprint, goKeys.body?.fingerprint]);
  check('unknown card: 404, nothing fetched', (await p('GET', '/api/setu/field/c_nope0000')).status === 404);
  check('bad id: 404', (await p('GET', '/api/setu/field/..%2Fkeys')).status === 404);

  // ===== 5. safety gate =====
  section('Safety gate (risky jobs only for live cards)');
  const workerLogin = async (phone: string) => {
    const w = client(GO);
    const r = await w('POST', '/api/worker/login', { phone, pin: '1234' });
    return { w, ok: r.status === 200 };
  };
  const wire = async (w: ReturnType<typeof client>) => (await w('GET', '/api/worker/setu')).body?.rubrics?.find((x: any) => x.rubric.id === 'wire-joint');
  const { w: rameshW, ok: rameshIn } = await workerLogin('9800000001');
  const rw = await wire(rameshW);
  check('Ramesh signs in; his live card unlocks the gated jobs', rameshIn && rw?.pass?.usable === true && rw?.rubric?.gated?.includes('wiring_fault'), rw?.pass?.status);
  const { w: anitaW } = await workerLogin('9800000004');
  check("Anita's faded card does not unlock them", (await wire(anitaW))?.pass?.usable === false);

  const priya = client(GO);
  await priya('POST', '/api/customer/session', { name: 'Priya Deshmukh', phone: '9900000001' });
  const booking = await priya('POST', '/api/bookings', { issueId: 'wiring_fault', at: AT, address: 'Flat 4, Kothrud', diagnosis: null });
  check('a customer books "sparking or burnt wire"', booking.status === 201, booking.body);
  const ops = await g('GET', '/api/ops');
  const job = ops.body?.jobs?.find((j: any) => j.id === booking.body?.id);
  const names = new Map<string, string>(ops.body?.workers?.map((w: any) => [w.id, w.name]));
  const pinged = (job?.pinged ?? []).map((id: string) => names.get(id));
  check('only workers with a live wire-joint card are pinged (Ramesh, not Anita or Mohan)', pinged.length > 0 && pinged.every((n: string) => n === 'Ramesh K'), pinged);
  await priya('POST', `/api/jobs/${booking.body?.id}/cancel`, {});

  // ===== 6. referral: field work earns a test =====
  section('Referral (HunarGo signs, HunarPass checks, assessor starts the test)');
  const { w: mohan, ok: mohanIn } = await workerLogin('9800000008');
  const before = await wire(mohan);
  check('Mohan has no card and 2 of 3 clean jobs', mohanIn && !before?.pass && before?.referral?.clean === 2, before?.referral);
  const walkin = await mohan('POST', '/api/worker/walkin', { issueId: 'switch_board', amount: 300, at: AT });
  const steps: string[] = goSetup.body.setu.rubrics.find((r: any) => r.id === 'wire-joint').steps.map((s: any) => s.id);
  let shots = 0;
  for (const s of steps) if ((await mohan('POST', `/api/jobs/${walkin.body?.id}/xray/${s}`, jpeg(s), 'image/jpeg')).status === 200) shots++;
  check(`walk-in job with an X-ray photo for each of ${steps.length} steps`, walkin.status === 201 && shots === steps.length, { walkin: walkin.status, shots });
  const reuse = await mohan('POST', `/api/jobs/${walkin.body?.id}/xray/${steps[0]}`, readFileSync(join(GO_DATA, 'media', walkin.body.id, `xray-${steps[1]}.jpg`)), 'image/jpeg');
  check('one photo cannot prove two steps', reuse.status === 409 && reuse.body?.error === 'xray_same_photo', reuse.body);
  const neha = client(GO);
  const confirmed = await neha('POST', `/api/jobs/${walkin.body?.id}/confirm`, { name: 'Neha Kulkarni', phone: '9900000005', paid: 'now', method: 'upi', stars: 5, at: AT });
  check('the customer confirms on her own phone', confirmed.status === 200 || confirmed.status === 201, confirmed.body);
  const after = await wire(mohan);
  check('that makes 3 clean jobs: referral ready', after?.referral?.ready === true, after?.referral);
  const ref = await mohan('POST', '/api/worker/referral', { rubricId: 'wire-joint' });
  const refId: string = ref.body?.path?.split('/').pop() ?? '';
  check('HunarGo signs a referral', ref.status === 201 && refId.startsWith('f_'), ref.body);
  const refCheck = await p('GET', `/api/setu/referral/${refId}`);
  check('HunarPass checks it: valid, 3 clean jobs, Mohan S', refCheck.body?.status === 'valid' && refCheck.body?.cleanJobs >= 3 && refCheck.body?.referral?.worker?.name === 'Mohan S', {
    status: refCheck.body?.status,
    clean: refCheck.body?.cleanJobs,
  });

  const kavita = client(PASS);
  check('a stranger cannot open a session', (await kavita('POST', '/api/sessions', {})).status === 401);
  const login = await kavita('POST', '/api/login', { email: 'kavita@iti-aundh.test', password });
  check('the assessor signs in on HunarPass', login.status === 200, login.body);
  const session = await kavita('POST', '/api/sessions', {
    workerName: 'Mohan Shinde',
    batch: 'HunarGo referral',
    rubricId: refCheck.body?.referral?.rubricId,
    consent: false,
    idSeen: 'voter_id',
    requestId: null,
  });
  check('a test session opens from the referral', session.status === 201, session.body);

  // ===== 7. the test, the card, and the card back in HunarGo =====
  section('Test to card to HunarGo');
  const sid: string = session.body?.id;
  const ffmpeg = createRequire(join(ROOT, 'package.json'))('ffmpeg-static') as string;
  const take = join(TMP, 'take.webm');
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'life=size=320x240:rate=5', '-f', 'lavfi', '-i', `sine=frequency=${200 + Math.floor(Math.random() * 400)}`,
    '-t', '40', '-pix_fmt', 'yuv420p', '-c:v', 'libvpx', '-b:v', '200k', '-deadline', 'realtime', '-c:a', 'libopus', take]);
  const video = readFileSync(take);
  const steps7 = [
    await kavita('PUT', `/api/sessions/${sid}/photo`, jpeg('worker photo'), 'image/jpeg'),
    await kavita('POST', `/api/sessions/${sid}/upload`, { contentType: 'video/webm', size: video.length }),
    await kavita('PUT', `/api/sessions/${sid}/file`, video, 'video/webm'),
  ];
  const processed = await kavita('POST', `/api/sessions/${sid}/process`, {});
  const aid: string = processed.body?.assessmentId;
  check('video uploaded and processed', steps7.every((r) => r.status < 300) && processed.status === 201, [...steps7.map((r) => r.status), processed.status, processed.body]);
  await kavita('POST', `/api/assessments/${aid}/face`, { scores: { startVsPhoto: 0.9, endVsPhoto: 0.9, startVsEnd: 0.9 }, embedding: null });
  const seen = (await kavita('GET', `/api/assessments/${aid}`)).body;
  const marks = Object.fromEntries((seen?.rubric?.steps ?? []).map((s: { id: string }, i: number) => [s.id, { mark: 'done', at: i }]));
  const at = seen?.live?.challengeAtS ?? null;
  const signed = await kavita('POST', `/api/assessments/${aid}/review`, {
    marks,
    challenge: at === null ? null : { mark: 'done', at },
    samePerson: 'yes',
    faceNote: null,
    publicSteps: [],
  });
  const cardId: string = signed.body?.credentialId ?? '';
  check('the assessor signs: HunarPass issues a card', signed.status === 200 && cardId.startsWith('c_'), signed.body);

  const unlinked = await p('GET', `/api/setu/field/${cardId}`);
  check('new card page offers HunarGo, with the card filled in', unlinked.body?.linked === false && unlinked.body?.linkUrl === `${GO}/w?card=${cardId}`, unlinked.body);
  const { w: ramesh2 } = await workerLogin('9800000001');
  const wrongName = await ramesh2('POST', '/api/worker/cards', { link: cardId });
  check("Ramesh cannot add Mohan's card", wrongName.status === 403 && wrongName.body?.error === 'name_mismatch', wrongName.body);
  const linked = await mohan('POST', '/api/worker/cards', { link: `${PASS}/c/${cardId}` });
  check('Mohan adds it in HunarGo', linked.status < 300, linked.body);
  const mw = await wire(mohan);
  check('his card is usable and unlocks the gated jobs', mw?.pass?.usable === true, mw?.pass?.status);
  const nowLinked = await p('GET', `/api/setu/field/${cardId}`);
  check('the HunarPass card page now shows his field record', nowLinked.body?.linked === true && nowLinked.body?.status === 'valid' && nowLinked.body?.field?.proofs >= 3, {
    linked: nowLinked.body?.linked,
    status: nowLinked.body?.status,
    proofs: nowLinked.body?.field?.proofs,
  });
  const taken = await (await workerLogin('9800000003')).w('POST', '/api/worker/cards', { link: cardId });
  check('nobody else can add the same card', taken.status === 403 || taken.status === 409, taken.body);

  // ===== 8. when trust breaks =====
  section('When trust breaks');
  const revoke = await kavita('POST', '/api/credentials/c_demo01salim/revoke', { reason: 'Smoke test: withdrawn by the assessor' });
  check('the assessor withdraws Salim\'s card on HunarPass', revoke.status === 200, revoke.body);
  const salimPulse = await g('GET', '/api/pulse/c_demo01salim');
  check('HunarGo sees it withdrawn and closes the gate', salimPulse.body?.cardStatus === 'revoked' && salimPulse.body?.pass?.usable === false, salimPulse.body?.pass?.status);
  const { w: salim } = await workerLogin('9800000002');
  const relink = await salim('POST', '/api/worker/cards', { link: 'c_demo01salim' });
  check('and refuses to link it again', relink.status === 409 && relink.body?.error === 'card_revoked', relink.body);

  editDb(join(PASS_DATA, 'db.json'), (db) => (db.credentials.c_demo03anita.payload.worker = 'Someone E'));
  check('an edited HunarPass card fails on HunarPass', (await p('GET', '/api/credentials/c_demo03anita')).body?.status === 'invalid_signature');
  check('and HunarGo reports it changed', (await g('GET', '/api/pulse/c_demo03anita')).body?.cardStatus === 'card_changed');

  editDb(join(GO_DATA, 'db.json'), (db) => (db.referrals[refId].payload.demand.jobs30d = 999));
  check('an edited HunarGo referral is refused by HunarPass', (await p('GET', `/api/setu/referral/${refId}`)).body?.status === 'invalid_signature');
  check('an unknown referral: 404', (await p('GET', '/api/setu/referral/f_nope00000')).status === 404);

  const receipt = await g('GET', '/api/receipts/r_seed000000');
  check('a seeded HunarGo receipt verifies', receipt.body?.status === 'valid', receipt.body?.status);
  editDb(join(GO_DATA, 'db.json'), (db) => (db.receipts.r_seed000000.payload.amount += 1));
  check('one rupee more and it does not', (await g('GET', '/api/receipts/r_seed000000')).body?.status === 'invalid_signature');

  // ===== 9. the live monitor =====
  section('Live monitor (Brownie 3: counted from real requests)');
  const monitorOf = async () => (await g('GET', '/api/monitor')).body as {
    apps: { app: string; down?: true; lastMinute: { requests: number; failed: number; avgMs: number; p95Ms: number }; sinceStart: { requests: number; failed: number }; recent: { method: string; route: string; status: number; ms: number }[] }[];
    activeDevices: number;
  };
  const m0 = await monitorOf();
  const goM = (m: typeof m0) => m.apps.find((a) => a.app === 'HunarGo')!;
  const passM = (m: typeof m0) => m.apps.find((a) => a.app === 'HunarPass')!;
  check('the monitor reads both apps', m0.apps.length === 2 && m0.apps.every((a) => !a.down), m0.apps.map((a) => a.app));
  check("both apps have counted this run's traffic, failures included", goM(m0).sinceStart.requests > 20 && goM(m0).sinceStart.failed > 0 && passM(m0).sinceStart.requests > 10, {
    go: goM(m0).sinceStart,
    pass: passM(m0).sinceStart,
  });
  check('each phone in this run counts as an active device', m0.activeDevices >= 5, m0.activeDevices);
  check('device keys stay on the server', !JSON.stringify(m0).includes('deviceKeys'));
  for (let i = 0; i < 3; i++) await g('GET', '/api/metrics');
  const m1 = await monitorOf();
  check('reading the metrics is not itself counted', goM(m1).sinceStart.requests === goM(m0).sinceStart.requests, [goM(m0).sinceStart.requests, goM(m1).sinceStart.requests]);

  // A judge's five actions, from a phone the monitor has not seen yet.
  const judge = client(GO);
  const judgePass = client(PASS);
  await judge('GET', '/w');
  await judge('POST', '/api/worker/login', { phone: '9800000009', pin: '0000' });
  await judge('GET', '/api/setup');
  await judge('GET', '/api/pulse/c_demo00ramesh');
  await judgePass('GET', '/api/credentials/c_demo00ramesh');
  const m2 = await monitorOf();
  const goDelta = goM(m2).sinceStart.requests - goM(m1).sinceStart.requests;
  check('five actions: HunarGo counts its four (plus the card checks it made)', goDelta >= 4, goDelta);
  check('the wrong PIN shows as a failed request', goM(m2).sinceStart.failed - goM(m1).sinceStart.failed >= 1);
  check('and appears in the live log as POST /api/worker/login 401', goM(m2).recent.some((h) => h.method === 'POST' && h.route === '/api/worker/login' && h.status === 401));
  // Answered without waiting, inside the /api router: the log must still say /api/setup.
  check('a quick API answer is logged under its full path', goM(m2).recent.some((h) => h.route === '/api/setup') && !goM(m2).recent.some((h) => h.route === '/setup'), goM(m2).recent.slice(0, 8).map((h) => h.route));
  check("HunarPass counts the card check, and HunarGo's calls to it", passM(m2).sinceStart.requests - passM(m1).sinceStart.requests >= 2);
  check('requests per minute, error rate and response times are filled in', goM(m2).lastMinute.requests > 0 && goM(m2).lastMinute.avgMs > 0 && goM(m2).lastMinute.p95Ms > 0 && passM(m2).lastMinute.avgMs > 0);
  check("the judge's phone is one more active device", m2.activeDevices >= m1.activeDevices + 1, [m1.activeDevices, m2.activeDevices]);
  const leaked = [...goM(m2).recent, ...passM(m2).recent].filter((h) => /c_demo|98000|j_|f_[a-z0-9]/.test(h.route));
  check('ids never reach the log', leaked.length === 0, leaked.map((h) => h.route));
  const page = await fetch(`${GO}/monitor`);
  check('HunarGo /monitor serves the dashboard page', page.status === 200);
  const hop = await fetch(`${PASS}/monitor`, { redirect: 'manual' });
  check('HunarPass /monitor leads to it', hop.status === 302 && hop.headers.get('location') === `${GO}/monitor`, hop.headers.get('location'));

  // ===== 10. one app down =====
  section('One app down');
  go.kill();
  await new Promise((r) => setTimeout(r, 500));
  const down = await p('GET', '/api/setu/field/c_demo00ramesh');
  check('HunarGo down: HunarPass says so (502) instead of failing', down.status === 502 && down.body?.error === 'hunargo_unreachable', down.body);
  check('and the card itself still verifies', (await p('GET', '/api/credentials/c_demo00ramesh')).body?.status === 'valid');
  go = startGo();
  check('HunarGo comes back', await ready(GO));
  pass.kill();
  await new Promise((r) => setTimeout(r, 500));
  const offline = await g('GET', '/api/pulse/c_demo00ramesh');
  const blind = await monitorOf();
  check('HunarPass down: the monitor says so and still shows HunarGo', passM(blind)?.down === true && goM(blind).sinceStart.requests > 0, passM(blind));
  check('HunarPass down: HunarGo still answers for a linked card', offline.status === 200 && offline.body?.cardStatus !== 'valid', { status: offline.status, card: offline.body?.cardStatus });
  pass = startPass();
  check('HunarPass comes back', await ready(PASS));
  check('and the link works again', (await g('GET', '/api/pulse/c_demo00ramesh')).body?.cardStatus === 'valid');
} catch (err) {
  failed++;
  console.log(`\n✗ stopped: ${err instanceof Error ? err.stack : err}`);
}
finish();
