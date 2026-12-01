import { randomInt } from 'node:crypto';

export type JobStatus =
  | 'pinging'
  | 'assigned'
  | 'arrived'
  | 'awaiting_confirm'
  | 'completed'
  | 'cancelled'
  | 'no_kaarigar'
  | 'disputed';

export type JobEvent = 'accept' | 'arrive' | 'finish' | 'confirm' | 'dispute' | 'cancel' | 'give_up';

const MOVES: Record<JobStatus, Partial<Record<JobEvent, JobStatus>>> = {
  pinging: { accept: 'assigned', cancel: 'cancelled', give_up: 'no_kaarigar' },
  assigned: { arrive: 'arrived', cancel: 'cancelled' },
  arrived: { finish: 'awaiting_confirm' },
  // A walk-in job starts here: the work is already done when the worker opens it.
  awaiting_confirm: { confirm: 'completed', dispute: 'disputed', cancel: 'cancelled' },
  completed: {},
  cancelled: {},
  no_kaarigar: {},
  disputed: {},
};

export function nextStatus(status: JobStatus, event: JobEvent): JobStatus | null {
  return MOVES[status][event] ?? null;
}

// A worker in one of these is on a job and is not pinged for another.
export const ACTIVE: JobStatus[] = ['assigned', 'arrived'];

// Shown to the customer; the worker types it at the door, like a ride's start code.
export function startCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

export const GUARANTEE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_AMOUNT = 100_000;

export function amountOk(amount: unknown): amount is number {
  return Number.isInteger(amount) && (amount as number) > 0 && (amount as number) <= MAX_AMOUNT;
}

// Masked phone for anything another person sees: 98•••••321.
export function maskPhone(phone: string): string {
  return `${phone.slice(0, 2)}•••••${phone.slice(-3)}`;
}

// Indian mobile numbers only, stored as ten digits.
export function mobileNumber(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, '').replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

// A UPI ID looks like name@bank. Nothing is checked with a bank.
export function upiId(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  return /^[a-z0-9._-]{2,64}@[a-z][a-z0-9]{1,63}$/.test(v) ? v : null;
}

export function upiLink(vpa: string, name: string, amount: number, note: string): string {
  const q = new URLSearchParams({ pa: vpa, pn: name, am: String(amount), cu: 'INR', tn: note });
  return `upi://pay?${q.toString()}`;
}
