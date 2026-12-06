import type { AppUser, Offer, Review, Service, ServiceRequest, ChatMessage, ArtisanProfile, GeoLocation, Conversation, RequestStatus, JobHistory, SupportContacts } from '@/types';
import {
  MOCK_ARTISANS,
  MOCK_ARTISAN_PROFILE,
  MOCK_CUSTOMER,
  MOCK_MESSAGES,
  MOCK_OFFERS,
  MOCK_PAST_CUSTOMERS,
  MOCK_REQUESTS,
  MOCK_REVIEWS,
  MOCK_SERVICES,
} from './data';
import { ACTIVE_STATUSES, ArtisanBusyError, NEXT_STATUS, RequestClosedError, canCancelRequest, isChatOpen, isOverdue } from '@/lib/requestRules';
import { sortOffers } from '@/lib/dispatch';
import { completedRecord, historyLists, rejectedRecord } from '@/lib/jobHistory';
import { kv } from '@/lib/mmkv';
import { hasAccount, useAuth } from '@/store/auth';
import type { Reason } from '@/lib/reasons';

/** Who is signed in to the demo (read when called: the store is created after this module). */
const currentUid = () => useAuth.getState().user?.uid ?? null;

// In-memory mutable stores so the app behaves like a real backend during a session.
let requests = [...MOCK_REQUESTS];
let offers = [...MOCK_OFFERS];
let messages = [...MOCK_MESSAGES];
/** Chats deleted on this device (demo): requestId → when. */
const hiddenChats: Record<string, number> = {};
// The demo artisan's "available" switch (for this session).
let demoAvailable = true;
// Reviews the user submitted are kept on the device. Everything else here resets
// on reload, but ratings can't: the mandatory-review gate would otherwise ask
// for the same rating again after every app launch or language switch.
const SUBMITTED_REVIEWS_KEY = 'qareeb.mock.submittedReviews';
let reviews: Review[] = [...(kv.get<Review[]>(SUBMITTED_REVIEWS_KEY) ?? []), ...MOCK_REVIEWS];

const delay = (ms = 450) => new Promise((r) => setTimeout(r, ms));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

/**
 * Completes active jobs the artisan never finished (see AUTO_COMPLETE_HOURS).
 * Runs before every read, standing in for the scheduled job a real backend
 * would use.
 */
function autoCompleteOverdue() {
  const now = Date.now();
  requests = requests.map((r) =>
    isOverdue(r, now) ? { ...r, status: 'COMPLETED', completedAt: now, updatedAt: now, autoCompleted: true } : r,
  );
}

/** The artisan has a job in progress (one job at a time). */
function hasJobInProgress(artisanId: string): boolean {
  autoCompleteOverdue();
  return requests.some((r) => r.acceptedArtisanId === artisanId && ACTIVE_STATUSES.includes(r.status));
}

export const mockApi = {
  async getCurrentUser(): Promise<AppUser> {
    await delay(200);
    return clone(MOCK_CUSTOMER);
  },

  async getServices(categoryId?: string): Promise<Service[]> {
    await delay();
    return clone(categoryId ? MOCK_SERVICES.filter((s) => s.categoryId === categoryId) : MOCK_SERVICES);
  },

  async getService(id: string): Promise<Service | undefined> {
    await delay(250);
    return clone(MOCK_SERVICES.find((s) => s.id === id));
  },

  async getArtisan(id: string): Promise<{ user: AppUser; profile: ArtisanProfile } | undefined> {
    await delay(300);
    const user = MOCK_ARTISANS.find((a) => a.uid === id) ?? MOCK_ARTISANS[0];
    return clone({ user, profile: { ...MOCK_ARTISAN_PROFILE, uid: user.uid, rating: user.rating, ratingCount: user.ratingCount, available: demoAvailable } });
  },

  /** Demo: the sample artisan (art_1, 214 jobs) is the featured one. */
  async getFeaturedArtisanIds(): Promise<string[]> {
    return ['art_1'];
  },

  async getRecommendedArtisans(): Promise<AppUser[]> {
    await delay();
    return clone([...MOCK_ARTISANS].sort((a, b) => b.rating - a.rating));
  },

  async getMyRequests(customerId: string): Promise<ServiceRequest[]> {
    await delay();
    autoCompleteOverdue();
    return clone(requests.filter((r) => r.customerId === customerId).sort((a, b) => b.createdAt - a.createdAt));
  },

  async getRequest(id: string): Promise<ServiceRequest | undefined> {
    await delay(250);
    autoCompleteOverdue();
    return clone(requests.find((r) => r.id === id));
  },

  async getNearbyRequests(): Promise<ServiceRequest[]> {
    await delay();
    autoCompleteOverdue();
    if (!demoAvailable) return [];
    // A request whose customer turned down this artisan's offer is gone from
    // their list (the offer is under My offers, cancelled).
    const me = currentUid();
    const turnedDown = new Set(offers.filter((o) => o.artisanId === me && o.status === 'REJECTED').map((o) => o.requestId));
    return clone(requests.filter((r) => r.status === 'PENDING' && !turnedDown.has(r.id)));
  },

  async createRequest(input: Omit<ServiceRequest, 'id' | 'status' | 'offerCount' | 'createdAt' | 'updatedAt'>): Promise<ServiceRequest> {
    await delay(700);
    const req: ServiceRequest = {
      ...input,
      id: uid('req'),
      status: 'PENDING',
      offerCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    requests = [req, ...requests];
    return clone(req);
  },

  async getOffers(requestId: string): Promise<Offer[]> {
    await delay();
    // Demo: the sample artisan (art_1, 214 jobs) is the featured one.
    return clone(sortOffers(offers.filter((o) => o.requestId === requestId).map((o) => ({ ...o, artisanFeatured: o.artisanId === 'art_1' }))));
  },

  async acceptOffer(offerId: string): Promise<void> {
    await delay(500);
    const offer = offers.find((o) => o.id === offerId);
    if (!offer) return;
    if (offer.status === 'WITHDRAWN' && offer.closedReason === 'ARTISAN_BUSY') throw new ArtisanBusyError();
    if (requests.find((r) => r.id === offer.requestId)?.status !== 'PENDING' || offer.status !== 'PENDING') throw new RequestClosedError();
    // One job at a time: an artisan with a job in progress can't be hired again.
    if (hasJobInProgress(offer.artisanId)) throw new ArtisanBusyError();
    offers = offers.map((o) =>
      o.requestId === offer.requestId
        ? o.id === offerId
          ? { ...o, status: 'ACCEPTED' }
          : { ...o, status: 'REJECTED', closedReason: 'OTHER_ACCEPTED' }
        : o,
    );
    requests = requests.map((r) =>
      r.id === offer.requestId
        ? { ...r, status: 'ACCEPTED', acceptedOfferId: offerId, acceptedArtisanId: offer.artisanId, updatedAt: Date.now() }
        : r,
    );
    // Their offers still waiting on other requests are taken back (as Cloud Functions do).
    const withdrawn = new Set(offers.filter((o) => o.artisanId === offer.artisanId && o.status === 'PENDING').map((o) => o.requestId));
    offers = offers.map((o) =>
      o.artisanId === offer.artisanId && o.status === 'PENDING' ? { ...o, status: 'WITHDRAWN', closedReason: 'ARTISAN_BUSY' } : o,
    );
    requests = requests.map((r) => (withdrawn.has(r.id) && r.status === 'PENDING' ? { ...r, offerCount: Math.max(0, r.offerCount - 1) } : r));
  },

  // Either party can call off a request while it hasn't started yet. Any offers
  // still open on it are closed out at the same time.
  async cancelRequest(requestId: string, reason?: Reason): Promise<void> {
    await delay(400);
    const target = requests.find((r) => r.id === requestId);
    if (!target || !canCancelRequest(target.status)) return;
    requests = requests.map((r) =>
      r.id === requestId
        ? { ...r, status: 'CANCELLED', cancelledBy: currentUid(), cancelChoice: reason?.choice, cancelNote: reason?.note, updatedAt: Date.now() }
        : r,
    );
    offers = offers.map((o) =>
      o.requestId !== requestId
        ? o
        : o.status === 'PENDING'
          ? { ...o, status: 'REJECTED', requestStatus: 'CANCELLED', closedReason: 'REQUEST_CANCELLED', requestCancelChoice: reason?.choice, requestCancelNote: reason?.note }
          : o.status === 'ACCEPTED'
            ? { ...o, requestStatus: 'CANCELLED' }
            : o,
    );
  },

  async rejectOffer(offerId: string, reason?: Reason): Promise<void> {
    await delay(300);
    offers = offers.map((o) =>
      o.id === offerId ? { ...o, status: 'REJECTED', closedReason: 'REJECTED_BY_CUSTOMER', rejectChoice: reason?.choice, rejectNote: reason?.note } : o,
    );
  },

  async submitOffer(input: Omit<Offer, 'id' | 'status' | 'createdAt'>): Promise<Offer> {
    await delay(600);
    // One job at a time: no offers while a job is in progress.
    if (hasJobInProgress(input.artisanId)) throw new ArtisanBusyError();
    const offer: Offer = { ...input, id: uid('off'), status: 'PENDING', createdAt: Date.now() };
    offers = [offer, ...offers];
    requests = requests.map((r) => (r.id === input.requestId ? { ...r, offerCount: r.offerCount + 1 } : r));
    return clone(offer);
  },

  /** The artisan changes their price before the job is completed. */
  async updateOfferPrice(offerId: string, price: number): Promise<void> {
    await delay(300);
    offers = offers.map((o) => (o.id === offerId ? { ...o, price } : o));
  },

  async getReviews(targetId: string): Promise<Review[]> {
    await delay();
    return clone(reviews.filter((r) => r.targetId === targetId));
  },

  /** Public profile of any user — used to show who is being rated. */
  async getUser(uid: string): Promise<AppUser | undefined> {
    await delay(200);
    return clone([MOCK_CUSTOMER, ...MOCK_PAST_CUSTOMERS, ...MOCK_ARTISANS].find((u) => u.uid === uid));
  },

  /**
   * The first completed request this user took part in but hasn't rated yet.
   * Rating is mandatory: while one exists, the app sends the user to review it.
   */
  async getPendingReview(uid: string, role: 'customer' | 'artisan'): Promise<ServiceRequest | null> {
    await delay(200);
    autoCompleteOverdue();
    const rated = new Set(reviews.filter((r) => r.authorId === uid).map((r) => r.requestId));
    const pending = requests
      .filter((r) => r.status === 'COMPLETED' && !rated.has(r.id))
      .filter((r) => (role === 'customer' ? r.customerId === uid : r.acceptedArtisanId === uid))
      .sort((a, b) => a.updatedAt - b.updatedAt)[0];
    return pending ? clone(pending) : null;
  },

  async hasReviewed(requestId: string, authorId: string): Promise<boolean> {
    await delay(150);
    return reviews.some((r) => r.requestId === requestId && r.authorId === authorId);
  },

  async submitReview(input: Omit<Review, 'id' | 'createdAt'>): Promise<Review> {
    await delay(500);
    // One review per person per request.
    const existing = reviews.find((r) => r.requestId === input.requestId && r.authorId === input.authorId);
    if (existing) return clone(existing);
    const review: Review = { ...input, id: uid('rev'), createdAt: Date.now() };
    reviews = [review, ...reviews];
    kv.set(SUBMITTED_REVIEWS_KEY, [review, ...(kv.get<Review[]>(SUBMITTED_REVIEWS_KEY) ?? [])]);
    return clone(review);
  },

  /** Record a (simulated) subscription purchase. The mock keeps plans on the
   *  device via the subscription store, so there is nothing more to store. */
  async recordSubscription(_record: {
    artisanId: string;
    planId: string;
    planName?: { ar: string; en: string };
    amount: number;
    brand?: string;
    last4?: string;
    transactionId?: string;
    activatedAt: number;
    expiresAt: number;
  }): Promise<string | undefined> {
    await delay(200);
    return undefined;
  },

  async cancelSubscription(_docId: string, _cancelledAt: number): Promise<void> {
    await delay(200);
  },

  /** Save the user's location (the session store already holds it locally). */
  async updateUserLocation(_uid: string, _location: GeoLocation): Promise<void> {
    await delay(150);
  },

  /** Save which services the artisan offers (the mock keeps them on the device). */
  async updateArtisanServices(_uid: string, _serviceIds: string[], _categoryIds: string[]): Promise<void> {
    await delay(150);
  },

  /** Support contacts are set in the admin dashboard; the demo has none. */
  async getSupportContacts(): Promise<SupportContacts> {
    return {};
  },

  /** The dashboard switch: an unavailable artisan gets no new requests. */
  async setAvailable(_uid: string, available: boolean): Promise<void> {
    await delay(150);
    demoAvailable = available;
  },

  /** The "About" text on the artisan's public profile. */
  async setBio(_uid: string, bio: string): Promise<void> {
    await delay(150);
    MOCK_ARTISAN_PROFILE.bio = bio;
  },

  /** Store how many jobs the artisan finished (the demo keeps its sample figure). */

  async getMessages(requestId: string): Promise<ChatMessage[]> {
    await delay(250);
    const since = hiddenChats[requestId] ?? 0;
    return clone(messages.filter((m) => m.requestId === requestId && m.createdAt > since).sort((a, b) => a.createdAt - b.createdAt));
  },

  /** Deletes a chat for this user only (see firebase-api). */
  async hideConversation(_uid: string, requestId: string): Promise<void> {
    await delay(150);
    hiddenChats[requestId] = Date.now();
  },

  /** The user opened the chat: the other side's messages are marked read (see firebase-api). */
  async markChatRead(requestId: string, uid: string): Promise<void> {
    await delay(100);
    messages = messages.map((m) => (m.requestId === requestId && m.senderId !== uid && !m.read ? { ...m, read: true } : m));
  },

  async sendMessage(requestId: string, msg: Omit<ChatMessage, 'id' | 'read' | 'createdAt'>): Promise<ChatMessage> {
    await delay(150);
    const req = requests.find((r) => r.id === requestId);
    // The thread closes when the job ends.
    if (!req || !isChatOpen(req.status)) throw new Error('chat-closed');
    const m: ChatMessage = { ...msg, mediaUrl: msg.mediaUrls?.[0] ?? msg.mediaUrl, requestId, id: uid('m'), read: false, createdAt: Date.now() };
    messages = [...messages, m];
    return clone(m);
  },

  /** Deletes a message for everyone (its sender, while the chat is open; see firebase-api). */
  async deleteMessageForAll(requestId: string, messageId: string): Promise<void> {
    await delay(150);
    const req = requests.find((r) => r.id === requestId);
    if (!req || !isChatOpen(req.status)) throw new Error('chat-closed');
    messages = messages.map((m) =>
      m.id === messageId ? { id: m.id, requestId: m.requestId, senderId: m.senderId, type: m.type, read: m.read, createdAt: m.createdAt, replyTo: m.replyTo, deleted: true } : m,
    );
  },

  /** Every chat the user is part of: one per request with an assigned artisan. */
  async getConversations(userId: string, role: 'customer' | 'artisan'): Promise<Conversation[]> {
    await delay(250);
    autoCompleteOverdue();
    return clone(
      requests
        .filter((r) => r.acceptedArtisanId && (role === 'customer' ? r.customerId === userId : r.acceptedArtisanId === userId))
        .map((r) => {
          const thread = messages.filter((m) => m.requestId === r.id && m.createdAt > (hiddenChats[r.id] ?? 0)).sort((a, b) => a.createdAt - b.createdAt);
          return {
            request: r,
            otherUserId: role === 'customer' ? r.acceptedArtisanId! : r.customerId,
            lastMessage: thread[thread.length - 1],
          };
        })
        .filter((c) => !hiddenChats[c.request.id] || c.lastMessage)
        .sort((a, b) => (b.lastMessage?.createdAt ?? b.request.updatedAt) - (a.lastMessage?.createdAt ?? a.request.updatedAt)),
    );
  },

  /** Jobs assigned to an artisan that are still in progress. */
  async getArtisanJobs(artisanId: string): Promise<ServiceRequest[]> {
    await delay(250);
    autoCompleteOverdue();
    return clone(
      requests
        .filter((r) => r.acceptedArtisanId === artisanId && ['ACCEPTED', 'ON_THE_WAY', 'WORKING'].includes(r.status))
        .sort((a, b) => b.createdAt - a.createdAt),
    );
  },

  /** The assigned artisan moves the job one step on: on the way → working → done. */
  async updateRequestStatus(requestId: string, status: RequestStatus): Promise<void> {
    await delay(350);
    const now = Date.now();
    requests = requests.map((r) =>
      r.id === requestId && NEXT_STATUS[r.status] === status
        ? { ...r, status, updatedAt: now, ...(status === 'COMPLETED' ? { completedAt: now } : {}) }
        : r,
    );
  },

  /** Every offer this artisan has sent, newest first. */
  async getArtisanOffers(artisanId: string): Promise<Offer[]> {
    await delay(250);
    return clone(
      offers
        .filter((o) => o.artisanId === artisanId)
        .map((o) => {
          const r = requests.find((x) => x.id === o.requestId);
          return { ...o, requestTitle: o.requestTitle ?? r?.title, categoryId: o.categoryId ?? r?.categoryId, requestStatus: r?.status ?? o.requestStatus };
        })
        .sort((a, b) => b.createdAt - a.createdAt),
    );
  },

  /** The artisan's finished jobs and the offers customers turned down. */
  async getJobHistory(artisanId: string): Promise<JobHistory> {
    await delay(300);
    autoCompleteOverdue();
    const completed = requests
      .filter((r) => r.acceptedArtisanId === artisanId && r.status === 'COMPLETED')
      .map((r) =>
        completedRecord(
          r,
          offers.find((o) => o.id === r.acceptedOfferId),
          reviews.find((v) => v.requestId === r.id && v.authorId === r.customerId),
        ),
      );
    const rejected = offers
      .filter((o) => {
        if (o.artisanId !== artisanId) return false;
        if (o.status === 'REJECTED') return true;
        // A job taken and then cancelled.
        return o.status === 'ACCEPTED' && requests.find((r) => r.id === o.requestId)?.status === 'CANCELLED';
      })
      .map((o) => rejectedRecord(o, requests.find((r) => r.id === o.requestId)));
    return clone(historyLists(completed, rejected));
  },

  /** Whether a number already has an account of this type (one customer and one artisan account per number). */
  async isPhoneRegistered(phone: string, role: 'customer' | 'artisan'): Promise<boolean> {
    await delay(300);
    return hasAccount(phone, role);
  },

  /**
   * A job on which this customer hired that artisan (or this artisan was
   * hired by that customer), or null: a complaint needs one (see firebase-api).
   */
  async getSharedJobId(uid: string, role: 'customer' | 'artisan', otherId: string): Promise<string | null> {
    await delay(100);
    const job = requests.find((r) =>
      role === 'customer' ? r.customerId === uid && r.acceptedArtisanId === otherId : r.acceptedArtisanId === uid && r.customerId === otherId,
    );
    return job?.id ?? null;
  },
};
