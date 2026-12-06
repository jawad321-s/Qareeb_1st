import React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { useTheme } from '@/theme/ThemeProvider';
import { Text } from './Text';
import { Icon } from './Icon';
import { initials } from '@/lib/format';

interface AvatarProps {
  uri?: string;
  name?: string;
  size?: number;
  verified?: boolean;
  /** A featured artisan: a gold ring around the photo and a gold star. */
  featured?: boolean;
}

/** The featured artisan's gold, light to deep. */
const GOLD = ['#FDE68A', '#F59E0B', '#B45309'] as const;

export function Avatar({ uri, name, size = 48, verified, featured }: AvatarProps) {
  const { gradient } = useTheme();
  // The ring takes room inside the same size, so nothing around it moves.
  const ring = featured ? Math.max(2, Math.round(size * 0.055)) : 0;
  const gap = featured ? Math.max(1.5, Math.round(size * 0.03)) : 0;
  const face = size - 2 * (ring + gap);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {featured && (
        <Svg width={size} height={size} style={{ position: 'absolute', top: 0, left: 0 }}>
          <Defs>
            <SvgGradient id="qareebGold" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={GOLD[0]} />
              <Stop offset="0.5" stopColor={GOLD[1]} />
              <Stop offset="1" stopColor={GOLD[2]} />
            </SvgGradient>
          </Defs>
          <Circle cx={size / 2} cy={size / 2} r={(size - ring) / 2} stroke="url(#qareebGold)" strokeWidth={ring} fill="none" />
        </Svg>
      )}
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: face, height: face, borderRadius: face / 2 }}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <LinearGradient
          colors={[gradient[0], gradient[1]]}
          style={{
            width: face,
            height: face,
            borderRadius: face / 2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* The line has to be as tall as the bigger letter: with the body text's
              line height, iOS cut the top off (a "J" showed as just its hook). */}
          <Text
            variant="bodyMedium"
            tone="inverse"
            center
            numberOfLines={1}
            style={{
              fontSize: Math.round(face * 0.36),
              lineHeight: Math.round(face * 0.36 * 1.5),
              fontFamily: 'Inter_600SemiBold',
              letterSpacing: 0,
              includeFontPadding: false,
            }}
          >
            {name ? initials(name) : '?'}
          </Text>
        </LinearGradient>
      )}
      {featured && size >= 40 && (
        <View
          style={{
            position: 'absolute',
            right: -2,
            top: -2,
            backgroundColor: GOLD[1],
            borderRadius: 999,
            padding: 2,
            borderWidth: 2,
            borderColor: '#FFFFFF',
          }}
        >
          <Icon name="star-filled" size={Math.max(9, size * 0.2)} color="#FFFFFF" />
        </View>
      )}
      {verified && (
        <View
          style={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            backgroundColor: '#3B82F6',
            borderRadius: 999,
            padding: 2,
            borderWidth: 2,
            borderColor: '#FFFFFF',
          }}
        >
          <Icon name="check" size={size * 0.22} color="#FFFFFF" strokeWidth={3} />
        </View>
      )}
    </View>
  );
}
