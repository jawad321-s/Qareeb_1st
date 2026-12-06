// Security rules for requests and offers: only the real steps of a request's
// life, by the person each belongs to; artisans read only the requests sent
// to them. Runs against the Firestore emulator:
//   cd firebase && npx firebase-tools emulators:exec --only firestore "cd rules-test && npm test"
import { test, before, beforeEach, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

const HOUR = 3600 * 1000;
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-requests',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());

const now = Date.now();
const pending = (extra = {}) => ({
  customerId: 'cust', status: 'PENDING', title: 'Leak', description: 'Kitchen sink', categoryId: 'plumbing', offerCount: 1,
  location: { latitude: 31.5, longitude: 35.1, address: 'Hebron' }, createdAt: now, updatedAt: now,
  dispatch: { radiusKm: 2 }, notifiedArtisanIds: ['art'], ...extra,
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, role] of [['cust', 'customer'], ['cust2', 'customer'], ['art', 'artisan'], ['art2', 'artisan'], ['friend', 'artisan']]) {
      await setDoc(doc(db, 'users', uid), { uid, role, status: 'active' });
    }
    await setDoc(doc(db, 'requests', 'open'), pending());
    await setDoc(doc(db, 'offers', 'o1'), { requestId: 'open', artisanId: 'art', customerId: 'cust', status: 'PENDING', price: 100 });
    await setDoc(doc(db, 'requests', 'hired'), pending({ status: 'ACCEPTED', acceptedArtisanId: 'art', acceptedOfferId: 'o2' }));
    await setDoc(doc(db, 'offers', 'o2'), { requestId: 'hired', artisanId: 'art', customerId: 'cust', status: 'ACCEPTED', price: 90 });
    await setDoc(doc(db, 'requests', 'gone'), pending({ status: 'CANCELLED', cancelReason: 'EXPIRED' }));
    await setDoc(doc(db, 'offers', 'o3'), { requestId: 'gone', artisanId: 'art', customerId: 'cust', status: 'PENDING', price: 80 });
    await setDoc(doc(db, 'requests', 'stale'), pending({ status: 'WORKING', acceptedArtisanId: 'art', updatedAt: now - 49 * HOUR }));
    // One job at a time: art is hired for "hired" (in progress); art2 is free.
    await setDoc(doc(db, 'artisanProfiles', 'art'), { uid: 'art', bio: '', verificationStatus: 'approved', premium: false, activeJob: 'hired' });
    await setDoc(doc(db, 'artisanProfiles', 'art2'), { uid: 'art2', bio: '', verificationStatus: 'approved', premium: false });
    await setDoc(doc(db, 'offers', 'o4'), { requestId: 'open', artisanId: 'art2', customerId: 'cust', status: 'PENDING', price: 110 });
    await setDoc(doc(db, 'requests', 'open2'), pending({ notifiedArtisanIds: ['art', 'art2'] }));
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();

test('an artisan reads only the requests sent to them, or the ones they were hired for', async () => {
  await assertSucceeds(getDoc(doc(as('art'), 'requests', 'open')));
  await assertFails(getDoc(doc(as('art2'), 'requests', 'open')));
  await assertSucceeds(getDocs(query(collection(as('art'), 'requests'), where('notifiedArtisanIds', 'array-contains', 'art'))));
  // The app's query (open AND sent to me): also passes the rules before these.
  await assertSucceeds(getDocs(query(collection(as('art'), 'requests'), where('status', '==', 'PENDING'), where('notifiedArtisanIds', 'array-contains', 'art'))));
  await assertSucceeds(getDocs(query(collection(as('art'), 'requests'), where('acceptedArtisanId', '==', 'art'))));
  // Every open request in the area, with the customers' locations: no.
  await assertFails(getDocs(query(collection(as('art2'), 'requests'), where('status', '==', 'PENDING'))));
  await assertSucceeds(getDoc(doc(as('cust'), 'requests', 'open')));
  await assertFails(getDoc(doc(as('cust2'), 'requests', 'open')));
});

// The customer's hiring, as the app writes it: the offer, the request, and
// the job recorded on the artisan's profile.
const hire = (db, offerId, artisanId, requestId = 'open', { profile = true } = {}) => {
  const batch = writeBatch(db);
  batch.update(doc(db, 'offers', offerId), { status: 'ACCEPTED' });
  batch.update(doc(db, 'requests', requestId), { status: 'ACCEPTED', acceptedOfferId: offerId, acceptedArtisanId: artisanId, updatedAt: Date.now() });
  if (profile) batch.update(doc(db, 'artisanProfiles', artisanId), { activeJob: requestId });
  return batch.commit();
};
const quote = (uid, requestId) =>
  setDoc(doc(as(uid), 'offers', `q_${uid}_${requestId}`), { requestId, artisanId: uid, customerId: 'cust', status: 'PENDING', price: 100 });

test('the customer accepts an offer on a request still waiting for offers', async () => {
  // The job has to be recorded on the artisan's profile with it.
  await assertFails(hire(as('cust'), 'o4', 'art2', 'open', { profile: false }));
  await assertSucceeds(hire(as('cust'), 'o4', 'art2'));
});

test('one job at a time: an artisan with a job in progress is not hired again and sends no offers', async () => {
  // art is on "hired": their open offer can't be taken, and they can't quote.
  await assertFails(hire(as('cust'), 'o1', 'art'));
  await assertFails(quote('art', 'open2'));
  await assertSucceeds(quote('art2', 'open2'));
  // Once the job is finished, they are free again.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'requests', 'hired'), { status: 'COMPLETED' }));
  await assertSucceeds(quote('art', 'open2'));
  await assertSucceeds(hire(as('cust'), 'o1', 'art'));
});

test('a job left 48 hours since its last change no longer keeps the artisan busy', async () => {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'artisanProfiles', 'art'), { activeJob: 'stale' }));
  await assertSucceeds(quote('art', 'open2'));
});

test("the current job is set only by the customer's hiring, never by hand", async () => {
  // Not by the artisan (freeing themselves or otherwise)…
  await assertFails(updateDoc(doc(as('art'), 'artisanProfiles', 'art'), { activeJob: '' }));
  await assertFails(updateDoc(doc(as('art2'), 'artisanProfiles', 'art2'), { activeJob: 'open' }));
  await assertSucceeds(updateDoc(doc(as('art2'), 'artisanProfiles', 'art2'), { bio: 'Plumber' }));
  // …nor by a customer outside a hiring, nor by someone else's customer.
  await assertFails(updateDoc(doc(as('cust'), 'artisanProfiles', 'art2'), { activeJob: 'open' }));
  await assertFails(hire(as('cust2'), 'o4', 'art2'));
});

test("the featured badge and what keeps it are the server's: an artisan can't write them", async () => {
  const db = as('art2');
  const at = Date.now();
  for (const patch of [
    { featured: true },
    { featuredSince: at },
    { featuredWarnedAt: null },
    { featuredLostAt: null },
    { recentJobs: 9 },
    { recentCancels: 0 },
  ]) {
    await assertFails(updateDoc(doc(db, 'artisanProfiles', 'art2'), patch));
  }
  // Nor clear a warning the server wrote, while editing their bio.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'artisanProfiles', 'art2'), { featured: true, featuredWarnedAt: at, recentJobs: 1 }));
  await assertFails(updateDoc(doc(db, 'artisanProfiles', 'art2'), { bio: 'Plumber', featuredWarnedAt: null }));
  await assertSucceeds(updateDoc(doc(db, 'artisanProfiles', 'art2'), { bio: 'Plumber' }));
  // A new profile starts without them.
  await assertFails(setDoc(doc(as('friend'), 'artisanProfiles', 'friend'), { uid: 'friend', verificationStatus: 'unsubmitted', premium: false, recentJobs: 5 }));
  await assertSucceeds(setDoc(doc(as('friend'), 'artisanProfiles', 'friend'), { uid: 'friend', verificationStatus: 'unsubmitted', premium: false, completedJobs: 0 }));
  // The time a hired artisan called a job off is stamped by the server only.
  await assertFails(updateDoc(doc(as('art'), 'requests', 'hired'), { status: 'CANCELLED', cancelledBy: 'art', cancelledAt: 1, updatedAt: at }));
});

test('no offer can be accepted on a cancelled or expired request', async () => {
  const db = as('cust');
  await assertFails(updateDoc(doc(db, 'offers', 'o3'), { status: 'ACCEPTED' }));
  await assertFails(updateDoc(doc(db, 'requests', 'gone'), { status: 'ACCEPTED', acceptedOfferId: 'o3', acceptedArtisanId: 'art', updatedAt: Date.now() }));
});

test('a customer cannot fake a finished job for an artisan (fake ratings, featured badge)', async () => {
  const db = as('cust');
  await assertFails(updateDoc(doc(db, 'requests', 'open'), { status: 'COMPLETED', acceptedArtisanId: 'friend', updatedAt: Date.now() }));
  // Nor hire someone who never quoted (no such offer).
  await assertFails(updateDoc(doc(db, 'requests', 'open'), { status: 'ACCEPTED', acceptedOfferId: 'o1', acceptedArtisanId: 'friend', updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(db, 'requests', 'open'), { status: 'ACCEPTED', acceptedOfferId: 'nope', acceptedArtisanId: 'friend', updatedAt: Date.now() }));
  // Nor rate them afterwards, as the request never finished.
  await assertFails(setDoc(doc(db, 'reviews', 'open_cust'), { requestId: 'open', authorId: 'cust', targetId: 'friend', rating: 5 }));
  // Nor rewrite the request in other ways.
  await assertFails(updateDoc(doc(db, 'requests', 'hired'), { status: 'COMPLETED', updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(db, 'requests', 'hired'), { acceptedArtisanId: 'friend' }));
});

test('cancelling: the customer any time before work starts, the hired artisan once hired, signed with who did it', async () => {
  await assertSucceeds(updateDoc(doc(as('cust'), 'requests', 'open'), { status: 'CANCELLED', cancelledBy: 'cust', cancelChoice: null, cancelNote: null, updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('cust'), 'requests', 'hired'), { status: 'CANCELLED', cancelledBy: 'art', updatedAt: Date.now() }));
  await assertSucceeds(updateDoc(doc(as('art'), 'requests', 'hired'), { status: 'CANCELLED', cancelledBy: 'art', cancelChoice: 'busy', cancelNote: null, updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('art'), 'requests', 'stale'), { status: 'CANCELLED', cancelledBy: 'art', updatedAt: Date.now() }));
});

test('the hired artisan moves the job on one step at a time, and nothing else', async () => {
  const db = as('art');
  await assertFails(updateDoc(doc(db, 'requests', 'hired'), { status: 'COMPLETED', updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(db, 'requests', 'hired'), { status: 'ON_THE_WAY', customerId: 'art', updatedAt: Date.now() }));
  await assertSucceeds(updateDoc(doc(db, 'requests', 'hired'), { status: 'ON_THE_WAY', updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('art2'), 'requests', 'hired'), { status: 'WORKING', updatedAt: Date.now() }));
});

test('a job left unfinished completes after 48 hours, not before', async () => {
  await assertSucceeds(updateDoc(doc(as('cust'), 'requests', 'stale'), { status: 'COMPLETED', completedAt: Date.now(), updatedAt: Date.now(), autoCompleted: true }));
  await assertFails(updateDoc(doc(as('cust'), 'requests', 'hired'), { status: 'COMPLETED', completedAt: Date.now(), updatedAt: Date.now(), autoCompleted: true }));
});

test('an artisan who quoted bumps the offer count by exactly one', async () => {
  await assertSucceeds(updateDoc(doc(as('art2'), 'requests', 'open'), { offerCount: 2, updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('art2'), 'requests', 'open'), { offerCount: 5, updatedAt: Date.now() }));
});

test('offers: the customer decides, but never changes the price; the artisan only withdraws an open one', async () => {
  await assertFails(updateDoc(doc(as('cust'), 'offers', 'o1'), { price: 1 }));
  await assertSucceeds(updateDoc(doc(as('cust'), 'offers', 'o1'), { status: 'REJECTED', closedReason: 'REJECTED_BY_CUSTOMER', rejectChoice: 'price', rejectNote: null }));
  await assertFails(updateDoc(doc(as('art'), 'offers', 'o2'), { status: 'WITHDRAWN' }));
  await assertFails(updateDoc(doc(as('art'), 'offers', 'o3'), { status: 'WITHDRAWN', price: 1 }));
});

test('a new request starts clean: no artisan hired, no dispatch', async () => {
  const db = as('cust');
  await assertSucceeds(setDoc(doc(db, 'requests', 'new1'), { customerId: 'cust', status: 'PENDING', title: 'Paint', description: 'Two rooms', offerCount: 0, createdAt: now, updatedAt: now }));
  await assertFails(setDoc(doc(db, 'requests', 'new2'), { customerId: 'cust', status: 'PENDING', title: 'Paint', description: 'Two rooms', offerCount: 0, acceptedArtisanId: 'friend', createdAt: now, updatedAt: now }));
});
