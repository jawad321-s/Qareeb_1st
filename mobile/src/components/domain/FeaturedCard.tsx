import React from 'react';
import { View } from 'react-native';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { useT } from '@/i18n';

const GOLD = '#D97706';
const GREEN = '#10B981';
const RED = '#E11D48';
const DAY_MS = 24 * 3600 * 1000;
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);

/**
 * The artisan's own view of the "featured artisan" badge: earned (offers shown
 * first, requests reach them before others), or what is still missing — the
 * completed jobs and a rating above the minimum.
 */
export function FeaturedCard({
  featured,
  completed,
  threshold,
  rating,
  minRating,
  regain,
  cancels,
}: {
  featured: boolean;
  completed: number;
  threshold: number;
  /** Average rating received (0 when none yet). */
  rating: number;
  minRating: number;
  /** Lost the badge before: getting it back also needs these recent jobs. */
  regain?: { done: number; total: number; days: number };
  /** Jobs called off after being hired lately, shown when over the limit. */
  cancels?: { done: number; max: number };
}) {
  const { colors } = useTheme();
  const { t } = useT();
  const progress = Math.min(1, completed / threshold);
  const jobsOk = completed >= threshold;
  const ratingOk = rating > minRating;
  return (
    <Card style={{ gap: 12, borderColor: GOLD + '55', backgroundColor: featured ? GOLD + '12' : undefined }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD + '22' }}>
          <Icon name={featured ? 'star-filled' : 'star'} size={22} color={GOLD} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyMedium">{featured ? t('featured.youAre') : t('featured.goal')}</Text>
          <Text variant="caption" tone="muted">
            {t('featured.perks')}
          </Text>
        </View>
      </View>
      {!featured && (
        <View style={{ gap: 10 }}>
          <View style={{ gap: 6 }}>
            <Condition ok={jobsOk} label={t('featured.progress').replace('{done}', String(completed)).replace('{total}', String(threshold))} />
            <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
              <View style={{ width: `${progress * 100}%`, height: '100%', borderRadius: 4, backgroundColor: GOLD }} />
            </View>
          </View>
          <Condition
            ok={ratingOk}
            label={t('featured.rating').replace('{rating}', rating ? rating.toFixed(1) : '—').replace('{min}', String(minRating))}
          />
          {regain && (
            <Condition
              ok={regain.done >= regain.total}
              label={`${fill(t('featured.keepWindow'), { days: regain.days })}: ${fill(t('featured.keepJobs'), { done: regain.done, total: regain.total })}`}
            />
          )}
          {cancels && cancels.done > cancels.max && <Condition ok={false} label={fill(t('featured.keepCancels'), cancels)} />}
        </View>
      )}
    </Card>
  );
}

/**
 * For a featured artisan: how they stand on keeping the badge over the last
 * days (the figures the server counts every hour), and, after a warning, the
 * days left before it is removed.
 */
export function KeepBadgeCard({
  recentJobs,
  keepJobs,
  keepDays,
  rating,
  minRating,
  recentCancels,
  maxCancels,
  since,
  warnedAt,
  graceDays,
  now = Date.now(),
}: {
  recentJobs: number;
  keepJobs: number;
  keepDays: number;
  /** Average rating received (0 when none yet). */
  rating: number;
  minRating: number;
  recentCancels: number;
  maxCancels: number;
  /** When the badge was earned: a new holder has `keepDays` to show the jobs. */
  since?: number | null;
  warnedAt?: number | null;
  graceDays: number;
  now?: number;
}) {
  const { colors } = useTheme();
  const { t } = useT();
  const newDaysLeft = since ? Math.ceil((since + keepDays * DAY_MS - now) / DAY_MS) : 0;
  const isNew = newDaysLeft > 0;
  const jobsOk = recentJobs >= keepJobs;
  const ratingOk = rating > minRating;
  const cancelsOk = recentCancels <= maxCancels;
  const allOk = (jobsOk || isNew) && ratingOk && cancelsOk;
  const daysLeft = warnedAt ? Math.ceil((warnedAt + graceDays * DAY_MS - now) / DAY_MS) : 0;
  const progress = keepJobs > 0 ? Math.min(1, recentJobs / keepJobs) : 1;
  return (
    <Card style={{ gap: 12, borderColor: (warnedAt ? RED : GOLD) + '55', backgroundColor: GOLD + '12' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD + '22' }}>
          <Icon name="star-filled" size={22} color={GOLD} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyMedium">{t('featured.keepTitle')}</Text>
          <Text variant="caption" tone="muted">
            {fill(t('featured.keepWindow'), { days: keepDays })}
          </Text>
        </View>
      </View>
      <View style={{ gap: 10 }}>
        <View style={{ gap: 6 }}>
          <Condition ok={jobsOk} label={fill(t('featured.keepJobs'), { done: recentJobs, total: keepJobs })} />
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
            <View style={{ width: `${progress * 100}%`, height: '100%', borderRadius: 4, backgroundColor: GOLD }} />
          </View>
          {isNew && !jobsOk && (
            <Text variant="caption" tone="muted">
              {fill(t('featured.keepNew'), { days: newDaysLeft })}
            </Text>
          )}
        </View>
        <Condition ok={ratingOk} label={fill(t('featured.rating'), { rating: rating ? rating.toFixed(1) : '—', min: minRating })} />
        <Condition ok={cancelsOk} label={fill(t('featured.keepCancels'), { done: recentCancels, max: maxCancels })} />
      </View>
      {warnedAt ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: RED + '14' }}>
          <Icon name="alert-circle" size={18} color={RED} />
          <Text variant="caption" style={{ flex: 1, color: RED }}>
            {daysLeft > 1 ? fill(t('featured.keepWarn'), { days: daysLeft }) : t('featured.keepWarnLast')}
          </Text>
        </View>
      ) : (
        allOk && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="check-circle" size={16} color={GREEN} />
            <Text variant="caption" style={{ flex: 1, color: GREEN }}>
              {t('featured.keepOk')}
            </Text>
          </View>
        )
      )}
    </Card>
  );
}

function Condition({ ok, label }: { ok: boolean; label: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Icon name={ok ? 'check-circle' : 'clock'} size={15} color={ok ? GREEN : colors.muted} />
      <Text variant="caption" tone={ok ? 'default' : 'muted'} style={{ flex: 1 }}>
        {label}
      </Text>
    </View>
  );
}
