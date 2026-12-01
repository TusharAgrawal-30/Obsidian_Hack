import { signPayload, signatureValid } from './credential.ts';
import type { KeyObject } from 'node:crypto';
import type { Point } from './geo.ts';
import type { XrayRecord } from './setu.ts';

// How sure the receipt is that a real customer, not the worker, confirmed the job.
//  on_site:   confirmed on another phone, near the worker, or after the start code at the door
//  confirmed: confirmed on another phone, place unknown
export type Witness = 'on_site' | 'confirmed';
export const ON_SITE_M = 300;

export function witness(distanceM: number | null, startCodeOk: boolean): Witness {
  return startCodeOk || (distanceM !== null && distanceM <= ON_SITE_M) ? 'on_site' : 'confirmed';
}

export type ReceiptPayload = {
  v: 1;
  id: string;
  jobId: string;
  kind: 'walk_in' | 'booked' | 'callback';
  worker: { id: string; name: string };
  customer: string;
  trade: string;
  issueId: string;
  work: string;
  amount: number;
  currency: 'INR';
  // What the customer said when confirming. Whether money arrived is tracked beside the receipt.
  payment: 'now' | 'later';
  method: 'upi' | 'cash' | null;
  area: Point | null;
  witness: Witness;
  distanceM: number | null;
  stars: number | null;
  afterPhotoSha256: string | null;
  guaranteeUntil: string | null;
  issuedAt: string;
  // Setu: the HunarPass rubric steps photographed on the job. Absent on jobs no rubric covers.
  xray?: XrayRecord;
};

type Json = Parameters<typeof signPayload>[0];

export function signReceipt(payload: ReceiptPayload, key: KeyObject): string {
  return signPayload(payload as unknown as Json, key);
}

export function receiptValid(payload: ReceiptPayload, signature: string, key: KeyObject): boolean {
  try {
    return signatureValid(payload as unknown as Json, signature, key);
  } catch {
    return false;
  }
}

export function guaranteeOpen(payload: ReceiptPayload, now: number): boolean {
  return payload.guaranteeUntil !== null && Date.parse(payload.guaranteeUntil) > now;
}
