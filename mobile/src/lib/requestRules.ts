import type { RequestStatus, ServiceRequest } from '@/types';

/**
 * Closed with nobody taking it (the customer's "rejected" requests): no offer
 * came in time (NO_OFFERS), or offers came and none was accepted in time
 * (EXPIRED). Anything else that ends as CANCELLED was called off by someone.
 */
export function nobodyTook(r: Pick<ServiceRequest, 'status' | 'cancelReason'>): boolean {
  return r.status === 'CANCELLED' && (r.cancelReason === 'NO_OFFERS' || r.cancelReason === 'EXPIRED');
}

/**
 * Statuses a request can still be cancelled from — by either side.
 *
 * Cancelling is allowed while the job hasn't actually started: it's still
 * collecting offers (PENDING), an offer was accepted (ACCEPTED), or the artisan
 * is travelling (ON_THE_WAY). Once work is underway (WORKING) or the job is
 * finished/already cancelled, it can no longer be called off from the app.
 */
export const CANCELLABLE_STATUSES: RequestStatus[] = ['PENDING', 'ACCEPTED', 'ON_THE_WAY'];

export function canCancelRequest(status: RequestStatus): boolean {
  return CANCELLABLE_STATUSES.includes(status);
}

/** A job with an assigned artisan that hasn't finished yet. */
export const ACTIVE_STATUSES: RequestStatus[] = ['ACCEPTED', 'ON_THE_WAY', 'WORKING'];

/** Requests that are still open: waiting for offers or a job in progress. */
export const OPEN_STATUSES: RequestStatus[] = ['PENDING', ...ACTIVE_STATUSES];

/**
 * How many open requests a customer may have at once (each new one notifies
 * every nearby artisan). The dashboard can change it (settings/platform
 * .maxOpenRequests); the server enforces the same number.
 */
export const MAX_OPEN_REQUESTS = 10;

/** Posting would go over the limit (the message shows `max`). */
export class OpenRequestLimitError extends Error {
  constructor(public max: number) {
    super('open-request-limit');
  }
}

/** An offer was taken on a request that no longer waits for offers (cancelled, expired or already taken). */
export class RequestClosedError extends Error {
  constructor() {
    super('request-closed');
  }
}

/**
 * The artisan already has a job in progress: an artisan works on one job at a
 * time, so they can't send another offer or be hired again until it ends.
 */
export class ArtisanBusyError extends Error {
  constructor() {
    super('artisan-busy');
  }
}

export function isActiveJob(status: RequestStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}

/**
 * If the artisan never marks an active job as finished, it is completed
 * automatically this long after its last status change. Completing it opens
 * the mandatory rating for both sides.
 */
export const AUTO_COMPLETE_HOURS = 48;
export const AUTO_COMPLETE_AFTER_MS = AUTO_COMPLETE_HOURS * 3600_000;

export function isOverdue(r: { status: RequestStatus; updatedAt: number }, now = Date.now()): boolean {
  return isActiveJob(r.status) && now - r.updatedAt >= AUTO_COMPLETE_AFTER_MS;
}

/** The status the assigned artisan moves a job to next. */
export const NEXT_STATUS: Partial<Record<RequestStatus, RequestStatus>> = {
  ACCEPTED: 'ON_THE_WAY',
  ON_THE_WAY: 'WORKING',
  WORKING: 'COMPLETED',
};

/**
 * The work's warranty: for WARRANTY_DAYS after a job is completed the chat
 * stays open, so a problem with the work can be raised with the artisan.
 * Keep in sync with firebase/firestore.rules (chatOpen).
 */
export const WARRANTY_DAYS = 5;
const DAY_MS = 24 * 3600_000;

/** When a completed job's warranty ends (undefined when it has none). */
export function warrantyEndsAt(r: Pick<ServiceRequest, 'status' | 'completedAt'>): number | undefined {
  return r.status === 'COMPLETED' && typeof r.completedAt === 'number' ? r.completedAt + WARRANTY_DAYS * DAY_MS : undefined;
}

/** Whole days left in the warranty, counting today (0 once it has ended). */
export function warrantyDaysLeft(r: Pick<ServiceRequest, 'status' | 'completedAt'>, now = Date.now()): number {
  const end = warrantyEndsAt(r);
  return end && end > now ? Math.ceil((end - now) / DAY_MS) : 0;
}

/**
 * Chat is open while the job is active and through the warranty days after it
 * was completed; afterwards the thread is read-only.
 */
export function isChatOpen(r: Pick<ServiceRequest, 'status' | 'completedAt'>, now = Date.now()): boolean {
  return isActiveJob(r.status) || warrantyDaysLeft(r, now) > 0;
}
