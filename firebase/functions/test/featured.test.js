// Runs against the Firestore emulator:
//   firebase emulators:exec --only auth,firestore "cd functions && npm test"
// Featured artisans: the badge comes from completed jobs counted on the
// server, and featured artisans are reached one radius step earlier.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

process.env.PUSH_DRY_RUN = 'true';
const { refreshArtisanStats, refreshFeatured, onJobCompleted, onArtisanRated, backfillFeatured, featuredThreshold, featuredCriteria, reviewFeatured, recordJobEnd, workFromRequests } =
  await import('../src/featured.js');
const { findArtisans, startDispatch, runDispatchTick } = await import('../src/dispatch.js');
initializeApp({ projectId: 'demo-featured' });
const db = getFirestore();
const at = (km) => ({ latitude: 31.9038 + km / 111.2, longitude: 35.2034 });
const DAY = 24 * 3600 * 1000;
const profile = async (uid) => (await db.doc(`artisanProfiles/${uid}`).get()).data();
const inbox = async (uid) => (await db.collection(`users/${uid}/notifications`).get()).docs.map((d) => d.data());

async function artisan(uid, km, profileExtra = {}) {
  await db.doc(`users/${uid}`).set({ uid, role: 'artisan', fullName: uid, phone: `05991111${uid.length}${km}`, locale: 'ar', verified: true, status: 'active', location: at(km) });
  await db.doc(`artisanProfiles/${uid}`).set({ uid, categoryIds: ['painting'], completedJobs: 0, ...profileExtra });
}
async function rate(artisanId, ...stars) {
  for (const [i, rating] of stars.entries()) {
    await db.doc(`reviews/${artisanId}_r${i}_${rating}`).set({ requestId: `${artisanId}_COMPLETED_${i}`, authorId: 'c', targetId: artisanId, rating });
  }
}
async function jobs(artisanId, n, status = 'COMPLETED', from = 0) {
  for (let i = 0; i < n; i++) {
    await db.doc(`requests/${artisanId}_${status}_${from + i}`).set({ customerId: 'c', acceptedArtisanId: artisanId, status, categoryId: 'painting', title: 'Job' });
  }
}

before(async () => {
  await db.doc('users/c').set({ uid: 'c', role: 'customer', fullName: 'C', phone: '+970599000999', locale: 'ar' });
  await artisan('pro', 3); // will have 10 completed jobs
  await artisan('newbie', 1); // 9 completed + others not completed
  await artisan('liar', 1, { completedJobs: 500 }); // a stored figure with no jobs behind it
  await jobs('pro', 10);
  await jobs('newbie', 9);
  await jobs('newbie', 4, 'CANCELLED');
  await jobs('newbie', 2, 'WORKING');
  await rate('pro', 5, 4, 5, 4); // 4.5
  await rate('newbie', 5, 5);   // 5.0
});

const DEFAULTS = { minJobs: 10, minRating: 4, keepDays: 14, keepJobs: 4, maxCancels: 2, graceDays: 7 };

test('criteria default to 10 jobs and a rating above 4 (kept with 4 jobs in 14 days, at most 2 called off, 7 days grace), and follow the dashboard', async () => {
  assert.deepEqual(await featuredCriteria(db), DEFAULTS);
  await db.doc('settings/platform').set({
    featuredMinJobs: 5, featuredMinRating: 4.5, featuredKeepDays: 30, featuredKeepJobs: 0, featuredMaxCancels: 5, featuredGraceDays: 3,
  });
  assert.deepEqual(await featuredCriteria(db), { minJobs: 5, minRating: 4.5, keepDays: 30, keepJobs: 0, maxCancels: 5, graceDays: 3 });
  assert.equal(await featuredThreshold(db), 5);
  await db.doc('settings/platform').set({
    featuredMinJobs: 'x', featuredMinRating: 9, featuredKeepDays: 0, featuredKeepJobs: 2.5, featuredMaxCancels: -1, featuredGraceDays: '7',
  });
  assert.deepEqual(await featuredCriteria(db), DEFAULTS);
  await db.doc('settings/platform').delete();
});

test('only completed jobs count; 10 makes an artisan featured, 9 does not', async () => {
  assert.deepEqual(await refreshArtisanStats(db, 'pro'), { completedJobs: 10, rating: 4.5, recentJobs: 0, recentCancels: 0, featured: true, event: 'became' });
  assert.equal((await profile('pro')).featured, true);
  // Cancelled jobs (here not by the artisan) neither count nor count against them.
  assert.deepEqual(await refreshArtisanStats(db, 'newbie'), { completedJobs: 9, rating: 5, recentJobs: 0, recentCancels: 0, featured: false, event: null });
  assert.equal((await profile('newbie')).completedJobs, 9);
  // A figure written by hand is replaced by the real count.
  await refreshArtisanStats(db, 'liar');
  assert.equal((await profile('liar')).completedJobs, 0);
  assert.notEqual((await profile('liar')).featured, true);
});

test('the 10th completed job brings the badge and a congratulation, once', async () => {
  await jobs('newbie', 1, 'COMPLETED', 100);
  const stats = await onJobCompleted(db, 'newbie');
  assert.equal(stats.completedJobs, 10);
  assert.equal(stats.event, 'became');
  assert.equal((await profile('newbie')).featured, true);
  await jobs('newbie', 1, 'COMPLETED', 200);
  await onJobCompleted(db, 'newbie');
  const congrats = (await inbox('newbie')).filter((n) => n.type === 'becameFeatured');
  assert.equal(congrats.length, 1);
  assert.match(congrats[0].title, /مميز/);
});

test('backfill runs once per threshold and re-runs when the admin changes it: below a raised number a warning, not removal', async () => {
  await db.doc('meta/featured').delete().catch(() => {});
  await db.doc('artisanProfiles/pro').update({ featured: false });
  assert.ok((await backfillFeatured(db)) >= 3);
  assert.equal((await profile('pro')).featured, true);
  assert.equal(await backfillFeatured(db), 0, 'nothing to do the second time');
  await db.doc('settings/platform').set({ featuredMinJobs: 20 });
  assert.ok((await backfillFeatured(db)) >= 3);
  assert.equal((await profile('pro')).featured, true, 'kept through the grace days');
  assert.equal(typeof (await profile('pro')).featuredWarnedAt, 'number');
  assert.ok((await inbox('pro')).some((n) => n.type === 'featuredAtRisk' && n.body.includes('أقل من 20')));
  await db.doc('settings/platform').delete();
  await backfillFeatured(db);
  assert.equal((await profile('pro')).featured, true);
  assert.equal((await profile('pro')).featuredWarnedAt, null, 'the warning is cleared');
  assert.ok((await inbox('pro')).some((n) => n.type === 'featuredKept'));
});

test('featured artisans are reached one step (2 km) further out, and listed first', async () => {
  // Radius 2 km: newbie (1 km) is in; pro (3 km) only because featured.
  const found = await findArtisans(db, { categoryId: 'painting', origin: at(0), radiusKm: 2 });
  const ids = found.map((f) => f.uid);
  assert.ok(ids.includes('pro'), 'featured artisan at 3 km gets the 2 km wave');
  assert.equal(found[0].featured, true);
  await db.doc('artisanProfiles/pro').update({ featured: false });
  const plain = (await findArtisans(db, { categoryId: 'painting', origin: at(0), radiusKm: 2 })).map((f) => f.uid);
  assert.ok(!plain.includes('pro'));
  await db.doc('artisanProfiles/pro').update({ featured: true });
  // The first wave of a real request reaches them too.
  await db.doc('requests/new1').set({ customerId: 'c', title: 'Paint', categoryId: 'painting', status: 'PENDING', offerCount: 0, location: at(0) });
  await startDispatch(db, 'new1', (await db.doc('requests/new1').get()).data(), 5_000_000);
  assert.ok((await db.doc('requests/new1').get()).get('notifiedArtisanIds').includes('pro'));
});

test('10 jobs are not enough with a rating of 4 or less; a better rating brings the badge', async () => {
  await artisan('steady', 2);
  await jobs('steady', 12);
  await rate('steady', 4, 4); // exactly 4: not above 4
  assert.equal((await refreshArtisanStats(db, 'steady')).featured, false);
  await db.doc('reviews/steady_extra').set({ requestId: 'x', authorId: 'c', targetId: 'steady', rating: 5 });
  const stats = await onArtisanRated(db, 'steady'); // 4.3
  assert.equal(stats.featured, true);
  assert.equal(stats.event, 'became');
  const congrats = (await inbox('steady')).filter((n) => n.type === 'becameFeatured');
  assert.equal(congrats.length, 1);
  assert.match(congrats[0].body, /أعلى من 4/);
  // Bad reviews: a warning first, and the badge goes 7 days later if the rating stays low.
  for (let i = 0; i < 4; i++) await db.doc(`reviews/steady_bad${i}`).set({ requestId: 'y', authorId: 'c', targetId: 'steady', rating: 1 });
  const t = Date.now();
  assert.equal((await onArtisanRated(db, 'steady', t)).event, 'warned');
  assert.equal((await profile('steady')).featured, true);
  assert.match((await inbox('steady')).find((n) => n.type === 'featuredAtRisk').body, /تقييمك 2.4 وليس أعلى من 4/);
  assert.equal((await onArtisanRated(db, 'steady', t + 6 * DAY)).event, null, 'still within the grace days');
  assert.equal((await onArtisanRated(db, 'steady', t + 7 * DAY)).event, 'lost');
  assert.equal((await profile('steady')).featured, false);
  assert.ok((await inbox('steady')).some((n) => n.type === 'featuredLost'));
});

test('reviews of customers change nothing', async () => {
  assert.equal(await onArtisanRated(db, 'c'), null);
});

test('a featured artisan gets a request one step (2 minutes) before an ordinary one at the same distance', async () => {
  const MIN = 60_000;
  await artisan('fast9', 9, { categoryIds: ['roofing'], featured: true });
  await artisan('slow9', 9, { categoryIds: ['roofing'] });
  const t0 = 10_000_000;
  const req = { customerId: 'c_roof', title: 'Roof', categoryId: 'roofing', status: 'PENDING', offerCount: 0, location: at(0) };
  await db.doc('requests/roof1').set(req);
  const sent = async () => ((await db.doc('requests/roof1').get()).get('notifiedArtisanIds') ?? []).sort();
  await startDispatch(db, 'roof1', req, t0); // 2 km (featured 4 km): nobody
  assert.deepEqual(await sent(), []);
  await runDispatchTick(db, t0 + 4 * MIN); // 6 km (featured 8 km): nobody yet
  assert.deepEqual(await sent(), []);
  await runDispatchTick(db, t0 + 6 * MIN); // 8 km (featured 10 km): the featured artisan only
  assert.deepEqual(await sent(), ['fast9']);
  await runDispatchTick(db, t0 + 8 * MIN); // 10 km: now the ordinary one too
  assert.deepEqual(await sent(), ['fast9', 'slow9']);
  await db.doc('requests/roof1').update({ status: 'CANCELLED' });
});

/** Jobs of an artisan at a given time: completed, or called off by them after being hired. */
async function lately(artisanId, n, when, key, status = 'COMPLETED') {
  for (let i = 0; i < n; i++) {
    const end = status === 'COMPLETED' ? { completedAt: when } : { cancelledBy: artisanId, cancelledAt: when };
    await db.doc(`requests/${artisanId}_${key}${i}`).set({ customerId: 'c', acceptedArtisanId: artisanId, status, categoryId: 'painting', title: 'Job', ...end });
  }
}

test('keeping the badge: 4 jobs in the last 14 days, else a warning, and 7 days later it goes; it comes back with the work', async () => {
  const t = Date.now() + 100 * DAY;
  await artisan('vet', 4, { featured: true, featuredSince: t - 30 * DAY });
  await jobs('vet', 10); // long ago
  await rate('vet', 5, 5);
  await lately('vet', 3, t - 2 * DAY, 'a');
  let r = await refreshFeatured(db, 'vet', t);
  assert.equal(r.event, 'warned');
  assert.equal(r.recentJobs, 3);
  let p = await profile('vet');
  assert.equal(p.featured, true);
  assert.equal(p.featuredWarnedAt, t);
  assert.equal(p.recentJobs, 3, 'shown on the dashboard');
  const warning = (await inbox('vet')).find((n) => n.type === 'featuredAtRisk');
  assert.match(warning.body, /أكملت 3 من 4 طلبات مطلوبة خلال آخر 14 يوماً/);
  assert.match(warning.body, /أمامك 7 أيام/);
  assert.equal((await refreshFeatured(db, 'vet', t + DAY)).event, null, 'warned once');
  // A 4th job in the window: the warning goes.
  await lately('vet', 1, t + DAY, 'b');
  assert.equal((await refreshFeatured(db, 'vet', t + 2 * DAY)).event, 'kept');
  assert.equal((await profile('vet')).featuredWarnedAt, null);
  // The window moves on: the first three drop out, a new warning…
  r = await refreshFeatured(db, 'vet', t + 13 * DAY);
  assert.equal(r.event, 'warned');
  assert.equal(r.recentJobs, 1);
  assert.equal((await refreshFeatured(db, 'vet', t + 19 * DAY)).event, null, 'still within the grace days');
  // …and 7 days after it, no badge.
  assert.equal((await refreshFeatured(db, 'vet', t + 20 * DAY)).event, 'lost');
  p = await profile('vet');
  assert.equal(p.featured, false);
  assert.equal(p.featuredLostAt, t + 20 * DAY);
  assert.equal(p.featuredSince, null);
  assert.match((await inbox('vet')).find((n) => n.type === 'featuredLost').body, /تعود تلقائياً/);
  // The old jobs alone don't bring it back; 4 in the last 14 days do.
  await lately('vet', 3, t + 21 * DAY, 'c');
  assert.equal((await refreshFeatured(db, 'vet', t + 21 * DAY)).featured, false);
  await lately('vet', 1, t + 21 * DAY, 'd');
  assert.equal((await refreshFeatured(db, 'vet', t + 21 * DAY)).event, 'became');
  p = await profile('vet');
  assert.equal(p.featured, true);
  assert.equal(p.featuredLostAt, null);
  assert.equal((await inbox('vet')).filter((n) => n.type === 'becameFeatured').length, 1);
});

test('more than 2 jobs called off after being hired in 14 days risks the badge; the customer calling off does not count', async () => {
  const t = Date.now() + 200 * DAY;
  await artisan('flaky', 5, { featured: true, featuredSince: t - 20 * DAY });
  await jobs('flaky', 10);
  await rate('flaky', 5);
  await lately('flaky', 4, t, 'a');
  for (let i = 0; i < 3; i++) {
    await db.doc(`requests/flaky_cust${i}`).set({ customerId: 'c', acceptedArtisanId: 'flaky', status: 'CANCELLED', cancelledBy: 'c', cancelledAt: t - DAY });
  }
  await lately('flaky', 2, t - DAY, 'x', 'CANCELLED');
  let r = await refreshFeatured(db, 'flaky', t);
  assert.equal(r.recentCancels, 2);
  assert.equal(r.event, null, 'two are allowed');
  await lately('flaky', 1, t - DAY, 'y', 'CANCELLED');
  r = await refreshFeatured(db, 'flaky', t);
  assert.equal(r.recentCancels, 3);
  assert.equal(r.event, 'warned');
  assert.match((await inbox('flaky')).find((n) => n.type === 'featuredAtRisk').body, /ألغيت 3 طلبات بعد قبولها والحد 2/);
  // Older than 14 days they no longer count.
  r = await refreshFeatured(db, 'flaky', t + 13.5 * DAY);
  assert.equal(r.recentCancels, 0);
  assert.equal(r.event, 'kept');
});

test('a new badge holder has 14 days to show the jobs; the hourly check runs once an hour', async () => {
  const t = Date.now() + 300 * DAY;
  await artisan('fresh', 6, { featured: true, featuredSince: t - 3 * DAY });
  await jobs('fresh', 10);
  await rate('fresh', 5);
  const first = await reviewFeatured(db, t);
  assert.ok(first.checked >= 1);
  assert.equal((await profile('fresh')).featuredWarnedAt ?? null, null);
  assert.equal(await reviewFeatured(db, t + 10 * 60_000), null, 'not again within the hour');
  // 11 days later the 14 days are up, with no jobs in them: warned by the hourly check.
  await reviewFeatured(db, t + 11 * DAY);
  assert.equal((await profile('fresh')).featuredWarnedAt, t + 11 * DAY);
});

test("the times that count are the server's: a completion dated ahead is brought back, the artisan calling off is stamped", async () => {
  const t = Date.now();
  assert.deepEqual(await recordJobEnd(db, 'rj1', { status: 'COMPLETED', completedAt: t - 5 }, t), {});
  await db.doc('requests/rj2').set({ status: 'COMPLETED', completedAt: t + 30 * DAY, acceptedArtisanId: 'x' });
  assert.deepEqual(await recordJobEnd(db, 'rj2', (await db.doc('requests/rj2').get()).data(), t), { completedAt: t });
  assert.equal((await db.doc('requests/rj2').get()).get('completedAt'), t);
  await db.doc('requests/rj3').set({ status: 'CANCELLED', cancelledBy: 'x', acceptedArtisanId: 'x' });
  assert.deepEqual(await recordJobEnd(db, 'rj3', (await db.doc('requests/rj3').get()).data(), t), { cancelledAt: t });
  // The customer calling it off is not the artisan's doing.
  assert.deepEqual(await recordJobEnd(db, 'rj4', { status: 'CANCELLED', cancelledBy: 'c', acceptedArtisanId: 'x' }, t), {});
});

test('the hourly check gives the badge to an artisan who meets the conditions when the count after their job was missed', async () => {
  const t = Date.now() + 400 * DAY;
  // 11 completed jobs and 4.5 stars, but nothing counted them (a missed event).
  await artisan('missed', 7, { completedJobs: 0 });
  await jobs('missed', 11);
  await rate('missed', 5, 4);
  assert.notEqual((await profile('missed')).featured, true);
  await reviewFeatured(db, t);
  const p = await profile('missed');
  assert.equal(p.featured, true);
  assert.equal(p.completedJobs, 11);
  assert.ok((await inbox('missed')).some((n) => n.type === 'becameFeatured'));
});

test("counting from the requests one by one (when a Firestore count fails) gives Firestore's figures", async () => {
  const t = Date.now() + 500 * DAY;
  await artisan('both', 8, { featured: true, featuredSince: t - 30 * DAY });
  await jobs('both', 10); // long ago, no completion time
  await lately('both', 3, t - 2 * DAY, 'a');
  await lately('both', 2, t - 20 * DAY, 'old');
  await lately('both', 2, t - DAY, 'x', 'CANCELLED');
  await db.doc('requests/both_cust').set({ customerId: 'c', acceptedArtisanId: 'both', status: 'CANCELLED', cancelledBy: 'c', cancelledAt: t - DAY });
  await db.doc('requests/both_ahead').set({ customerId: 'c', acceptedArtisanId: 'both', status: 'COMPLETED', completedAt: t + DAY });
  const counted = await refreshArtisanStats(db, 'both', undefined, t);
  const docs = (await db.collection('requests').where('acceptedArtisanId', '==', 'both').get()).docs.map((d) => d.data());
  assert.deepEqual(workFromRequests(docs, 'both', 14, t), { completedJobs: counted.completedJobs, recentJobs: counted.recentJobs, recentCancels: counted.recentCancels });
  assert.deepEqual(workFromRequests(docs, 'both', 14, t), { completedJobs: 16, recentJobs: 3, recentCancels: 2 });
});

test('the hourly check writes what it found, to read in the Firebase console', async () => {
  const t = Date.now() + 600 * DAY;
  const r = await reviewFeatured(db, t);
  const m = (await db.doc('meta/featuredCheck').get()).data();
  assert.equal(m.at, t);
  assert.equal(m.checked, r.checked);
  assert.equal(m.featured, r.featured);
  assert.equal(m.errors, 0);
  assert.deepEqual(m.criteria, DEFAULTS);
});
