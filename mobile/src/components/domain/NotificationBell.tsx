import React from 'react';
import { Pressable, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { Icon } from '../ui/Icon';
import { CountBadge } from '../ui/CountBadge';
import { useNotificationFeed } from '@/hooks/useNotificationFeed';
import { useTheme } from '@/theme/ThemeProvider';

/** The bell that opens the notifications, with the number still unread. */
export function NotificationBell({ style, iconSize = 19 }: { style: ViewStyle; iconSize?: number }) {
  const { colors } = useTheme();
  const { unread } = useNotificationFeed();
  return (
    <Pressable
      onPress={() => router.push('/(shared)/notifications')}
      accessibilityRole="button"
      accessibilityLabel={unread ? `notifications, ${unread} unread` : 'notifications'}
      style={[{ backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }, style]}
    >
      <Icon name="bell" size={iconSize} color={colors.fg} />
      <CountBadge count={unread} />
    </Pressable>
  );
}
