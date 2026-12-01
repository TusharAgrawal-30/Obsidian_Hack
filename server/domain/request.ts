// An employer's request for one worker to be assessed by its linked agency.
export const FREE_CREDITS = 10;

export type RequestStatus = 'open' | 'in_progress' | 'done' | 'cancelled';
export type RequestEvent = 'start' | 'card_issued' | 'cancel';

const MOVES: Record<RequestStatus, Partial<Record<RequestEvent, RequestStatus>>> = {
  open: { start: 'in_progress', cancel: 'cancelled' },
  // Starting again is a retake after a test that did not pass. Once an assessor has started, the credit is spent.
  in_progress: { start: 'in_progress', card_issued: 'done' },
  done: {},
  cancelled: {},
};

// The status after the event, or null when the event is not allowed from this status.
export function nextStatus(status: RequestStatus, event: RequestEvent): RequestStatus | null {
  return MOVES[status][event] ?? null;
}

// Indian mobile numbers only, stored as ten digits. Returns null for anything else.
export function mobileNumber(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, '').replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
