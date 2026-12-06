// Runs against the Firestore emulator:
//   firebase emulators:exec --only auth,firestore "cd functions && npm test"
// Featured artisans: the badge comes from completed jobs counted on the
// server, and featured artisans are reached one radius step earlier.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

process.env.PUSH_DRY_RUN = 'true';
const { refreshArtisanStats, onJobCompleted, onArtisanRated, backfillFeatured, featuredThreshold, featuredCriteria } = await import('../src/featured.js');
const { findArtisans, startDispatch, runDispatchTick } = await import('../src/dispatch.js');
initializeApp({ projectId: 'demo-featured' });
const db = getFirestore();
const at = (km) => ({ latitude: 31.9038 + km / 111.2, longitude: 35.2034 });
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

test('criteria default to 10 jobs and a rating above 4, and follow the dashboard', async () => {
  assert.deepEqual(await featuredCriteria(db), { minJobs: 10, minRating: 4 });
  await db.doc('settings/platform').set({ featuredMinJobs: 5, featuredMinRating: 4.5 });
  assert.deepEqual(await featuredCriteria(db), { minJobs: 5, minRating: 4.5 });
  assert.equal(await featuredThreshold(db), 5);
  await db.doc('settings/platform').set({ featuredMinJobs: 'x', featuredMinRating: 9 });
  assert.deepEqual(await featuredCriteria(db), { minJobs: 10, minRating: 4 });
  await db.doc('settings/platform').delete();
});

test('only completed jobs count; 10 makes an artisan featured, 9 does not', async () => {
  assert.deepEqual(await refreshArtisanStats(db, 'pro'), { completedJobs: 10, rating: 4.5, featured: true, became: true });
  assert.equal((await profile('pro')).featured, true);
  assert.deepEqual(await refreshArtisanStats(db, 'newbie'), { completedJobs: 9, rating: 5, featured: false, became: false });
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
  assert.equal(stats.became, true);
  assert.equal((await profile('newbie')).featured, true);
  await jobs('newbie', 1, 'COMPLETED', 200);
  await onJobCompleted(db, 'newbie');
  const congrats = (await inbox('newbie')).filter((n) => n.type === 'becameFeatured');
  assert.equal(congrats.length, 1);
  assert.match(congrats[0].title, /مميز/);
});

test('backfill runs once per threshold and re-runs when the admin changes it', async () => {
  await db.doc('meta/featured').delete().catch(() => {});
  await db.doc('artisanProfiles/pro').update({ featured: false });
  assert.ok((await backfillFeatured(db)) >= 3);
  assert.equal((await profile('pro')).featured, true);
  assert.equal(await backfillFeatured(db), 0, 'nothing to do the second time');
  await db.doc('settings/platform').set({ featuredMinJobs: 20 });
  assert.ok((await backfillFeatured(db)) >= 3);
  assert.equal((await profile('pro')).featured, false, 'below the new threshold');
  await db.doc('settings/platform').delete();
  await backfillFeatured(db);
  assert.equal((await profile('pro')).featured, true);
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
  assert.equal(stats.became, true);
  const congrats = (await inbox('steady')).filter((n) => n.type === 'becameFeatured');
  assert.equal(congrats.length, 1);
  assert.match(congrats[0].body, /أعلى من 4/);
  // Bad reviews take it away again.
  for (let i = 0; i < 4; i++) await db.doc(`reviews/steady_bad${i}`).set({ requestId: 'y', authorId: 'c', targetId: 'steady', rating: 1 });
  assert.equal((await onArtisanRated(db, 'steady')).featured, false);
  assert.equal((await profile('steady')).featured, false);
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
