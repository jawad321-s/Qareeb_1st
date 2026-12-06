// Dispatch policy for new requests. A request is offered to verified artisans
// of its category within INITIAL_RADIUS_KM; while nobody has sent an offer the
// radius grows by STEP_KM every STEP_MS. TIMEOUT_MS after it went out, a
// request still PENDING (no offers, or none accepted) is cancelled and the
// customer is told.
export const INITIAL_RADIUS_KM = 2;
export const STEP_KM = 2;
export const STEP_MS = 2 * 60_000;
export const TIMEOUT_MS = 30 * 60_000;
export const MAX_RADIUS_KM = 12;
// Only admin-verified artisans receive requests (approved from the admin
// dashboard → Artisans). Keep in sync with EXPO_PUBLIC_REQUIRE_VERIFIED.
export const REQUIRE_VERIFIED = process.env.REQUIRE_VERIFIED !== 'false';

// Featured artisans ("حرفي مميز"): an artisan with at least FEATURED_MIN_JOBS
// completed jobs AND an average rating above FEATURED_MIN_RATING gets the
// badge and is reached FEATURED_BONUS_KM further out at every step of the
// search, i.e. one step (STEP_MS) before the others. The admin can change both
// numbers in the dashboard (settings/platform.featuredMinJobs / featuredMinRating).
export const FEATURED_MIN_JOBS = 10;
export const FEATURED_MIN_RATING = 4;
export const FEATURED_BONUS_KM = STEP_KM;
// Keeping the badge: every FEATURED_KEEP_DAYS a featured artisan needs at
// least FEATURED_KEEP_JOBS completed jobs, the rating above FEATURED_MIN_RATING
// and no more than FEATURED_MAX_CANCELS jobs they called off after being hired.
// Falling short brings a warning; still short FEATURED_GRACE_DAYS later, the
// badge is removed (it comes back once the conditions are met again). The
// dashboard can change all four (settings/platform.featuredKeepDays, …).
export const FEATURED_KEEP_DAYS = 14;
export const FEATURED_KEEP_JOBS = 4;
export const FEATURED_MAX_CANCELS = 2;
export const FEATURED_GRACE_DAYS = 7;

// Artisans' working hours (artisanProfiles.availability) are read in this zone.
export const TIME_ZONE = 'Asia/Hebron';

// Must match the Firestore database location (Firebase console →
// Firestore → the location shown at the top).
export const REGION = 'europe-west1';

/** Radius the search should have reached `elapsedMs` after dispatch began. */
export function targetRadiusKm(elapsedMs) {
  const steps = Math.max(0, Math.floor(elapsedMs / STEP_MS));
  return Math.min(INITIAL_RADIUS_KM + steps * STEP_KM, MAX_RADIUS_KM);
}

// Open requests (waiting for offers or in progress) a customer may have at
// once: each new one notifies every nearby artisan. The dashboard can change
// it (settings/platform.maxOpenRequests); a request over it is cancelled
// before anyone is told.
export const MAX_OPEN_REQUESTS = 10;
export const OPEN_STATUSES = ['PENDING', 'ACCEPTED', 'ON_THE_WAY', 'WORKING'];

// An artisan works on one job at a time: while a job they were hired for is
// in progress (hired, on the way or working) they get no new requests, send
// no offers and can't be hired again. A job left 48 hours since its last
// change no longer counts (it is completed automatically, as in the app).
export const ACTIVE_STATUSES = ['ACCEPTED', 'ON_THE_WAY', 'WORKING'];
export const AUTO_COMPLETE_AFTER_MS = 48 * 3600 * 1000;
