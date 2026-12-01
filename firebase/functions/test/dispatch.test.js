// Runs against the Firestore emulator:
//   firebase emulators:exec --only auth,firestore "cd functions && npm test"
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

process.env.PUSH_DRY_RUN = 'true';
const { startDispatch, runDispatchTick, findArtisans, withdrawOffersOnHire } = await import('../src/dispatch.js');
initializeApp({ projectId: 'demo-dispatch' });
const db = getFirestore();
const MIN = 60_000;

// Ramallah centre; points roughly 1, 3, 7 and 15 km north.
const at = (km) => ({ latitude: 31.9038 + km / 111.2, longitude: 35.2034 });
const artisan = (uid, km, extra = {}) => ({
  user: { uid, role: 'artisan', fullName: uid, phone: `05990000${uid.slice(-2)}`, locale: 'ar', verified: true, status: 'active', location: at(km), ...extra },
  profile: { uid, categoryIds: ['plumbing'] },
});

before(async () => {
  const people = [
    artisan('a_1km', 1), artisan('a_3km', 3), artisan('a_7km', 7), artisan('a_15km', 15),
    artisan('a_unverified', 1, { verified: false }),
    { user: { uid: 'a_elec', role: 'artisan', fullName: 'e', verified: true, location: at(1) }, profile: { uid: 'a_elec', categoryIds: ['electrical'] } },
    artisan('a_self', 1, { phone: '0599123456' }), // the customer's own artisan account
    // Works Mondays 08:00–09:00 only (Palestine time).
    { ...artisan('a_offhours', 1), profile: { uid: 'a_offhours', categoryIds: ['plumbing'], availability: { days: [1], from: '08:00', to: '09:00' } } },
    // Switched "unavailable" on the dashboard.
    { ...artisan('a_away', 1), profile: { uid: 'a_away', categoryIds: ['plumbing'], available: false } },
  ];
  for (const p of people) {
    await db.doc(`users/${p.user.uid}`).set(p.user);
    await db.doc(`artisanProfiles/${p.user.uid}`).set(p.profile);
  }
  await db.doc('users/cust').set({ uid: 'cust', role: 'customer', fullName: 'Customer', phone: '+970599123456', locale: 'ar' });
});

async function newRequest(id, extra = {}) {
  const r = { customerId: 'cust', title: 'Leak', categoryId: 'plumbing', status: 'PENDING', offerCount: 0, location: at(0), ...extra };
  await db.doc(`requests/${id}`).set(r);
  return r;
}
const get = async (id) => (await db.doc(`requests/${id}`).get()).data();
const inbox = async (uid) => (await db.collection(`users/${uid}/notifications`).get()).docs.map((d) => d.data());

test('first wave: verified same-category artisans within 2 km only', async () => {
  const t0 = 1_000_000;
  await startDispatch(db, 'r1', await newRequest('r1'), t0);
  const r = await get('r1');
  assert.deepEqual(r.notifiedArtisanIds, ['a_1km']);
  assert.equal(r.dispatch.radiusKm, 2);
  assert.equal(r.dispatch.expiresAt, t0 + 30 * MIN);
  assert.equal((await inbox('a_1km')).filter((n) => n.type === 'newJob').length, 1);
  assert.equal((await inbox('a_unverified')).length, 0);
  assert.equal((await inbox('a_self')).length, 0);
});

test('radius grows 2 km every 2 minutes and only new artisans are notified', async () => {
  const t0 = 2_000_000;
  await startDispatch(db, 'r2', await newRequest('r2'), t0);
  await runDispatchTick(db, t0 + 1 * MIN);
  assert.equal((await get('r2')).dispatch.radiusKm, 2);
  await runDispatchTick(db, t0 + 2 * MIN); // 4 km → a_3km
  let r = await get('r2');
  assert.equal(r.dispatch.radiusKm, 4);
  assert.deepEqual(r.notifiedArtisanIds.sort(), ['a_1km', 'a_3km']);
  await runDispatchTick(db, t0 + 6 * MIN); // 8 km → a_7km
  r = await get('r2');
  assert.equal(r.dispatch.radiusKm, 8);
  assert.deepEqual(r.notifiedArtisanIds.sort(), ['a_1km', 'a_3km', 'a_7km']);
  await runDispatchTick(db, t0 + 10 * MIN); // 12 km, the most
  assert.equal((await get('r2')).dispatch.radiusKm, 12);
  await runDispatchTick(db, t0 + 29 * MIN); // stays at 12 km — a_15km never reached
  r = await get('r2');
  assert.equal(r.dispatch.radiusKm, 12);
  assert.ok(!r.notifiedArtisanIds.includes('a_15km'));
  const jobs = (await inbox('a_1km')).filter((n) => n.data.requestId === 'r2');
  assert.equal(jobs.length, 1, 'a_1km notified once for r2');
});

test('no offers after 30 minutes → cancelled with NO_OFFERS', async () => {
  const t0 = 3_000_000;
  await startDispatch(db, 'r3', await newRequest('r3'), t0);
  await runDispatchTick(db, t0 + 30 * MIN);
  const r = await get('r3');
  assert.equal(r.status, 'CANCELLED');
  assert.equal(r.cancelReason, 'NO_OFFERS');
});

test('a request with an offer stops expanding, and expires after 30 minutes if none is accepted', async () => {
  const t0 = 4_000_000;
  await startDispatch(db, 'r4', await newRequest('r4'), t0);
  await db.doc('requests/r4').update({ offerCount: 1 });
  await db.doc('offers/o4').set({ requestId: 'r4', artisanId: 'a_1km', customerId: 'c_1', status: 'PENDING', price: 10000 });
  // Before the window ends: no widening, still open.
  await runDispatchTick(db, t0 + 12 * MIN);
  let r = await get('r4');
  assert.equal(r.status, 'PENDING');
  assert.equal(r.dispatch.radiusKm, 2);
  // After 30 minutes: cancelled as EXPIRED, and the open offer is closed.
  await runDispatchTick(db, t0 + 31 * MIN);
  r = await get('r4');
  assert.equal(r.status, 'CANCELLED');
  assert.equal(r.cancelReason, 'EXPIRED');
  const offer = (await db.doc('offers/o4').get()).data();
  assert.equal(offer.status, 'REJECTED');
  assert.equal(offer.closedReason, 'EXPIRED');
});

test('an old request made before dispatch expires from its creation time', async () => {
  await db.doc('requests/r_old').set({ customerId: 'c_1', categoryId: 'plumbing', title: 'old', status: 'PENDING', offerCount: 1, createdAt: 1_000 });
  await runDispatchTick(db, 1_000 + 31 * MIN);
  const r = await get('r_old');
  assert.equal(r.status, 'CANCELLED');
  assert.equal(r.cancelReason, 'EXPIRED');
});

test('with verification off, unverified artisans are included', async () => {
  const found = await findArtisans(db, { categoryId: 'plumbing', origin: at(0), radiusKm: 2, requireVerified: false });
  assert.deepEqual(found.map((f) => f.uid).sort(), ['a_1km', 'a_self', 'a_unverified']);
});

test('an artisan switched to unavailable gets no requests', async () => {
  const strict = await findArtisans(db, { categoryId: 'plumbing', origin: at(0), radiusKm: 15 });
  const loose = await findArtisans(db, { categoryId: 'plumbing', origin: at(0), radiusKm: 15, requireVerified: false });
  assert.ok(!strict.some((f) => f.uid === 'a_away'));
  assert.ok(!loose.some((f) => f.uid === 'a_away'));
});

test('working hours: requests reach artisans only inside their days and hours (Palestine time)', async () => {
  const { isWithinAvailability } = await import('../src/availability.js');
  // 2027-01-03 is a Sunday; Palestine is UTC+2 in January.
  const sunNoon = Date.UTC(2027, 0, 3, 10, 0); // Sun 12:00
  const sunNinePm = Date.UTC(2027, 0, 3, 19, 0); // Sun 21:00
  const monOneAm = Date.UTC(2027, 0, 3, 23, 0); // Mon 01:00
  const monThreeAm = Date.UTC(2027, 0, 4, 1, 0); // Mon 03:00
  const monHalfEight = Date.UTC(2027, 0, 4, 6, 30); // Mon 08:30
  const monNine = Date.UTC(2027, 0, 4, 7, 0); // Mon 09:00 (end is exclusive)

  const dayShift = { days: [0], from: '08:00', to: '20:00' };
  assert.equal(isWithinAvailability(dayShift, sunNoon), true);
  assert.equal(isWithinAvailability(dayShift, sunNinePm), false);
  assert.equal(isWithinAvailability(dayShift, monHalfEight), false);
  const nightShift = { days: [0], from: '20:00', to: '02:00' };
  assert.equal(isWithinAvailability(nightShift, sunNinePm), true);
  assert.equal(isWithinAvailability(nightShift, monOneAm), true); // Sunday's shift, after midnight
  assert.equal(isWithinAvailability(nightShift, monThreeAm), false);
  assert.equal(isWithinAvailability(undefined, sunNoon), true); // no schedule saved

  const search = async (now) =>
    (await findArtisans(db, { categoryId: 'plumbing', origin: at(0), radiusKm: 2, customerPhone: '+970599123456', now })).map((a) => a.uid).sort();
  assert.deepEqual(await search(sunNoon), ['a_1km']);
  assert.deepEqual(await search(monHalfEight), ['a_1km', 'a_offhours']);
  assert.deepEqual(await search(monNine), ['a_1km']);
});

test('a customer over the open-request limit: the request is cancelled before anyone is told', async () => {
  await db.doc('users/c_many').set({ uid: 'c_many', role: 'customer', fullName: 'Many', phone: '+970599777000', locale: 'ar' });
  await db.doc('settings/platform').set({ maxOpenRequests: 2 }, { merge: true });
  // Two open already (one waiting, one in progress), one finished that doesn't count.
  await db.doc('requests/m_open').set({ customerId: 'c_many', status: 'PENDING', title: 'a' });
  await db.doc('requests/m_work').set({ customerId: 'c_many', status: 'WORKING', title: 'b' });
  await db.doc('requests/m_done').set({ customerId: 'c_many', status: 'COMPLETED', title: 'c' });
  const before = (await inbox('a_1km')).length;
  await startDispatch(db, 'm_new', await newRequest('m_new', { customerId: 'c_many' }));
  const r = await get('m_new');
  assert.equal(r.status, 'CANCELLED');
  assert.equal(r.cancelReason, 'TOO_MANY_OPEN');
  assert.equal(r.dispatch, undefined);
  assert.equal((await inbox('a_1km')).length, before, 'no artisan was notified');
  // Under the limit again (one finished): the next one goes out.
  await db.doc('requests/m_work').update({ status: 'COMPLETED' });
  await startDispatch(db, 'm_next', await newRequest('m_next', { customerId: 'c_many' }));
  assert.equal((await get('m_next')).status, 'PENDING');
  assert.ok((await get('m_next')).dispatch);
  await db.doc('settings/platform').update({ maxOpenRequests: null });
});

test('posted again after the artisan cancelled: it never goes back to that artisan', async () => {
  const t0 = 1_000_000;
  await startDispatch(db, 'r_again', await newRequest('r_again', { excludedArtisanIds: ['a_1km'] }), t0);
  const r = await get('r_again');
  assert.deepEqual(r.notifiedArtisanIds, []);
  // Nor when the search widens.
  await runDispatchTick(db, t0 + 8 * MIN);
  assert.ok(!(await get('r_again')).notifiedArtisanIds.includes('a_1km'));
});

test('one job at a time: an artisan with a job in progress gets no new requests', async () => {
  const t0 = 3_000_000;
  const search = async () => (await findArtisans(db, { categoryId: 'plumbing', origin: at(0), radiusKm: 8, now: t0 })).map((f) => f.uid);
  // a_3km is on their way to a job; a_7km's job was left 49 hours ago (completed automatically).
  await db.doc('requests/busy_job').set({ customerId: 'c_other', acceptedArtisanId: 'a_3km', status: 'ON_THE_WAY', title: 'Job', updatedAt: t0 - MIN });
  await db.doc('requests/stale_job').set({ customerId: 'c_other', acceptedArtisanId: 'a_7km', status: 'WORKING', title: 'Job', updatedAt: t0 - 49 * 60 * MIN });
  let found = await search();
  assert.ok(!found.includes('a_3km'));
  assert.ok(found.includes('a_7km'));
  assert.ok(found.includes('a_1km'));
  // Free again once the job ends.
  await db.doc('requests/busy_job').update({ status: 'COMPLETED' });
  found = await search();
  assert.ok(found.includes('a_3km'));
  await db.doc('requests/stale_job').update({ status: 'COMPLETED' });
});

test("hired for a job: the artisan's offers on other requests are withdrawn, and those requests count one offer less", async () => {
  await newRequest('w_hired', { status: 'ACCEPTED', acceptedArtisanId: 'a_1km', offerCount: 2 });
  await newRequest('w_other', { offerCount: 2 });
  await db.doc('offers/w1').set({ requestId: 'w_hired', artisanId: 'a_1km', status: 'ACCEPTED' });
  await db.doc('offers/w2').set({ requestId: 'w_other', artisanId: 'a_1km', status: 'PENDING' });
  await db.doc('offers/w3').set({ requestId: 'w_other', artisanId: 'a_3km', status: 'PENDING' });
  assert.equal(await withdrawOffersOnHire(db, 'a_1km', 'w_hired', 5_000), 1);
  const offer = async (id) => (await db.doc(`offers/${id}`).get()).data();
  assert.deepEqual(await offer('w2'), { requestId: 'w_other', artisanId: 'a_1km', status: 'WITHDRAWN', closedReason: 'ARTISAN_BUSY', updatedAt: 5_000 });
  assert.equal((await offer('w1')).status, 'ACCEPTED');
  assert.equal((await offer('w3')).status, 'PENDING');
  assert.equal((await get('w_other')).offerCount, 1);
  // Nothing left to withdraw the second time.
  assert.equal(await withdrawOffersOnHire(db, 'a_1km', 'w_hired', 6_000), 0);
  await db.doc('requests/w_hired').update({ status: 'COMPLETED' });
});
