import React, { useEffect } from 'react';
import { View, ScrollView, Pressable } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Text } from '@/components/ui/Text';
import { Icon } from '@/components/ui/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useTabBarSpace } from '@/components/ui/TabBar';
import { RequestCard } from '@/components/domain/RequestCard';
import { CardSkeleton } from '@/components/feedback/Skeleton';
import { useArtisan, useJobHistory, useNearbyRequests, useSetAvailable, useSupportContacts } from '@/hooks/queries';
import { useToast } from '@/components/feedback/Toast';
import { useMyRating } from '@/hooks/useMyRating';
import { ratingValue } from '@/lib/rating';
import { useAuth } from '@/store/auth';
import { useTheme } from '@/theme/ThemeProvider';
import { useT } from '@/i18n';
import { NotificationBell } from '@/components/domain/NotificationBell';
import { MessagesButton } from '@/components/domain/MessagesButton';
import { SupportButton } from '@/components/domain/SupportButton';
import { FeaturedCard, KeepBadgeCard } from '@/components/domain/FeaturedCard';
import {
  FEATURED_GRACE_DAYS,
  FEATURED_KEEP_DAYS,
  FEATURED_KEEP_JOBS,
  FEATURED_MAX_CANCELS,
  FEATURED_MIN_JOBS,
  FEATURED_MIN_RATING,
} from '@/lib/dispatch';
import { formatMoney } from '@/lib/format';
import { incomeSummary } from '@/lib/income';
import { daysLabel, planNameOf } from '@/lib/plans';
import { useMySubscription } from '@/store/subscription';
import { storage } from '@/lib/mmkv';

export default function ArtisanDashboard() {
  const { colors, isDark, hero } = useTheme();
  const user = useAuth((s) => s.user)!;
  const { t, locale } = useT();
  const toast = useToast();
  // The "available" switch is saved on the profile; off stops new requests,
  // here and in the server's dispatch. Ongoing jobs carry on as usual.
  const profile = useArtisan(user.uid);
  const setAvailable = useSetAvailable(user.uid);
  const online = setAvailable.isPending ? setAvailable.variables === true : profile.data?.profile.available !== false;
  const toggleOnline = () => setAvailable.mutate(!online, { onError: () => toast('error', t('artisan.availFailed')) });
  const subscription = useMySubscription(user.uid);
  // Name of the running plan (kept on the purchase, so a plan the admin removed later still shows).
  const currentPlan = subscription.isActive && subscription.record ? planNameOf(subscription.record, locale) || t('ad.premium') : undefined;
  const nearby = useNearbyRequests(user.uid, user.location);
  const history = useJobHistory(user.uid);
  const rating = useMyRating();
  const tabBarSpace = useTabBarSpace();
  // Featured artisan: completed jobs against the number set in the dashboard.
  // The same count as the "Completed" card: the server's tally on the profile
  // can lag behind (it showed 0 after a finished job), so the larger is shown.
  const platform = useSupportContacts().data;
  const featuredMin = platform?.featuredMinJobs ?? FEATURED_MIN_JOBS;
  const featuredRating = platform?.featuredMinRating ?? FEATURED_MIN_RATING;
  const completedJobs = Math.max(profile.data?.profile.completedJobs ?? 0, history.data?.completed.length ?? 0);
  // Keeping the badge: the server's counts over the last days, against the dashboard's numbers.
  const me = profile.data?.profile;
  const featured = me?.featured === true;
  const keepDays = platform?.featuredKeepDays ?? FEATURED_KEEP_DAYS;
  const keepJobs = platform?.featuredKeepJobs ?? FEATURED_KEEP_JOBS;
  const maxCancels = platform?.featuredMaxCancels ?? FEATURED_MAX_CANCELS;
  const myRating = rating?.count ? rating.average : 0;

  // Artisans are matched to jobs by distance, so ask for the device location
  // the first time the app opens (once per account; the chip below re-opens it).
  useEffect(() => {
    const key = `qareeb.locationAsked.${user.uid}`;
    if (storage.getString(key)) return;
    // Marked only when the prompt actually opens — if the screen goes away
    // first (e.g. the mandatory rating takes over), it is asked next time.
    const id = setTimeout(() => {
      storage.set(key, '1');
      router.push('/(shared)/location-permission');
    }, 600);
    return () => clearTimeout(id);
  }, [user.uid]);

  const stats = [
    // Income = the prices of completed jobs, the same total as the income screen.
    { icon: 'wallet' as const, label: t('artisan.income'), value: history.data ? formatMoney(incomeSummary(history.data.completed, locale).total) : '…', color: colors.tint },
    // Same count as the income screen's work history.
    { icon: 'check-circle' as const, label: t('artisan.completed'), value: history.data ? String(history.data.completed.length) : '…', color: '#10B981' },
    { icon: 'star' as const, label: t('profile.rating'), value: ratingValue(rating), color: '#F59E0B' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <LinearGradient colors={hero} style={{ paddingBottom: 8 }}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              {/* Tap the photo to edit the profile. */}
              <Pressable onPress={() => router.push('/(shared)/edit-profile')} hitSlop={6} accessibilityRole="button" accessibilityLabel={t('profile.editProfile')}>
                <Avatar uri={user.photoUrl} name={user.fullName} size={46} verified={user.verified} featured={featured} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text variant="caption" tone="muted">
                  {t('artisan.welcome')}
                </Text>
                <Text variant="h3" numberOfLines={1}>
                  {user.fullName.split(' ')[0]}
                </Text>
              </View>
              <MessagesButton style={{ width: 44, height: 44, borderRadius: 14 }} iconSize={20} />
              <SupportButton style={{ width: 44, height: 44, borderRadius: 14 }} iconSize={20} />
              <NotificationBell style={{ width: 44, height: 44, borderRadius: 14 }} iconSize={20} />
            </View>

            {/* Where the artisan works from — distances to jobs are measured from here. */}
            <Pressable
              onPress={() => router.push('/(shared)/location-permission')}
              style={{
                alignSelf: 'flex-start',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 999,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Icon name="map-pin" size={13} color={colors.tint} />
              <Text variant="caption" style={{ fontFamily: 'Inter_500Medium' }} numberOfLines={1}>
                {user.location?.address ?? t('home.setLocation')}
              </Text>
              <Icon name="chevron-down" size={13} color={colors.muted} />
            </Pressable>

            {/* Availability toggle */}
            <Pressable
              onPress={toggleOnline}
              disabled={setAvailable.isPending}
              accessibilityRole="switch"
              accessibilityState={{ checked: online, disabled: setAvailable.isPending }}
              accessibilityLabel={online ? t('artisan.online') : t('artisan.offline')}
            >
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: (online ? '#10B981' : '#94A3B8') + '20', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={online ? 'zap' : 'moon'} size={22} color={online ? '#10B981' : '#94A3B8'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyMedium">{online ? t('artisan.online') : t('artisan.offline')}</Text>
                  <Text variant="caption" tone="muted">
                    {online ? t('artisan.onlineDesc') : t('artisan.offlineDesc')}
                  </Text>
                </View>
                <View style={{ width: 52, height: 30, borderRadius: 15, backgroundColor: online ? '#10B981' : colors.border, padding: 3, justifyContent: 'center' }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFF', alignSelf: online ? 'flex-end' : 'flex-start' }} />
                </View>
              </Card>
            </Pressable>
          </View>
        </SafeAreaView>
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: tabBarSpace + 16, paddingTop: 16 }}>
        {/* Stats */}
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20 }}>
          {stats.map((s, i) => (
            <Animated.View key={s.label} entering={FadeInDown.delay(i * 80).duration(400)} style={{ flex: 1 }}>
              <Card style={{ gap: 8, paddingVertical: 16 }}>
                <Icon name={s.icon} size={20} color={s.color} />
                <Text variant="h3">{s.value}</Text>
                <Text variant="caption" tone="muted">
                  {s.label}
                </Text>
              </Card>
            </Animated.View>
          ))}
        </View>

        {/* How far from the "featured artisan" badge; once earned, how they
            stand on keeping it (and the days left after a warning). */}
        {me && !featured && (
          <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
            <FeaturedCard
              featured={false}
              completed={completedJobs}
              threshold={featuredMin}
              rating={myRating}
              minRating={featuredRating}
              regain={me.featuredLostAt ? { done: me.recentJobs ?? 0, total: keepJobs, days: keepDays } : undefined}
              cancels={{ done: me.recentCancels ?? 0, max: maxCancels }}
            />
          </View>
        )}
        {me && featured && (
          <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
            <KeepBadgeCard
              recentJobs={me.recentJobs ?? 0}
              keepJobs={keepJobs}
              keepDays={keepDays}
              rating={myRating}
              minRating={featuredRating}
              recentCancels={me.recentCancels ?? 0}
              maxCancels={maxCancels}
              since={me.featuredSince}
              warnedAt={me.featuredWarnedAt}
              graceDays={platform?.featuredGraceDays ?? FEATURED_GRACE_DAYS}
            />
          </View>
        )}

        {/* Nearby requests */}
        <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
          <SectionHeader title={t('artisan.nearby')} actionLabel={t('common.viewAll')} onAction={() => router.push('/(artisan)/requests')} />
          <View style={{ gap: 12 }}>
            {!online ? (
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name="moon" size={18} color={colors.muted} />
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                  {t('artisan.offlineHint')}
                </Text>
              </Card>
            ) : nearby.isLoading ? (
              [0, 1].map((i) => <CardSkeleton key={i} />)
            ) : (
              // Every request waiting for an offer, as on the Jobs tab.
              (nearby.data ?? []).map((r) => (
                <RequestCard showCustomer key={r.id} request={r} distanceKm={r.distanceKm} onPress={() => router.push(`/(artisan)/job/${r.id}`)} />
              ))
            )}
          </View>
        </View>

        {/* Subscription status: trial days left, the paid plan, or — once it has
            ended — a prompt to subscribe. Opens the plans screen. */}
        <Pressable onPress={() => router.push('/(shared)/subscription')} style={{ paddingHorizontal: 20, marginTop: 24 }}>
          <LinearGradient
            colors={currentPlan ? ['#B45309', '#B91C1C'] : ['#DC2626', '#B91C1C']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ borderRadius: 20, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 14 }}
          >
            <Icon name={currentPlan ? 'award' : 'alert-circle'} size={32} color="#FFF" />
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium" tone="inverse">
                {currentPlan ? `${t('sub.yourPlan')}: ${currentPlan}` : t('sub.expired')}
              </Text>
              <Text variant="caption" style={{ color: 'rgba(255,255,255,0.95)' }}>
                {currentPlan
                  ? `${daysLabel(subscription.daysLeft, locale)} ${t('sub.left')}`
                  : t('sub.needPlanTitle')}
              </Text>
            </View>
            {currentPlan ? <Badge label="✓" variant="success" onDark /> : <Icon name="chevron-right" size={22} color="#FFF" />}
          </LinearGradient>
        </Pressable>
      </ScrollView>
    </View>
  );
}
