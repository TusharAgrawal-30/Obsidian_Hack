export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown, raw?: Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: raw ? { 'content-type': 'image/jpeg' } : body === undefined ? {} : { 'content-type': 'application/json' },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new ApiError(0, 'offline');
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'server_error');
  return data;
}

export type Point = { lat: number; lng: number };
export type Trade = { id: string; en: string; hi: string };
export type Issue = {
  id: string;
  trade: string;
  en: string;
  hi: string;
  min: number;
  max: number;
  parts: string;
  partsHi: string;
  safety: string;
  safetyHi: string;
  // Setu: the HunarPass rubric this job exercises (only on issues the server sent).
  pass?: { rubricId: string; task: string; taskHi: string; gated: boolean } | null;
};
export type SetuRubric = {
  id: string;
  trade: string;
  task: string;
  taskHi: string;
  covers: string[];
  gated: string[];
  steps: { id: string; rubric: string; en: string; hi: string }[];
};
export type Setup = {
  catalog: { trades: Trade[]; issues: Issue[] };
  diagnosis: boolean;
  periods: number[];
  setu: { issuer: string; demoIssuer: boolean; rubrics: SetuRubric[]; hunarpassUrl: string | null };
};

export type Mark = 'done' | 'not_done' | 'cant_tell';
export type PassStatus = 'live' | 'test_only' | 'fading' | 'under_review' | 'revoked';
export type PassView = {
  credentialId: string;
  rubricId: string;
  trade: string;
  task: string;
  taskHi: string;
  issuedAt: number;
  issuer: string;
  link: string | null;
  status: PassStatus;
  usable: boolean;
  lastProvenAt: number;
  fadesAt: number;
  proofs: number;
  held: number;
  cameBack: number;
  pending: number;
  stepsDone: number;
  stepsShown: number;
};
export type XrayStepView = {
  id: string;
  en: string;
  hi: string;
  rubric: string;
  shot: { mark: Mark; note: string; noteHi: string; by: 'ai' | 'none'; photo: string } | null;
};
export type XrayView = { rubricId: string; task: string; taskHi: string; required: boolean; steps: XrayStepView[] };

export type WorkerCard = {
  id: string;
  name: string;
  trades: string[];
  verified: { by: string; trade: string; cardUrl: string } | null;
  rating: number | null;
  ratings: number;
  since: number;
  upi?: string | null;
  passes?: PassView[];
};

export type Payer = { jobs: number; paidOnTime: number; unpaidLate: number; poorReports: number; flagged: boolean };
export type Diagnosis = { source: 'ai' | 'picked'; issueId: string; confidence: number | null; note: string; noteHi: string };

export type JobStatus = 'pinging' | 'assigned' | 'arrived' | 'awaiting_confirm' | 'completed' | 'cancelled' | 'no_kaarigar' | 'disputed';

export type JobView = {
  id: string;
  kind: 'walk_in' | 'booked' | 'callback';
  status: JobStatus;
  issue: Issue;
  note: string;
  amount: number | null;
  diagnosis: Diagnosis | null;
  problemPhoto: boolean;
  afterPhoto: boolean;
  receiptId: string | null;
  createdAt: number;
  worker: WorkerCard | null;
  role: 'customer' | 'worker' | 'pinged' | 'other';
  xray: XrayView | null;
  // customer
  code?: string | null;
  address?: string | null;
  workerPhone?: string | null;
  workerNearby?: number;
  distanceKm?: number | null;
  search?: { waves: number; radiusKm: number | null; pinged: number; endsIn: number } | null;
  dispute?: string | null;
  upi?: string | null;
  // worker
  at?: Point | null;
  customer?: { name: string; phone: string | null } | null;
  payer?: Payer | null;
  pingEndsIn?: number | null;
  confirmPath?: string | null;
  confirmable?: boolean;
};

export type ReceiptPayload = {
  id: string;
  jobId: string;
  kind: 'walk_in' | 'booked' | 'callback';
  worker: { id: string; name: string };
  customer: string;
  trade: string;
  issueId: string;
  work: string;
  amount: number;
  payment: 'now' | 'later';
  method: 'upi' | 'cash' | null;
  area: Point | null;
  witness: 'on_site' | 'confirmed';
  distanceM: number | null;
  stars: number | null;
  afterPhotoSha256: string | null;
  guaranteeUntil: string | null;
  issuedAt: string;
  xray?: { rubricId: string; steps: { id: string; sha256: string; mark: Mark; by: 'ai' | 'none' }[] };
};

export type Me = {
  worker: (WorkerCard & { fullName: string; phone: string; upi: string | null; online: boolean }) | null;
  customer: { id: string; name: string; phone: string } | null;
};

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export function errorText(err: unknown): string {
  return err instanceof ApiError ? err.code : 'offline';
}
