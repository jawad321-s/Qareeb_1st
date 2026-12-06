import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { qk } from '@/lib/queryClient';
import type { AppUser, GeoLocation, Offer, RequestStatus, Review, ServiceRequest, ChatMessage } from '@/types';
import { distanceKm } from '@/lib/geo';
import { isChatOpen } from '@/lib/requestRules';
import { useCatalog } from '@/store/catalog';
import type { Reason } from '@/lib/reasons';

/** The service catalog (every category's services). */
export function useServices() {
  // Rebuilt whenever the admin renames, hides or adds a service.
  const overrides = useCatalog((s) => s.overrides);
  const custom = useCatalog((s) => s.custom);
  const query = useQuery({ queryKey: qk.services(), queryFn: () => api.getServices() });
  const { refetch } = query;
  useEffect(() => {
    refetch();
  }, [overrides, custom, refetch]);
  return query;
}

export function useArtisan(id: string) {
  // React Query refuses `undefined` as data, so "not found" is kept as null.
  return useQuery({ queryKey: qk.artisan(id), queryFn: async () => (await api.getArtisan(id)) ?? null, enabled: !!id });
}

const toSet = (ids: string[]) => new Set(ids);

/** Artisans featured now, read once every few minutes for the gold frame on their photo. */
export function useFeaturedArtisans() {
  return useQuery({
    queryKey: ['featuredArtisans'],
    queryFn: () => api.getFeaturedArtisanIds().catch(() => [] as string[]),
    select: toSet,
    staleTime: 5 * 60_000,
  });
}

/** Whether this user is a featured artisan (false for customers and while loading). */
export function useIsFeatured(uid?: string | null) {
  const { data } = useFeaturedArtisans();
  return !!uid && !!data?.has(uid);
}

export function useRecommendedArtisans() {
  return useQuery({ queryKey: ['recommendedArtisans'], queryFn: () => api.getRecommendedArtisans() });
}

export function useMyRequests(customerId: string) {
  return useQuery({
    queryKey: qk.requests(customerId),
    queryFn: () => api.getMyRequests(customerId),
    enabled: !!customerId,
    // Offers arriving, jobs moving along, a request expiring: shown as they happen.
    refetchInterval: 8000,
    staleTime: 0,
  });
}

export function useRequest(id: string) {
  return useQuery({
    queryKey: qk.request(id),
    queryFn: async () => (await api.getRequest(id)) ?? null,
    enabled: !!id,
    refetchInterval: 6000,
    staleTime: 0,
  });
}

export type NearbyRequest = ServiceRequest & { distanceKm?: number };

/**
 * Open requests for an artisan, newest first, each with its distance from the
 * artisan's saved location (when there is one).
 */
export function useNearbyRequests(artisanId: string, origin?: GeoLocation | null) {
  return useQuery({
    queryKey: qk.nearbyRequests(artisanId),
    queryFn: () => api.getNearbyRequests(),
    // The radius widens with time and new requests arrive — keep it fresh.
    refetchInterval: 30_000,
    staleTime: 0,
    select: (list): NearbyRequest[] =>
      list
        .map((r) => ({ ...r, distanceKm: origin && r.location ? distanceKm(origin, r.location) : undefined }))
        .sort((a, b) => b.createdAt - a.createdAt),
  });
}

/** How to reach support (set in the admin dashboard → Settings). */
export function useSupportContacts() {
  return useQuery({ queryKey: ['supportContacts'], queryFn: () => api.getSupportContacts() });
}

/** The artisan's "available" switch; off stops new requests. */
export function useSetAvailable(artisanId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (available: boolean) => api.setAvailable(artisanId, available),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: qk.artisan(artisanId) }),
        qc.invalidateQueries({ queryKey: qk.nearbyRequests(artisanId) }),
      ]),
  });
}

export function useOffers(requestId: string) {
  // New offers show up while the customer is looking at the request.
  return useQuery({ queryKey: qk.offers(requestId), queryFn: () => api.getOffers(requestId), enabled: !!requestId, refetchInterval: 5000, staleTime: 0 });
}

export function useReviews(targetId: string) {
  return useQuery({ queryKey: qk.reviews(targetId), queryFn: () => api.getReviews(targetId), enabled: !!targetId });
}

/**
 * The job the signed-in user and `otherId` were matched on (an accepted
 * offer), or null. A complaint about someone is only offered with one.
 */
export function useSharedJob(me: Pick<AppUser, 'uid' | 'role'> | null | undefined, otherId: string | undefined) {
  const role = me?.role === 'customer' || me?.role === 'artisan' ? me.role : undefined;
  return useQuery({
    queryKey: ['sharedJob', me?.uid ?? '', otherId ?? ''],
    queryFn: () => api.getSharedJobId(me!.uid, role!, otherId!),
    enabled: !!me && !!role && !!otherId && me.uid !== otherId,
  });
}

export function useUser(uid: string | undefined) {
  // Unreadable or unknown users (e.g. a customer without a public profile yet) are null.
  return useQuery({ queryKey: qk.user(uid ?? ''), queryFn: async () => (await api.getUser(uid!)) ?? null, enabled: !!uid });
}

/**
 * The completed job the signed-in user still has to rate, or null. Rating is
 * mandatory on both sides: each role layout redirects to the review while this
 * returns a request.
 */
export function usePendingReview(user: Pick<AppUser, 'uid' | 'role'> | null) {
  const role = user?.role === 'artisan' ? 'artisan' : 'customer';
  return useQuery({
    queryKey: qk.pendingReview(user?.uid ?? ''),
    queryFn: () => api.getPendingReview(user!.uid, role),
    enabled: !!user,
    // Re-check now and then: a job can be auto-completed while the app is open.
    refetchInterval: 2 * 60_000,
  });
}

export function useHasReviewed(requestId: string, uid: string | undefined) {
  return useQuery({
    queryKey: qk.hasReviewed(requestId, uid ?? ''),
    queryFn: () => api.hasReviewed(requestId, uid!),
    enabled: !!requestId && !!uid,
  });
}

export function useSubmitReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Review, 'id' | 'createdAt'>) => api.submitReview(input),
    onSuccess: async (review) => {
      // Drop the pending-review answer rather than just invalidating it: the
      // role layout re-reads it on mount, and a stale cached request would
      // bounce the user straight back into the review they just submitted.
      qc.removeQueries({ queryKey: qk.pendingReview(review.authorId) });
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.hasReviewed(review.requestId, review.authorId) }),
        qc.invalidateQueries({ queryKey: qk.reviews(review.targetId) }),
      ]);
    },
  });
}

export function useMessages(requestId: string) {
  return useQuery({
    queryKey: qk.messages(requestId),
    queryFn: () => api.getMessages(requestId),
    enabled: !!requestId,
    refetchInterval: 4000,
  });
}

export function useCreateRequest(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.createRequest>[0]) => api.createRequest(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.requests(customerId) }),
  });
}

export function useAcceptOffer(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (offerId: string) => api.acceptOffer(offerId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.offers(requestId) });
      qc.invalidateQueries({ queryKey: qk.request(requestId) });
    },
  });
}

export function useRejectOffer(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ offerId, reason }: { offerId: string; reason?: Reason }) => api.rejectOffer(offerId, reason),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.offers(requestId) }),
  });
}

/**
 * Cancel a request. Available to the customer who owns it and to the artisan
 * assigned to it, while its status still allows cancelling.
 */
export function useCancelRequest(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: Reason) => api.cancelRequest(requestId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.request(requestId) });
      qc.invalidateQueries({ queryKey: qk.offers(requestId) });
      // Both sides' lists show this request, so refresh them too.
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['nearbyRequests'] });
    },
  });
}

export function useSubmitOffer(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Offer, 'id' | 'status' | 'createdAt'>) => api.submitOffer(input),
    onSuccess: (offer) => {
      qc.invalidateQueries({ queryKey: qk.offers(requestId) });
      qc.invalidateQueries({ queryKey: qk.artisanOffers(offer.artisanId) });
    },
  });
}

/** The artisan changes their price before the job is completed. */
export function useUpdateOfferPrice(requestId: string, artisanId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ offerId, price }: { offerId: string; price: number }) => api.updateOfferPrice(offerId, price),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: qk.offers(requestId) }),
        qc.invalidateQueries({ queryKey: qk.artisanOffers(artisanId) }),
        qc.invalidateQueries({ queryKey: qk.jobHistory(artisanId) }),
      ]),
  });
}

/** Deletes a chat for the signed-in user only (the other side keeps theirs). */
export function useHideConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ uid, requestId }: { uid: string; requestId: string }) => api.hideConversation(uid, requestId),
    onSuccess: (_r, { uid, requestId }) => {
      qc.invalidateQueries({ queryKey: qk.conversations(uid) });
      qc.invalidateQueries({ queryKey: qk.messages(requestId) });
    },
  });
}

/**
 * While a chat is open, the other side's messages are marked read (also new
 * ones as they arrive), and the home badge and the list follow.
 */
export function useMarkChatRead(requestId: string, uid: string | undefined, messages: ChatMessage[] | undefined) {
  const qc = useQueryClient();
  const unread = (messages ?? []).filter((m) => !m.read && m.senderId !== uid).length;
  useEffect(() => {
    if (!uid || !requestId || unread === 0) return;
    let active = true;
    api
      .markChatRead(requestId, uid)
      .then(() => {
        if (!active) return;
        qc.invalidateQueries({ queryKey: qk.messages(requestId) });
        qc.invalidateQueries({ queryKey: ['conversations'] });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [requestId, uid, unread, qc]);
}

export function useSendMessage(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (msg: Omit<ChatMessage, 'id' | 'read' | 'createdAt'>) => api.sendMessage(requestId, msg),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.messages(requestId) });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}

/** "Delete for everyone" on one of the user's own messages. */
export function useDeleteMessage(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) => api.deleteMessageForAll(requestId, messageId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.messages(requestId) });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}

/** The user's chat threads, most recent first. */
export function useConversations(user: Pick<AppUser, 'uid' | 'role'> | null) {
  const role = user?.role === 'artisan' ? 'artisan' : 'customer';
  return useQuery({
    queryKey: qk.conversations(user?.uid ?? ''),
    queryFn: () => api.getConversations(user!.uid, role),
    enabled: !!user,
    refetchInterval: 8000,
  });
}

/**
 * How many open chats end with a message the user hasn't read (the same data
 * as the conversation list, refreshed less often where only the count shows).
 */
export function useUnreadChats(user: Pick<AppUser, 'uid' | 'role'> | null) {
  const role = user?.role === 'artisan' ? 'artisan' : 'customer';
  return useQuery({
    queryKey: qk.conversations(user?.uid ?? ''),
    queryFn: () => api.getConversations(user!.uid, role),
    enabled: !!user,
    refetchInterval: 30_000,
    select: (list) =>
      list.filter((c) => isChatOpen(c.request.status) && c.lastMessage && !c.lastMessage.read && c.lastMessage.senderId !== user?.uid).length,
  });
}

/** Jobs assigned to the artisan that are still in progress. */
export function useArtisanJobs(artisanId: string) {
  return useQuery({ queryKey: qk.artisanJobs(artisanId), queryFn: () => api.getArtisanJobs(artisanId), enabled: !!artisanId, refetchInterval: 10_000, staleTime: 0 });
}

/** Every offer the artisan has sent (the Offers tab). */
export function useArtisanOffers(artisanId: string) {
  return useQuery({ queryKey: qk.artisanOffers(artisanId), queryFn: () => api.getArtisanOffers(artisanId), enabled: !!artisanId, refetchInterval: 10_000, staleTime: 0 });
}

/** The artisan's completed jobs and turned-down offers (income → history). */
export function useJobHistory(artisanId: string) {
  return useQuery({ queryKey: qk.jobHistory(artisanId), queryFn: () => api.getJobHistory(artisanId), enabled: !!artisanId });
}

/** The assigned artisan moves a job on (on the way → working → finished). */
export function useUpdateRequestStatus(requestId: string, userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (status: RequestStatus) => api.updateRequestStatus(requestId, status),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.request(requestId) }),
        qc.invalidateQueries({ queryKey: qk.artisanJobs(userId) }),
        qc.invalidateQueries({ queryKey: qk.jobHistory(userId) }),
        qc.invalidateQueries({ queryKey: ['conversations'] }),
        qc.invalidateQueries({ queryKey: ['requests'] }),
        // Finishing a job opens the mandatory rating.
        qc.invalidateQueries({ queryKey: qk.pendingReview(userId) }),
      ]);
    },
  });
}
