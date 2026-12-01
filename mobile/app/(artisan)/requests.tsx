import React from 'react';
import { View, ScrollView, RefreshControl } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { RequestCard } from '@/components/domain/RequestCard';
import { CardSkeleton } from '@/components/feedback/Skeleton';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useArtisan, useArtisanJobs, useNearbyRequests } from '@/hooks/queries';
import { config } from '@/lib/config';
import { REQUIRE_VERIFIED } from '@/lib/dispatch';
import { isWithinAvailability } from '@/lib/availability';
import { useTheme } from '@/theme/ThemeProvider';
import { useAuth } from '@/store/auth';
import { useT } from '@/i18n';
import { useTabBarSpace } from '@/components/ui/TabBar';

export default function ArtisanRequests() {
  const tabBarSpace = useTabBarSpace(); // keeps the last item clear of the floating tab bar
  const user = useAuth((s) => s.user)!;
  const { t } = useT();
  const { colors } = useTheme();
  const { data, isLoading, isError, refetch, isRefetching } = useNearbyRequests(user.uid, user.location);
  // Jobs already assigned to this artisan — open them to move on or finish.
  const jobs = useArtisanJobs(user.uid);
  const profile = useArtisan(user.uid);
  // One job at a time: while one is in progress, no new requests.
  const busy = (jobs.data ?? []).length > 0;

  // Why the feed may be empty: requests only reach verified artisans with a
  // saved location, in the categories they offer.
  const hasServices = (profile.data?.profile.categoryIds ?? []).length > 0;
  const blocker = config.useMock
    ? null
    : REQUIRE_VERIFIED && !user.verified
      ? { icon: 'shield' as const, title: t('aJobs.notVerified'), desc: t('aJobs.notVerifiedDesc') }
      : !user.location
        ? { icon: 'map-pin' as const, title: t('aJobs.noLocation'), desc: t('aJobs.noLocationDesc') }
        : profile.data && !hasServices
          ? { icon: 'tools' as const, title: t('aJobs.noServices'), desc: t('aJobs.noServicesDesc') }
          : profile.data && !isWithinAvailability(profile.data.profile.availability)
            ? { icon: 'clock' as const, title: t('aJobs.offHours'), desc: t('aJobs.offHoursDesc') }
            : null;

  return (
    <Screen padded={false}>
      <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
        <Text variant="h1">{t('aJobs.title')}</Text>
        <Text variant="caption" tone="muted" style={{ marginTop: 4 }}>
          {t('aJobs.subtitle')}
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: tabBarSpace + 24, gap: 12 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); jobs.refetch(); }} tintColor={colors.tint} />}
      >
        {(jobs.data ?? []).length > 0 && (
          <View style={{ gap: 12, marginBottom: 8 }}>
            <Text variant="h3">{t('aJobs.active')}</Text>
            {(jobs.data ?? []).map((r) => (
              <RequestCard showCustomer key={r.id} request={r} onPress={() => router.push(`/(artisan)/job/${r.id}`)} />
            ))}
          </View>
        )}
        {busy ? (
          <View style={{ marginTop: 32 }}>
            <EmptyState icon="briefcase" title={t('aJobs.busy')} description={t('aJobs.busyDesc')} />
          </View>
        ) : isLoading ? (
          [0, 1, 2].map((i) => <CardSkeleton key={i} />)
        ) : isError && !data ? (
          // A failed load is not "no requests": say so, with a way to retry.
          <View style={{ marginTop: 60 }}>
            <EmptyState
              icon="alert-circle"
              title={t('aJobs.loadError')}
              description={t('aJobs.loadErrorDesc')}
              actionLabel={t('common.retry')}
              onAction={() => refetch()}
            />
          </View>
        ) : (data ?? []).length === 0 ? (
          <View style={{ marginTop: 60 }}>
            <EmptyState
              icon={blocker?.icon ?? 'briefcase'}
              title={blocker?.title ?? t('aJobs.empty')}
              description={blocker?.desc ?? t('aJobs.emptyDesc')}
            />
          </View>
        ) : (
          (data ?? []).map((r) => (
            <Animated.View key={r.id} entering={FadeIn.duration(300)}>
              <RequestCard showCustomer request={r} distanceKm={r.distanceKm} onPress={() => router.push(`/(artisan)/job/${r.id}`)} />
            </Animated.View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
