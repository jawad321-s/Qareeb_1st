// Featured artisans: the badge and the head start in dispatch need enough
// completed jobs AND a good rating, and keeping it needs steady work lately.
// Everything is counted here from the requests and the reviews themselves
// (artisans cannot write them), never from a figure the app reports.
import { AggregateField } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import {
  FEATURED_GRACE_DAYS,
  FEATURED_KEEP_DAYS,
  FEATURED_KEEP_JOBS,
  FEATURED_MAX_CANCELS,
  FEATURED_MIN_JOBS,
  FEATURED_MIN_RATING,
} from './config.js';
import { notifyUsers } from './notify.js';

export const DAY_MS = 24 * 3600 * 1000;
const CHECK_EVERY_MS = 3600 * 1000;
const ROUTE = { route: '/(artisan)/dashboard' };

/** What the badge needs: the dashboard settings, else the defaults. */
export async function featuredCriteria(db) {
  const snap = await db.collection('settings').doc('platform').get();
  const jobs = Number(snap.get('featuredMinJobs'));
  const rating = Number(snap.get('featuredMinRating'));
  const whole = (key, min, max, fallback) => {
    const v = snap.get(key);
    return Number.isInteger(v) && v >= min && v <= max ? v : fallback;
  };
  return {
    minJobs: Number.isInteger(jobs) && jobs > 0 ? jobs : FEATURED_MIN_JOBS,
    minRating: Number.isFinite(rating) && rating >= 0 && rating < 5 ? rating : FEATURED_MIN_RATING,
    keepDays: whole('featuredKeepDays', 1, 90, FEATURED_KEEP_DAYS),
    keepJobs: whole('featuredKeepJobs', 0, 100, FEATURED_KEEP_JOBS),
    maxCancels: whole('featuredMaxCancels', 0, 100, FEATURED_MAX_CANCELS),
    graceDays: whole('featuredGraceDays', 1, 30, FEATURED_GRACE_DAYS),
  };
}

/** Kept for callers that only need the number of jobs. */
export const featuredThreshold = async (db) => (await featuredCriteria(db)).minJobs;

/** An artisan's average rating from the reviews written about them (0 when none). */
async function ratingOf(db, artisanId) {
  const agg = await db
    .collection('reviews')
    .where('targetId', '==', artisanId)
    .aggregate({ average: AggregateField.average('rating'), count: AggregateField.count() })
    .get();
  const { average, count } = agg.data();
  return { rating: count ? Math.round(Number(average) * 10) / 10 : 0, ratingCount: count };
}

/**
 * The artisan's last `keepDays`: jobs they completed, and jobs they called off
 * after being hired. Both times are the server's (see recordJobEnd).
 */
async function recentWork(db, artisanId, keepDays, now) {
  const since = now - keepDays * DAY_MS;
  const theirs = db.collection('requests').where('acceptedArtisanId', '==', artisanId);
  const [done, cancelled] = await Promise.all([
    theirs.where('status', '==', 'COMPLETED').where('completedAt', '>=', since).where('completedAt', '<=', now).count().get(),
    theirs.where('cancelledBy', '==', artisanId).where('cancelledAt', '>=', since).where('cancelledAt', '<=', now).count().get(),
  ]);
  return { recentJobs: done.data().count, recentCancels: cancelled.data().count };
}

/** What falls short of keeping the badge, for the warning. */
function shortOf(s, c) {
  const short = [];
  if (s.completedJobs < c.minJobs) short.push('total');
  if (!(s.ratingCount > 0 && s.rating > c.minRating)) short.push('rating');
  if (s.recentJobs < c.keepJobs && !s.isNew) short.push('jobs');
  if (s.recentCancels > c.maxCancels) short.push('cancels');
  return short;
}

async function tell(db, artisanId, event, s, c) {
  const params = {
    minJobs: c.minJobs,
    jobs: c.minJobs,
    rating: c.minRating,
    keepDays: c.keepDays,
    keepJobs: c.keepJobs,
    maxCancels: c.maxCancels,
    days: c.graceDays,
    recentJobs: s.recentJobs,
    recentCancels: s.recentCancels,
    ratingNow: s.rating,
    short: shortOf(s, c),
  };
  const type = { became: 'becameFeatured', warned: 'featuredAtRisk', kept: 'featuredKept', lost: 'featuredLost' }[event];
  await notifyUsers(db, [artisanId], type, params, ROUTE);
}

/**
 * Recounts an artisan's work and settles the badge:
 *  • not featured: earned with `minJobs` completed jobs, a rating above
 *    `minRating` and no more than `maxCancels` jobs called off after being
 *    hired in the last `keepDays`; an artisan who lost it also needs
 *    `keepJobs` completed jobs in those days to get it back;
 *  • featured: kept while all of that holds (the `keepJobs` only once they
 *    have had the badge for `keepDays`). Falling short brings one warning;
 *    still short `graceDays` after it, the badge is removed. Meeting the
 *    conditions again clears the warning.
 * Updates the figures on the profile when they changed, tells the artisan
 * what happened (became / warned / kept / lost) and returns it.
 */
export async function refreshArtisanStats(db, artisanId, criteria, now = Date.now()) {
  if (!artisanId) return null;
  const c = criteria ?? (await featuredCriteria(db));
  const ref = db.collection('artisanProfiles').doc(artisanId);
  const snap = await ref.get();
  if (!snap.exists) return null; // not an artisan
  const [jobs, { rating, ratingCount }, { recentJobs, recentCancels }] = await Promise.all([
    db.collection('requests').where('acceptedArtisanId', '==', artisanId).where('status', '==', 'COMPLETED').count().get(),
    ratingOf(db, artisanId),
    recentWork(db, artisanId, c.keepDays, now),
  ]);
  const p = snap.data();
  const was = p.featured === true;
  const since = typeof p.featuredSince === 'number' ? p.featuredSince : null;
  const warnedAt = typeof p.featuredWarnedAt === 'number' ? p.featuredWarnedAt : null;
  const s = {
    completedJobs: jobs.data().count,
    rating,
    ratingCount,
    recentJobs,
    recentCancels,
    // A new badge holder has `keepDays` to show the jobs.
    isNew: was && since !== null && now - since < c.keepDays * DAY_MS,
  };
  const good = s.completedJobs >= c.minJobs && ratingCount > 0 && rating > c.minRating && recentCancels <= c.maxCancels;
  const busy = recentJobs >= c.keepJobs;

  const changes = {};
  let event = null;
  if (!was) {
    if (good && (busy || !p.featuredLostAt)) {
      Object.assign(changes, { featured: true, featuredSince: now, featuredWarnedAt: null, featuredLostAt: null });
      event = 'became';
    }
  } else if (good && (busy || s.isNew)) {
    if (warnedAt !== null) {
      changes.featuredWarnedAt = null;
      event = 'kept';
    }
  } else if (warnedAt === null) {
    changes.featuredWarnedAt = now;
    event = 'warned';
  } else if (now - warnedAt >= c.graceDays * DAY_MS) {
    Object.assign(changes, { featured: false, featuredSince: null, featuredWarnedAt: null, featuredLostAt: now });
    event = 'lost';
  }
  if (p.completedJobs !== s.completedJobs) changes.completedJobs = s.completedJobs;
  if (p.recentJobs !== recentJobs) changes.recentJobs = recentJobs;
  if (p.recentCancels !== recentCancels) changes.recentCancels = recentCancels;
  if (Object.keys(changes).length) await ref.update(changes);
  if (event) await tell(db, artisanId, event, s, c);

  const featured = event === 'became' || (was && event !== 'lost');
  return { completedJobs: s.completedJobs, rating, recentJobs, recentCancels, featured, event };
}

/** After a completed job, a new review or a job the artisan called off. */
export const refreshFeatured = (db, artisanId, now = Date.now()) => refreshArtisanStats(db, artisanId, undefined, now);
export const onJobCompleted = refreshFeatured;
export const onArtisanRated = refreshFeatured;

/**
 * The times the badge goes by are the server's: a completion the app dated
 * ahead is brought back to now, and a job the hired artisan called off is
 * stamped (the app cannot write cancelledAt). Returns the changes made.
 */
export async function recordJobEnd(db, requestId, after, now = Date.now()) {
  const patch = {};
  if (after.status === 'COMPLETED' && !(typeof after.completedAt === 'number' && after.completedAt <= now)) {
    patch.completedAt = now;
  }
  if (
    after.status === 'CANCELLED' &&
    after.acceptedArtisanId &&
    after.cancelledBy === after.acceptedArtisanId &&
    typeof after.cancelledAt !== 'number'
  ) {
    patch.cancelledAt = now;
  }
  if (Object.keys(patch).length) await db.collection('requests').doc(requestId).update(patch);
  return patch;
}

/**
 * Hourly (from dispatchTick): every artisan is counted again. A featured one
 * is warned once their last days fall short and loses the badge after the
 * grace days, even with no new job or review; and one who meets the
 * conditions gets it even if the count after their job or review was missed
 * (it ran only then before). One artisan failing doesn't stop the others.
 * Returns null between runs.
 */
export async function reviewFeatured(db, now = Date.now()) {
  const marker = db.collection('meta').doc('featuredReview');
  const last = (await marker.get()).get('at') ?? 0;
  if (now - last < CHECK_EVERY_MS) return null;
  await marker.set({ at: now });
  const criteria = await featuredCriteria(db);
  const artisans = await db.collection('artisanProfiles').get();
  const events = {};
  for (const d of artisans.docs) {
    try {
      const r = await refreshArtisanStats(db, d.id, criteria, now);
      if (r?.event) events[r.event] = (events[r.event] ?? 0) + 1;
    } catch (e) {
      logger.error('Featured check failed', { artisanId: d.id, error: String(e) });
    }
  }
  return { checked: artisans.size, ...events };
}

/**
 * Recounts every artisan once per set of criteria: the first time this runs
 * after the deploy and again whenever the admin changes a number. Cheap
 * otherwise: two reads.
 */
export async function backfillFeatured(db) {
  const criteria = await featuredCriteria(db);
  const metaRef = db.collection('meta').doc('featured');
  const meta = await metaRef.get();
  if (meta.exists && meta.get('threshold') === criteria.minJobs && meta.get('minRating') === criteria.minRating) return 0;
  const artisans = await db.collection('artisanProfiles').get();
  for (const d of artisans.docs) await refreshArtisanStats(db, d.id, criteria);
  await metaRef.set({ threshold: criteria.minJobs, minRating: criteria.minRating, doneAt: Date.now() });
  return artisans.size;
}
