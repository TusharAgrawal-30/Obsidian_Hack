// Seeds both apps for the joint demo, so every card in HunarGo is a real HunarPass card.
//
// 1. HunarGo's seed runs with HunarPass's signing key: its workers' cards are signed by HunarPass.
// 2. Those cards are copied into HunarPass's store with a matching test record, under an assessor
//    who is created here. Their card pages then verify on HunarPass, and HunarGo checks them there.
// HunarPass data that is not part of the demo is left alone; seeded records are replaced on each run.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, type Assessment, type CredentialPayload } from '../server/store.ts';
import { store } from '../server/backend.ts';
import { hosted } from '../server/backend.ts';
import { keyFromEnv } from '../server/keys.ts';
import { hashPassword } from '../server/domain/auth.ts';
import { GO_DIR, GO_URL, PASS_URL } from './hunar-config.ts';

// HunarGo's data folder, as its own store resolves it.
const GO_DATA = process.env.HUNARGO_DATA_DIR ?? join(GO_DIR, '.data');

if (hosted || keyFromEnv) {
  console.error('hunar:seed writes demo cards with a local key. Run it without Supabase or SIGNING_KEY_PEM set.');
  process.exit(1);
}

// keys.ts above created the local signing key if this is a fresh checkout.
const KEY_FILE = join(DATA_DIR, 'signing-key.pem');

console.log(`Seeding HunarGo, with cards signed by the HunarPass at ${PASS_URL}…`);
execFileSync(process.execPath, ['scripts/seed.ts'], {
  cwd: GO_DIR,
  stdio: 'inherit',
  env: { ...process.env, SETU_CARD_ISSUER: PASS_URL, SETU_CARD_KEY: KEY_FILE },
});

type SeededCard = { id: string; payload: CredentialPayload; signature: string; revoked: null; createdAt: number };
const goDb = JSON.parse(readFileSync(join(GO_DATA, 'db.json'), 'utf8')) as { passcards: Record<string, SeededCard> };
const cards = Object.values(goDb.passcards);

const now = Date.now();
const ORG = 'o_seed_iti_aundh';
const MEMBER = 'm_seed_kavita';
const EMAIL = 'kavita@iti-aundh.test';
const password = randomBytes(9).toString('base64url');

await store.put('organisations', { id: ORG, name: 'ITI Aundh', kind: 'agency', createdAt: now - 400 * 86_400_000 });
await store.put('members', {
  id: MEMBER,
  orgId: ORG,
  email: EMAIL,
  name: 'Kavita Rao',
  role: 'Assessor',
  passwordHash: hashPassword(password),
  createdAt: now - 400 * 86_400_000,
});

for (const c of cards) {
  const p = c.payload;
  // The test record behind the card. The video itself is not on this laptop; the card says what was seen.
  const assessment = {
    id: p.assessmentId,
    sessionId: `s_${p.assessmentId.slice(2)}`,
    orgId: ORG,
    assessorId: MEMBER,
    workerName: p.worker,
    batch: p.batch,
    rubricId: p.rubricId ?? 'wire-joint',
    consent: false,
    code: '0000',
    source: 'camera',
    live: { status: 'live', problems: [], challenge: null, challengeAtS: null },
    idSeen: p.idSeen ?? 'aadhaar',
    sha256: p.videoSha256,
    videoExt: 'webm',
    frameCount: 120,
    faceFrames: { start: 1, end: 118 },
    face: null,
    faceEmbedding: null,
    publicFrames: {},
    hashes: [],
    codeCheck: p.codeCheck,
    heard: null,
    reusedFrom: null,
    createdAt: c.createdAt,
    review: {
      marks: Object.fromEntries(p.steps.map((s) => [s.id, { mark: s.mark, at: s.at }])),
      outcome: 'pass',
      reviewedAt: c.createdAt,
    },
    credentialId: p.id,
  } as Assessment;
  await store.put('assessments', assessment);
  await store.put('credentials', { id: p.id, orgId: ORG, payload: p, signature: c.signature, revoked: null, createdAt: c.createdAt });
}

const goLogins = readFileSync(join(GO_DATA, 'demo-logins.txt'), 'utf8');
const lines = [
  'HunarPass + HunarGo demo',
  '',
  `HunarPass  ${PASS_URL}`,
  `  Assessor: Kavita Rao, ITI Aundh`,
  `  Email:    ${EMAIL}`,
  `  Password: ${password}   (new on every seed)`,
  '',
  `  Cards issued (each one also linked in HunarGo):`,
  ...cards.map((c) => `    ${PASS_URL}/c/${c.id}   ${c.payload.worker.padEnd(10)} ${c.payload.task}`),
  '',
  `HunarGo    ${GO_URL}`,
  ...goLogins.split('\n').map((l) => (l ? `  ${l}` : l)),
];
writeFileSync(join(DATA_DIR, 'hunar-logins.txt'), lines.join('\n'));
console.log(`\n${lines.join('\n')}`);
console.log(`Saved to ${join(DATA_DIR, 'hunar-logins.txt')}`);
