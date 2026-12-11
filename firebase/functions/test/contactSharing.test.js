// Runs against the Firestore emulator:
//   firebase emulators:exec --only auth,firestore "cd functions && npm test"
// A third blocked phone number / link in one chat becomes a complaint about
// the person who tried, for the team only; once per person per chat.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const { reportContactSharing } = await import('../src/contactSharing.js');
initializeApp({ projectId: 'demo-contact' });
const db = getFirestore();
const rejects = (p, code) => assert.rejects(p, (e) => e.code === code);

before(async () => {
  await db.doc('users/cs_cust').set({ uid: 'cs_cust', role: 'customer', fullName: 'ليلى' });
  await db.doc('users/cs_art').set({ uid: 'cs_art', role: 'artisan', fullName: 'عمر' });
  await db.doc('requests/cs_job').set({ customerId: 'cs_cust', acceptedArtisanId: 'cs_art', status: 'WORKING', title: 'تسريب' });
});

test('only a signed-in party of the chat, about themselves', async () => {
  await rejects(reportContactSharing(db, null, { requestId: 'cs_job' }), 'unauthenticated');
  await rejects(reportContactSharing(db, { uid: 'cs_art' }, {}), 'invalid-argument');
  await rejects(reportContactSharing(db, { uid: 'cs_art' }, { requestId: 'a/b' }), 'invalid-argument');
  await rejects(reportContactSharing(db, { uid: 'cs_art' }, { requestId: 'nope' }), 'not-found');
  await rejects(reportContactSharing(db, { uid: 'someone' }, { requestId: 'cs_job' }), 'permission-denied');
});

test('the complaint names the person and the job, from the system, once per chat', async () => {
  assert.deepEqual(await reportContactSharing(db, { uid: 'cs_art' }, { requestId: 'cs_job' }, 1000), { reported: true });
  const c = (await db.doc('complaints/contact_cs_job_cs_art').get()).data();
  assert.equal(c.reporterId, 'system');
  assert.equal(c.targetId, 'cs_art');
  assert.equal(c.targetName, 'عمر');
  assert.equal(c.targetRole, 'artisan');
  assert.equal(c.requestTitle, 'تسريب');
  assert.equal(c.reason, 'contact_sharing');
  assert.equal(c.status, 'open');
  assert.equal(c.createdAt, 1000);
  assert.deepEqual(await reportContactSharing(db, { uid: 'cs_art' }, { requestId: 'cs_job' }), { reported: false });
  // The customer is reported separately.
  assert.deepEqual(await reportContactSharing(db, { uid: 'cs_cust' }, { requestId: 'cs_job' }), { reported: true });
  assert.equal((await db.doc('complaints/contact_cs_job_cs_cust').get()).get('targetRole'), 'customer');
  const all = await db.collection('complaints').where('reason', '==', 'contact_sharing').get();
  assert.equal(all.size, 2);
});
