// Contact details in the chat: the app does not send a message with a phone
// number, a link or a social account, and tells the sender. After the third
// such attempt in one chat, it calls this, and the team sees it as a
// complaint about that person on the dashboard's Complaints page (one per
// person per chat). Only the caller can be reported this way, so nobody can
// file it against someone else.
import { HttpsError } from 'firebase-functions/v2/https';

export const CONTACT_SHARING_REASON = 'contact_sharing';

/**
 * `caller` is the signed-in user ({ uid }) or null; `data` is { requestId }.
 * Returns { reported: true } the first time, { reported: false } when this
 * chat's complaint about the caller already exists.
 */
export async function reportContactSharing(db, caller, data, now = Date.now()) {
  if (!caller?.uid) throw new HttpsError('unauthenticated', 'sign-in');
  const requestId = data?.requestId;
  if (typeof requestId !== 'string' || !requestId || requestId.length > 128 || requestId.includes('/')) {
    throw new HttpsError('invalid-argument', 'requestId');
  }
  const snap = await db.collection('requests').doc(requestId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'request');
  const r = snap.data();
  const role = r.customerId === caller.uid ? 'customer' : r.acceptedArtisanId === caller.uid ? 'artisan' : null;
  if (!role) throw new HttpsError('permission-denied', 'not-a-party');

  const user = (await db.collection('users').doc(caller.uid).get()).data() ?? {};
  const ref = db.collection('complaints').doc(`contact_${requestId}_${caller.uid}`);
  try {
    await ref.create({
      // Raised by the app, not by a person: only the team reads it.
      reporterId: 'system',
      reporterName: 'التطبيق (تلقائي)',
      reporterRole: 'system',
      reporterPhone: null,
      targetId: caller.uid,
      targetName: user.fullName ?? '',
      targetRole: role,
      requestId,
      requestTitle: r.title ?? null,
      reason: CONTACT_SHARING_REASON,
      details: 'حاول مشاركة رقم تلفون أو رابط في المحادثة 3 مرات، ومنعها التطبيق.',
      status: 'open',
      automatic: true,
      createdAt: now,
    });
    return { reported: true };
  } catch (e) {
    // Already reported for this chat (code 6: ALREADY_EXISTS).
    if (e?.code === 6 || /already exists/i.test(String(e?.message))) return { reported: false };
    throw e;
  }
}
