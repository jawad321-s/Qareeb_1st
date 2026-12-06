import React from 'react';
import { Platform, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';

const RED = '#E11D48';

/**
 * The red count on a header button (notifications, messages): a round badge
 * at its corner with the number in bold white digits, "9+" above nine. The
 * digits keep the Latin font in Arabic too, so they stay centred.
 */
export function CountBadge({ count }: { count: number }) {
  const { colors } = useTheme();
  if (count <= 0) return null;
  const label = count > 9 ? '9+' : String(count);
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: -6,
        right: -6,
        minWidth: 22,
        height: 22,
        paddingHorizontal: label.length > 1 ? 5 : 0,
        borderRadius: 11,
        backgroundColor: RED,
        borderWidth: 2,
        borderColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: RED,
        shadowOpacity: 0.35,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 1 },
        elevation: 3,
      }}
    >
      <Text
        allowFontScaling={false}
        style={{
          color: '#FFFFFF',
          fontFamily: 'Inter_700Bold',
          fontSize: 11,
          lineHeight: 14,
          textAlign: 'center',
          ...(Platform.OS === 'android' ? { includeFontPadding: false, textAlignVertical: 'center' as const } : {}),
        }}
      >
        {label}
      </Text>
    </View>
  );
}
