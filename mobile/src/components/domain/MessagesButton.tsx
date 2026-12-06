import React from 'react';
import { Pressable, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { Icon } from '../ui/Icon';
import { CountBadge } from '../ui/CountBadge';
import { useUnreadChats } from '@/hooks/queries';
import { useAuth } from '@/store/auth';
import { useTheme } from '@/theme/ThemeProvider';

/** Opens the artisan's message history, with the number of chats waiting for a reply. */
export function MessagesButton({ style, iconSize = 19 }: { style: ViewStyle; iconSize?: number }) {
  const { colors } = useTheme();
  const user = useAuth((s) => s.user);
  const unread = useUnreadChats(user).data ?? 0;
  return (
    <Pressable
      onPress={() => router.push('/(shared)/conversations')}
      accessibilityRole="button"
      accessibilityLabel={unread ? `messages, ${unread} unread` : 'messages'}
      style={[{ backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }, style]}
    >
      <Icon name="message" size={iconSize} color={colors.fg} />
      <CountBadge count={unread} />
    </Pressable>
  );
}
