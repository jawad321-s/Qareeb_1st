import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Screen } from '@/components/ui/Screen';
import { Header } from '@/components/ui/Header';
import { Text } from '@/components/ui/Text';
import { PhotoStrip } from '@/components/ui/PhotoViewer';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusBadge } from '@/components/domain/StatusBadge';
import { TrackingTimeline } from '@/components/domain/TrackingTimeline';
import { OfferCard } from '@/components/domain/OfferCard';
import { PersonRow } from '@/components/domain/PersonRow';
import { ReportLink } from '@/components/domain/ReportLink';
import { CardSkeleton } from '@/components/feedback/Skeleton';
import { useRequest, useOffers, useAcceptOffer, useRejectOffer, useCancelRequest, useCreateRequest, useHasReviewed, useIsFeatured, useUser } from '@/hooks/queries';
import { useAuth } from '@/store/auth';
import { usePastArtisans } from '@/hooks/usePastArtisans';
import { useToast } from '@/components/feedback/Toast';
import { categoryById } from '@/constants/categories';
import { formatMoney } from '@/lib/format';
import { AUTO_COMPLETE_HOURS, ArtisanBusyError, OpenRequestLimitError, canCancelRequest, RequestClosedError } from '@/lib/requestRules';
import { ReasonSheet } from '@/components/feedback/ReasonSheet';
import { reasonText, type Reason } from '@/lib/reasons';
import { shownPhotos } from '@/services/media.service';
import { useTheme } from '@/theme/ThemeProvider';
import { useT } from '@/i18n';

export default function RequestDetail() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const { t, locale } = useT();
  const { data: request, isLoading } = useRequest(id!);
  const uid = useAuth((s) => s.user?.uid);
  const { data: rated } = useHasReviewed(id!, uid);
  const offers = useOffers(id!);
  const past = usePastArtisans();
  const accept = useAcceptOffer(id!);
  const reject = useRejectOffer(id!);
  const cancel = useCancelRequest(id!);
  const repost = useCreateRequest(uid ?? '');
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  // Which reason sheet is open: cancelling the request, or declining an offer.
  const [asking, setAsking] = useState<{ kind: 'cancel' } | { kind: 'reject'; offerId: string } | null>(null);
  const { data: acceptedArtisan } = useUser(request?.acceptedArtisanId);
  const acceptedFeatured = useIsFeatured(request?.acceptedArtisanId);

  if (isLoading || !request) {
    return (
      <Screen scroll>
        <Header showBack title={t('req.title')} />
        <View style={{ gap: 12 }}>
          <CardSkeleton />
          <CardSkeleton />
        </View>
      </Screen>
    );
  }

  const cat = categoryById(request.categoryId);
  const isPending = request.status === 'PENDING';
  const isCancelled = request.status === 'CANCELLED';
  const bestPrice = Math.min(...(offers.data ?? []).map((o) => o.price));
  const acceptedOffer = request.acceptedOfferId ? offers.data?.find((o) => o.id === request.acceptedOfferId) : undefined;

  const onAccept = async (offerId: string) => {
    setAcceptingId(offerId);
    try {
      await accept.mutateAsync(offerId);
      toast('success', t('offer.acceptedToast'));
    } catch (e) {
      if (e instanceof ArtisanBusyError) {
        // Hired for another job meanwhile (one job at a time): their offer is taken back.
        toast('error', t('offer.artisanBusy'));
        offers.refetch();
        return;
      }
      // Cancelled or expired meanwhile (the page was left open): it can't be taken now.
      toast('error', t(e instanceof RequestClosedError ? 'offer.requestClosed' : 'offer.acceptFailed'));
    } finally {
      setAcceptingId(null);
    }
  };

  // The window ran out with no deal: post the same request again (same
  // service, title, description, photos and place) instead of typing it anew.
  const expired = isCancelled && (request.cancelReason === 'NO_OFFERS' || request.cancelReason === 'EXPIRED');
  // The hired artisan called it off: the customer can post it again to the others.
  const byArtisan = isCancelled && !!request.acceptedArtisanId && !!request.cancelledBy && request.cancelledBy !== request.customerId;
  const onRepost = async () => {
    try {
      const next = await repost.mutateAsync({
        customerId: request.customerId,
        serviceId: request.serviceId,
        categoryId: request.categoryId,
        title: request.title,
        description: request.description,
        images: request.images ?? [],
        location: request.location,
        preferredTime: Date.now(),
        // Posted again because the artisan cancelled: it doesn't go back to them.
        ...(byArtisan ? { excludedArtisanIds: [...(request.excludedArtisanIds ?? []), request.acceptedArtisanId!] } : {}),
      });
      toast('success', t('req.reposted'));
      router.replace(`/(shared)/request/${next.id}`);
    } catch (err) {
      if (err instanceof OpenRequestLimitError) toast('error', t('create.tooMany').replace('{n}', String(err.max)));
      else toast('error', t('create.failed'));
    }
  };

  // Declining an offer and cancelling the request both ask why; the artisan(s) are told.
  const onReject = (offerId: string) => setAsking({ kind: 'reject', offerId });
  // Cancelling is only offered while the job hasn't started (see requestRules).
  const onCancel = () => setAsking({ kind: 'cancel' });

  const onReason = async (reason: Reason) => {
    if (!asking) return;
    try {
      if (asking.kind === 'cancel') {
        await cancel.mutateAsync(reason);
        toast('info', t('req.cancelled'));
      } else {
        await reject.mutateAsync({ offerId: asking.offerId, reason });
        toast('info', t('offer.declinedToast'));
      }
      setAsking(null);
    } catch {
      toast('error', t('req.actionFailed'));
    }
  };

  return (
    <Screen scroll>
      <Header showBack title={t('req.title')} />
      <ReasonSheet
        visible={!!asking}
        context={asking?.kind === 'reject' ? 'rejectOffer' : 'customerCancel'}
        title={asking?.kind === 'reject' ? t('offer.rejectTitle') : t('req.cancelConfirmTitle')}
        confirmLabel={asking?.kind === 'reject' ? t('offer.rejectYes') : t('req.cancelConfirmYes')}
        loading={cancel.isPending || reject.isPending}
        onClose={() => setAsking(null)}
        onSubmit={onReason}
      />

      <Animated.View entering={FadeInDown.duration(400)}>
        <Card style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: (cat?.colorHex ?? '#3B82F6') + '22', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={(cat?.icon as any) ?? 'tools'} size={22} color={cat?.colorHex ?? '#3B82F6'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="h3" numberOfLines={1}>
                  {request.title}
                </Text>
                <Text variant="caption" tone="muted">
                  {cat?.name[locale]}
                </Text>
              </View>
            </View>
            <StatusBadge status={request.status} />
          </View>
          <Text variant="body" tone="muted" style={{ lineHeight: 21 }}>
            {request.description}
          </Text>
          {/* Tap a photo to see it full screen and zoom in. */}
          <PhotoStrip photos={shownPhotos(request.images)} width={120} />
          <View style={{ flexDirection: 'row', gap: 20, flexWrap: 'wrap' }}>
            <Info icon="map-pin" label={request.location?.address ?? '—'} />
          </View>
        </Card>
      </Animated.View>

      {/* Dispatch status (Cloud Functions): search radius, who was told, and the deadline. */}
      {isPending && request.dispatch && (
        <Card style={{ marginTop: 16, flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: colors.tint + '0C' }}>
          <Icon name="navigation" size={18} color={colors.tint} />
          <Text variant="caption" style={{ flex: 1 }}>
            {t((request.offerCount ?? 0) > 0 ? 'req.acceptBefore' : 'req.searching')
              .replace('{km}', String(request.dispatch.radiusKm))
              .replace('{n}', String(request.notifiedArtisanIds?.length ?? 0))
              .replace('{min}', String(Math.max(0, Math.ceil((request.dispatch.expiresAt - Date.now()) / 60_000))))}
          </Text>
        </Card>
      )}
      {expired && (
        <Card style={{ marginTop: 16, gap: 12, backgroundColor: '#EF444412' }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Icon name="alert-circle" size={18} color="#EF4444" />
            <Text variant="caption" style={{ flex: 1 }}>
              {t(request.cancelReason === 'EXPIRED' ? 'req.expiredCancelled' : 'req.noOffersCancelled')}
            </Text>
          </View>
          {uid === request.customerId && (
            <Button label={t('req.repost')} iconLeft="send" size="sm" loading={repost.isPending} onPress={onRepost} />
          )}
        </Card>
      )}
      {/* Over the open-request limit when it was posted (server check). */}
      {isCancelled && request.cancelReason === 'TOO_MANY_OPEN' && (
        <Card style={{ marginTop: 16, flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: '#EF444412' }}>
          <Icon name="alert-circle" size={18} color="#EF4444" />
          <Text variant="caption" style={{ flex: 1 }}>
            {t('req.tooManyCancelled')}
          </Text>
        </Card>
      )}

      {/* Cancelled by a person: who, and why. */}
      {isCancelled && !request.cancelReason && request.cancelledBy && (
        <Card style={{ marginTop: 16, gap: 4, backgroundColor: '#EF444412' }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Icon name="x-circle" size={18} color="#EF4444" />
            <Text variant="bodyMedium" style={{ flex: 1 }}>
              {t(request.cancelledBy === request.customerId ? 'req.cancelledByYou' : 'req.cancelledByArtisan')}
            </Text>
          </View>
          {!!reasonText(t, request.cancelChoice, request.cancelNote) && (
            <Text variant="caption" tone="muted">
              {t('req.reason')} {reasonText(t, request.cancelChoice, request.cancelNote)}
            </Text>
          )}
          {byArtisan && uid === request.customerId && (
            <View style={{ gap: 8, marginTop: 8 }}>
              <Text variant="caption" tone="muted">
                {t('req.repostAfterArtisan')}
              </Text>
              <Button label={t('req.repost')} iconLeft="send" size="sm" loading={repost.isPending} onPress={onRepost} />
            </View>
          )}
        </Card>
      )}
      {/* After a cancelled job both sides may still rate each other (optional). */}
      {isCancelled && !!request.acceptedArtisanId && (
        <View style={{ marginTop: 12 }}>
          {rated ? (
            <Button label={t('review.done')} iconLeft="check-circle" variant="secondary" disabled />
          ) : (
            <Button label={t('req.rateArtisan')} iconLeft="star" variant="outline" onPress={() => router.push(`/(shared)/review/${request.id}`)} />
          )}
        </View>
      )}

      {/* Tracking (accepted through completed — nothing to track once cancelled) */}
      {!isPending && !isCancelled && (
        <View style={{ marginTop: 20 }}>
          <Text variant="h3" style={{ marginBottom: 14 }}>
            {t('req.tracking')}
          </Text>
          <Card>
            <TrackingTimeline status={request.status} />
          </Card>
        </View>
      )}

      {/* Accepted artisan card */}
      {acceptedArtisan && !isCancelled && (
        <View style={{ marginTop: 20 }}>
          <Text variant="h3" style={{ marginBottom: 14 }}>
            {t('req.yourArtisan')}
          </Text>
          <Card style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <PersonRow
                name={acceptedArtisan.fullName}
                photoUrl={acceptedArtisan.photoUrl}
                rating={acceptedArtisan.rating}
                ratingCount={acceptedArtisan.ratingCount}
                verified={acceptedArtisan.verified}
                featured={acceptedFeatured}
                size={52}
                onPress={() => router.push(`/(shared)/artisan/${acceptedArtisan.uid}`)}
              />
              {/* The agreed price (the artisan may update it until the job is done). */}
              {acceptedOffer && (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text variant="caption" tone="muted">
                    {t('job.price')}
                  </Text>
                  <Text variant="h3">{formatMoney(acceptedOffer.price)}</Text>
                </View>
              )}
            </View>
            <Button label={t('req.chat')} iconLeft="message" onPress={() => router.push(`/(shared)/chat/${request.id}`)} />
          </Card>
        </View>
      )}

      {/* Offers (pending) */}
      {isPending && (
        <View style={{ marginTop: 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <Text variant="h3">{t('req.offers')} ({offers.data?.length ?? 0})</Text>
            <Text variant="caption" tone="muted">
              {t((offers.data ?? []).some((o) => o.artisanFeatured) ? 'req.sortedFeatured' : 'req.sortedByPrice')}
            </Text>
          </View>
          <View style={{ gap: 18 }}>
            {offers.isLoading ? (
              [0, 1].map((i) => <CardSkeleton key={i} />)
            ) : (
              (offers.data ?? []).map((o) => (
                <OfferCard
                  key={o.id}
                  offer={o}
                  best={o.price === bestPrice}
                  loading={acceptingId === o.id}
                  onAccept={() => onAccept(o.id)}
                  onReject={() => onReject(o.id)}
                  onPressArtisan={() => router.push(`/(shared)/artisan/${o.artisanId}`)}
                  pastJobs={past.byId.get(o.artisanId)?.jobs}
                />
              ))
            )}
          </View>
        </View>
      )}

      {/* Either party may call the job off until work starts */}
      {canCancelRequest(request.status) && (
        <View style={{ marginTop: 20 }}>
          <Button
            label={t('req.cancel')}
            iconLeft="x-circle"
            variant="danger"
            loading={cancel.isPending}
            onPress={onCancel}
          />
        </View>
      )}

      {/* Completed → review CTA (rating is mandatory; once done it's just a label) */}
      {request.status === 'COMPLETED' && (
        <View style={{ marginTop: 20, gap: 10 }}>
          {request.autoCompleted && (
            <Text variant="caption" tone="muted" center>
              {t('req.autoCompleted').replace('{h}', String(AUTO_COMPLETE_HOURS))}
            </Text>
          )}
          {rated ? (
            <Button label={t('review.done')} iconLeft="check-circle" variant="secondary" disabled />
          ) : (
            <Button label={t('req.rateExperience')} iconLeft="star" onPress={() => router.push(`/(shared)/review/${request.id}`)} />
          )}
        </View>
      )}

      {/* Once an artisan was hired the customer can complain about them. */}
      {!!request.acceptedArtisanId && <ReportLink targetId={request.acceptedArtisanId} targetRole="artisan" requestId={request.id} />}
    </Screen>
  );
}

function Info({ icon, label }: { icon: any; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Icon name={icon} size={16} color="#94A3B8" />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}
