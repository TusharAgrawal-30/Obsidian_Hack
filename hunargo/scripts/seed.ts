// Fills .data with a believable neighbourhood: workers around one point, months of past jobs with
// signed receipts, and a few customers, one of whom leaves workers unpaid. Replaces any existing data.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, MEDIA_DIR, type Customer, type DemoPassCard, type Docs, type Job, type StoredReceipt, type Worker } from '../server/store.ts';
import { privateKey } from '../server/keys.ts';
import { issues } from '../server/catalog.ts';
import { hashPassword } from '../server/domain/auth.ts';
import { displayName } from '../server/domain/credential.ts';
import { coarse, type Point } from '../server/domain/geo.ts';
import { maskPhone } from '../server/domain/job.ts';
import { signReceipt, type ReceiptPayload } from '../server/domain/receipt.ts';
import { signPayload } from '../server/domain/credential.ts';
import type { Mark, XrayRecord } from '../server/domain/setu.ts';
import { demoIssuerKey, type PassCard } from '../server/passcard.ts';
import { rubricFor, rubrics } from '../server/setu.ts';
import { createHash, createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';

// In the combined project the seeded cards are real HunarPass cards: signed with HunarPass's own key and
// copied into its store by ../scripts/hunar-seed.ts. Alone, HunarGo's demo issuer signs them.
const CARD_ISSUER = process.env.SETU_CARD_ISSUER?.replace(/\/+$/, '') || 'demo';
const cardKey = () => (process.env.SETU_CARD_KEY ? createPrivateKey(readFileSync(process.env.SETU_CARD_KEY, 'utf8')) : demoIssuerKey());

// Kothrud, Pune. Change CENTER to rehearse somewhere else.
export const CENTER: Point = { lat: 18.5074, lng: 73.8077 };
const PIN = '1234';
const DAY = 24 * 60 * 60 * 1000;

// Deterministic, so every rehearsal starts from the same neighbourhood.
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
const near = (p: Point, km: number): Point => {
  const r = km * Math.sqrt(rand());
  const a = rand() * 2 * Math.PI;
  return { lat: p.lat + (r / 111) * Math.cos(a), lng: p.lng + (r / (111 * Math.cos((p.lat * Math.PI) / 180))) * Math.sin(a) };
};
const id = (prefix: string, n: number) => `${prefix}_seed${String(n).padStart(6, '0')}`;

// pass: a HunarPass card issued `daysAgo`. story: how the field record treats it (see setu.ts).
type Pass = { rubricId: string; daysAgo: number; story: 'live' | 'new' | 'came_back' | 'faded' };
type Spec = {
  name: string;
  phone: string;
  trades: string[];
  upi: string;
  dKm: number;
  pass: Pass | null;
  history: number;
  online: boolean;
  // No card yet, but these many recent clean X-ray jobs towards a referral.
  fieldProofs?: number;
};

const WORKERS: Spec[] = [
  { name: 'Ramesh Kumar', phone: '9800000001', trades: ['electrician', 'appliance'], upi: 'ramesh.k@okaxis', dKm: 1.0, pass: { rubricId: 'wire-joint', daysAgo: 240, story: 'live' }, history: 112, online: true },
  { name: 'Salim Shaikh', phone: '9800000002', trades: ['plumber'], upi: 'salim.s@oksbi', dKm: 0.8, pass: { rubricId: 'pipe-joint', daysAgo: 45, story: 'new' }, history: 64, online: true },
  { name: 'Suresh Patil', phone: '9800000003', trades: ['plumber'], upi: 'suresh.p@ybl', dKm: 1.4, pass: { rubricId: 'pipe-joint', daysAgo: 200, story: 'came_back' }, history: 21, online: true },
  { name: 'Anita Pawar', phone: '9800000004', trades: ['electrician'], upi: 'anita.p@okicici', dKm: 1.7, pass: { rubricId: 'wire-joint', daysAgo: 420, story: 'faded' }, history: 38, online: true },
  { name: 'Imran Qureshi', phone: '9800000005', trades: ['carpenter'], upi: 'imran.q@okaxis', dKm: 1.2, pass: null, history: 45, online: true },
  { name: 'Vijay Jadhav', phone: '9800000006', trades: ['painter'], upi: 'vijay.j@ybl', dKm: 2.6, pass: null, history: 17, online: false },
  { name: 'Deepak Yadav', phone: '9800000007', trades: ['plumber', 'appliance'], upi: 'deepak.y@paytm', dKm: 3.2, pass: null, history: 4, online: true },
  { name: 'Mohan Shinde', phone: '9800000008', trades: ['electrician'], upi: 'mohan.s@oksbi', dKm: 1.5, pass: null, history: 2, online: true, fieldProofs: 2 },
  { name: 'Farhan Ansari', phone: '9800000009', trades: ['appliance'], upi: 'farhan.a@okhdfcbank', dKm: 0.6, pass: null, history: 29, online: true },
  { name: 'Lakshmi Kamble', phone: '9800000010', trades: ['carpenter', 'painter'], upi: 'lakshmi.k@ybl', dKm: 2.1, pass: null, history: 12, online: true },
];

const CUSTOMERS = [
  { name: 'Priya Deshmukh', phone: '9900000001', payer: 'good' },
  { name: 'Arjun Mehta', phone: '9900000002', payer: 'good' },
  { name: 'Kavita Joshi', phone: '9900000003', payer: 'good' },
  { name: 'Sai Builders', phone: '9900000004', payer: 'bad' },
  { name: 'Neha Kulkarni', phone: '9900000005', payer: 'good' },
] as const;

export type SeedDb = { [K in keyof Docs]: Record<string, Docs[K]> };

// HunarPass's full rubric steps, as printed on its cards (hunarpass/rubrics/*.json).
const PASS_STEPS: Record<string, { trade: string; steps: [string, string][] }> = {
  'wire-joint': {
    trade: 'Electrician',
    steps: [
      ['isolate', 'Shows the battery is disconnected before touching the wires'],
      ['strip', 'Strips about 2 cm of insulation from each wire without cutting strands'],
      ['twist', 'Twists the bare ends together tightly'],
      ['insulate', 'Covers all bare copper with insulating tape'],
      ['pull', 'Pull test: the joint holds the weight for 5 seconds on camera'],
      ['lamp', 'Continuity test: the lamp lights through the joint for 5 seconds on camera'],
    ],
  },
  'pipe-joint': {
    trade: 'Plumber',
    steps: [
      ['inspect', 'Shows that both pipe threads are clean and undamaged'],
      ['tape', 'Wraps thread tape clockwise, 4 to 6 turns, on each outside thread'],
      ['tighten', 'Screws both pipes into the coupler by hand, then tightens them with a pipe wrench'],
      ['fill', 'Closes one end with the cap and fills the pipe with water'],
      ['pressure', 'Pressure test: pumps to the gauge mark and the needle stays still for 30 seconds on camera'],
      ['dry', 'Leak test: wipes the joint and holds a dry tissue to it for 10 seconds on camera; the tissue stays dry'],
    ],
  },
};

// A card in HunarPass's own signed format (CredentialPayload v2), from the demo stand-in issuer.
function demoCard(cardId: string, worker: string, rubricId: string, issuedAt: number): DemoPassCard {
  const r = rubrics.get(rubricId)!;
  const spec = PASS_STEPS[rubricId]!;
  let t = 4;
  const payload: PassCard = {
    v: 2,
    id: cardId,
    assessmentId: `a_${cardId.slice(2)}`,
    worker: displayName(worker),
    trade: spec.trade,
    task: r.task,
    batch: 'Kothrud pilot',
    outcome: 'pass',
    steps: spec.steps.map(([id, label]) => ({ id, label, mark: 'done', at: (t += 9 + Math.floor(rand() * 20)) })),
    codeCheck: 'heard',
    source: 'camera',
    live: 'live',
    challenge: null,
    face: 'witness_confirmed',
    idSeen: 'aadhaar',
    witness: { name: 'Kavita Rao', role: 'Assessor, ITI Aundh' },
    videoSha256: createHash('sha256').update(cardId).digest('hex'),
    rubricId,
    issuedAt: new Date(issuedAt).toISOString(),
  };
  const signature = signPayload(payload as unknown as Parameters<typeof signPayload>[0], cardKey());
  return { id: cardId, payload, signature, revoked: null, createdAt: issuedAt };
}

// Photos of the rubric steps on a real job. Seeded jobs keep only the hashes; their photos are not on disk.
function xrayFor(issueId: string, jobId: string, sloppy: boolean): XrayRecord | null {
  const r = rubricFor(issueId);
  if (!r) return null;
  return {
    rubricId: r.id,
    steps: r.steps.map((s) => {
      const mark: Mark = sloppy && s.id === 'insulate' ? 'not_done' : rand() < 0.88 ? 'done' : 'cant_tell';
      return { id: s.id, sha256: createHash('sha256').update(`${jobId}:${s.id}`).digest('hex'), mark, by: 'ai' as const };
    }),
  };
}

export function seedDb(now = Date.now()): SeedDb {
  seed = 42;
  const db: SeedDb = { workers: {}, customers: {}, jobs: {}, receipts: {}, reports: {}, passcards: {}, referrals: {} };
  const customers: Customer[] = CUSTOMERS.map((c, i) => ({ id: id('c', i), name: c.name, phone: c.phone, createdAt: now - 400 * DAY }));
  for (const c of customers) db.customers[c.id] = c;

  let jobN = 0;
  WORKERS.forEach((spec, wi) => {
    const home = near(CENTER, spec.dKm);
    const w: Worker = {
      id: id('w', wi),
      name: spec.name,
      phone: spec.phone,
      pinHash: hashPassword(PIN),
      trades: spec.trades,
      upi: spec.upi,
      at: home,
      online: spec.online,
      seenAt: now,
      verified: null,
      rating: { sum: 0, count: 0 },
      createdAt: now - (200 + wi * 30) * DAY,
    };
    if (spec.pass) {
      const cardId = `c_demo${String(wi).padStart(2, '0')}${spec.name.split(' ')[0]!.toLowerCase()}`;
      const issuedAt = now - spec.pass.daysAgo * DAY;
      const card = demoCard(cardId, spec.name, spec.pass.rubricId, issuedAt);
      db.passcards[cardId] = card;
      const r = rubrics.get(spec.pass.rubricId)!;
      w.cards = [
        {
          credentialId: cardId,
          rubricId: r.id,
          trade: r.trade,
          task: r.task,
          cardName: card.payload.worker,
          issuedAt,
          issuer: CARD_ISSUER,
          keyFingerprint: '',
          linkedAt: issuedAt + 3 * DAY,
          checkedAt: now,
          revoked: null,
        },
      ];
      w.verified = { by: 'HunarPass', trade: r.trade, cardUrl: `/p/${cardId}` };
    }
    const story = spec.pass?.story;
    const passRubric = spec.pass?.rubricId ?? null;
    let cameBackLeft = story === 'came_back' ? 3 : 0;
    const jobIssues = [...issues.values()].filter((i) => spec.trades.includes(i.trade) && !i.id.startsWith('other'));
    for (let k = 0; k < spec.history; k++) {
      const n = jobN++;
      // A field-proof worker's few jobs are all on the rubric's open (ungated) issues.
      const proofIssues = jobIssues.filter((i) => rubricFor(i.id) && !rubricFor(i.id)!.gated.includes(i.id));
      const issue = spec.fieldProofs && k < spec.fieldProofs ? proofIssues[k % proofIssues.length]! : pick(jobIssues);
      // Field-proof jobs are recent; came-back stories put the callbacks last.
      // Came-back stories: the three callbacks are the latest rubric jobs, and every earlier one settled
      // long before, so nothing breaks the run of three (HunarPass's review rule).
      const backStory = story === 'came_back' && rubricFor(issue.id)?.id === passRubric;
      const when = spec.fieldProofs
        ? now - (5 + k * 6) * DAY
        : backStory && cameBackLeft > 0
          ? now - (4 + cameBackLeft * 3) * DAY
          : backStory
            ? now - Math.floor((70 + rand() * 80) * DAY)
            : now - Math.floor(rand() * 180 * DAY) - DAY;
      const ci = Math.floor(rand() * customers.length);
      const customer = customers[ci]!;
      const bad = CUSTOMERS[ci]!.payer === 'bad';
      // Most of a worker's jobs are near home, some near the demo street.
      const at = near(rand() < 0.35 ? CENTER : home, 1.2);
      const amount = Math.round((issue.min + rand() * (issue.max - issue.min)) / 10) * 10;
      const stars = rand() < 0.75 ? 5 : rand() < 0.8 ? 4 : 3;
      // Setu: rubric jobs are photographed step by step. A faded card's worker never did this on HunarGo.
      const rubric = rubricFor(issue.id);
      const xrayed = rubric !== null && story !== 'faded' && (spec.fieldProofs !== undefined || rubric.id === passRubric) && now - when <= 150 * DAY;
      const booked = xrayed || rand() < 0.4;
      const cameBack = xrayed && story === 'came_back' && cameBackLeft > 0 && rubric!.id === passRubric;
      if (cameBack) cameBackLeft--;
      const drawn = xrayed ? xrayFor(issue.id, id('j', n), cameBack) : null;
      // A new card has not been proven on a job yet (pulse: test_only). Drawn anyway, so the random
      // sequence, and every other worker's seeded history, stays the same.
      const xray = story === 'new' ? null : drawn;
      const paidLater = bad ? rand() < 0.7 : rand() < 0.1;
      const payload: ReceiptPayload = {
        v: 1,
        id: id('r', n),
        jobId: id('j', n),
        kind: booked ? 'booked' : 'walk_in',
        worker: { id: w.id, name: displayName(w.name) },
        customer: `${displayName(customer.name)} · ${maskPhone(customer.phone)}`,
        trade: issue.trade,
        issueId: issue.id,
        work: issue.en,
        amount,
        currency: 'INR',
        payment: paidLater ? 'later' : 'now',
        method: paidLater ? null : rand() < 0.7 ? 'upi' : 'cash',
        area: coarse(at),
        witness: booked || rand() < 0.6 ? 'on_site' : 'confirmed',
        distanceM: booked ? null : Math.floor(rand() * 60),
        stars,
        afterPhotoSha256: null,
        guaranteeUntil: booked ? new Date(when + 30 * DAY).toISOString() : null,
        issuedAt: new Date(when).toISOString(),
        ...(xray && { xray }),
      };
      const job: Job = {
        id: payload.jobId,
        kind: payload.kind,
        status: 'completed',
        customerId: customer.id,
        workerId: w.id,
        trade: issue.trade,
        issueId: issue.id,
        note: '',
        at,
        address: '',
        amount,
        diagnosis: null,
        dispatch: null,
        code: null,
        codeOk: booked,
        workerDevice: null,
        workerAt: at,
        problemPhoto: false,
        afterPhotoSha256: null,
        callbackOf: null,
        receiptId: payload.id,
        dispute: null,
        createdAt: when,
        updatedAt: when,
      };
      const receipt: StoredReceipt = {
        id: payload.id,
        workerId: w.id,
        customerId: customer.id,
        jobId: job.id,
        payload,
        signature: signReceipt(payload, privateKey),
        receivedAt: paidLater && !bad ? when + DAY : null,
        workerSays: bad ? 'poor' : rand() < 0.5 ? 'good' : null,
        // The customer said the problem came back; the free repeat visit itself is not seeded.
        callbackJobId: cameBack ? id('j', 90000 + n) : null,
        createdAt: when,
      };
      w.rating = { sum: w.rating.sum + stars, count: w.rating.count + 1 };
      db.jobs[job.id] = job;
      db.receipts[receipt.id] = receipt;
    }
    db.workers[w.id] = w;
  });
  return db;
}

if (import.meta.main) {
  const db = seedDb();
  rmSync(MEDIA_DIR, { recursive: true, force: true });
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, 'db.json'), JSON.stringify(db, null, 2));
  const lines = [
    `Demo point: ${CENTER.lat}, ${CENTER.lng} (Kothrud, Pune). Every worker PIN is ${PIN}.`,
    '',
    'Workers (phone, trades):',
    ...WORKERS.map(
      (w) =>
        `  ${w.phone}  ${w.name.padEnd(15)} ${w.trades.join(', ')}${w.pass ? `  [HunarPass ${w.pass.rubricId}: ${w.pass.story}]` : ''}${w.fieldProofs ? `  [${w.fieldProofs} field proofs, no card]` : ''}${w.online ? '' : '  (offline)'}`,
    ),
    '',
    'Customers (phone):',
    ...CUSTOMERS.map((c) => `  ${c.phone}  ${c.name}${c.payer === 'bad' ? '  (often leaves workers unpaid)' : ''}`),
  ];
  writeFileSync(join(DATA_DIR, 'demo-logins.txt'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  console.log(`\nSeeded ${Object.keys(db.workers).length} workers and ${Object.keys(db.receipts).length} signed receipts in ${DATA_DIR}`);
}
