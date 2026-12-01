import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Point } from './domain/geo.ts';
import type { RatingSum } from './domain/rating.ts';
import type { Dispatch } from './domain/dispatch.ts';
import type { JobStatus } from './domain/job.ts';
import type { ReceiptPayload } from './domain/receipt.ts';
import type { KamaiPayload } from './domain/kamai.ts';
import type { XrayShot } from './domain/setu.ts';
import type { PassCard } from './passcard.ts';

export const DATA_DIR = process.env.HUNARGO_DATA_DIR ?? join(import.meta.dirname, '..', '.data');
const DB_FILE = join(DATA_DIR, 'db.json');

export type Worker = {
  id: string;
  name: string;
  phone: string;
  pinHash: string;
  attempts?: number[];
  trades: string[];
  upi: string | null;
  at: Point;
  online: boolean;
  seenAt: number;
  // A skill test passed on HunarPass: the starting badge. Set only from a card HunarGo has verified.
  verified: { by: 'HunarPass'; trade: string; cardUrl: string } | null;
  // HunarPass cards linked through Setu, each checked against the issuer's signature.
  cards?: LinkedCard[];
  rating: RatingSum;
  createdAt: number;
};

export type LinkedCard = {
  credentialId: string;
  rubricId: string;
  trade: string;
  task: string;
  // As printed on the card: "Ramesh K".
  cardName: string;
  issuedAt: number;
  issuer: string;
  keyFingerprint: string;
  linkedAt: number;
  checkedAt: number;
  revoked: { at: number; reason: string } | null;
};

export type Customer = {
  id: string;
  name: string;
  phone: string;
  createdAt: number;
};

export type Diagnosis = {
  source: 'ai' | 'picked';
  issueId: string;
  confidence: number | null;
  note: string;
  noteHi: string;
};

export type Job = {
  id: string;
  kind: 'walk_in' | 'booked' | 'callback';
  status: JobStatus;
  customerId: string | null;
  workerId: string | null;
  trade: string;
  issueId: string;
  note: string;
  // Where the work is. For a booking, the worker sees it only after accepting.
  at: Point | null;
  address: string;
  amount: number | null;
  diagnosis: Diagnosis | null;
  dispatch: Dispatch | null;
  code: string | null;
  codeOk: boolean;
  workerDevice: string | null;
  workerAt: Point | null;
  problemPhoto: boolean;
  afterPhotoSha256: string | null;
  callbackOf: string | null;
  receiptId: string | null;
  dispute: string | null;
  // Setu: photos of the HunarPass rubric steps, taken before the work is closed up.
  xray?: Record<string, XrayShot>;
  createdAt: number;
  updatedAt: number;
};

export type StoredReceipt = {
  id: string;
  workerId: string;
  customerId: string;
  jobId: string;
  payload: ReceiptPayload;
  signature: string;
  // Outside the signature: these change after the receipt is issued.
  receivedAt: number | null;
  workerSays: 'good' | 'poor' | null;
  callbackJobId: string | null;
  createdAt: number;
};

export type StoredReport = {
  id: string;
  workerId: string;
  payload: KamaiPayload;
  signature: string;
  createdAt: number;
};

// Cards issued by the demo stand-in for HunarPass, in HunarPass's own stored shape (see passcard.ts).
export type DemoPassCard = { id: string; payload: PassCard; signature: string; revoked: { at: number; reason: string } | null; createdAt: number };

// A signed note from HunarGo to HunarPass: this worker's field work earns them a place at the test.
export type StoredReferral = { id: string; workerId: string; payload: ReferralPayload; signature: string; createdAt: number };

export type ReferralPayload = {
  v: 1;
  id: string;
  kind: 'hunarpass_referral';
  worker: { id: string; name: string };
  rubricId: string;
  task: string;
  proofs: { receiptId: string; issueId: string; issuedAt: string; witness: string; marks: string[] }[];
  demand: { jobs30d: number; liveCardsNearby: number; radiusKm: number };
  issuedAt: string;
  expiresAt: string;
};

export type Docs = {
  workers: Worker;
  customers: Customer;
  jobs: Job;
  receipts: StoredReceipt;
  reports: StoredReport;
  passcards: DemoPassCard;
  referrals: StoredReferral;
};
export type Kind = keyof Docs;

export type Versioned<T> = T & { rev?: number };

export type Store = {
  get<K extends Kind>(kind: K, id: string): Promise<Docs[K] | null>;
  put<K extends Kind>(kind: K, doc: Docs[K]): Promise<void>;
  // Applies change to the latest copy. change may throw to abandon the write.
  update<K extends Kind>(kind: K, id: string, change: (doc: Docs[K]) => Docs[K]): Promise<Docs[K] | null>;
  find<K extends Kind>(kind: K, field: string, value: string): Promise<Docs[K][]>;
  list<K extends Kind>(kind: K): Promise<Docs[K][]>;
};

type Db = { [K in Kind]: Record<string, Docs[K]> };

const EMPTY: Db = { workers: {}, customers: {}, jobs: {}, receipts: {}, reports: {}, passcards: {}, referrals: {} };

// Read on every call so a hand-edited db.json (the tamper demo) shows up without a restart.
function load(): Db {
  if (!existsSync(DB_FILE)) return structuredClone(EMPTY);
  return { ...structuredClone(EMPTY), ...(JSON.parse(readFileSync(DB_FILE, 'utf8')) as Partial<Db>) };
}

function save(db: Db): void {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, DB_FILE);
}

export function matches(doc: object, field: string, value: string): boolean {
  return String((doc as Record<string, unknown>)[field]) === value;
}

// Read and write happen without yielding, which makes update atomic within this one process.
export const store: Store = {
  async get(kind, id) {
    const table = load()[kind];
    return Object.hasOwn(table, id) ? table[id]! : null;
  },
  async update(kind, id, change) {
    const db = load();
    const table: Record<string, Versioned<Docs[typeof kind]>> = db[kind];
    if (!Object.hasOwn(table, id)) return null;
    const current = table[id]!;
    const next = { ...change(structuredClone(current)), rev: (current.rev ?? 0) + 1 };
    table[id] = next;
    save(db);
    return next;
  },
  async put(kind, doc) {
    const db = load();
    const table: Record<string, Docs[typeof kind]> = db[kind];
    table[doc.id] = doc;
    save(db);
  },
  async find(kind, field, value) {
    return Object.values(load()[kind]).filter((d) => matches(d, field, value));
  },
  async list(kind) {
    return Object.values(load()[kind]);
  },
};

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}

export const MEDIA_DIR = join(DATA_DIR, 'media');
