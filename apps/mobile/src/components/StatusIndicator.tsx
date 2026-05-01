// ======================================
// Status Indicator Component
// ======================================
import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { colors, spacing, typography, borderRadius } from '../theme';

type StatusType =
  | 'idle'
  | 'recording'
  | 'processing'
  | 'ready'
  | 'error'
  | 'syncing'
  | 'shared';

interface StatusIndicatorProps {
  status: StatusType;
  label?: string;
  size?: 'sm' | 'md';
}

const statusConfig: Record<StatusType, { color: string; label: string; animated: boolean }> = {
  idle: { color: colors.textTertiary, label: 'Idle', animated: false },
  recording: { color: colors.recordingActive, label: 'Recording', animated: true },
  processing: { color: colors.warning, label: 'Processing', animated: true },
  ready: { color: colors.success, label: 'Ready', animated: false },
  error: { color: colors.error, label: 'Error', animated: false },
  syncing: { color: colors.info, label: 'Syncing', animated: true },
  shared: { color: colors.success, label: 'Shared', animated: false },
};

export function StatusIndicator({
  status,
  label,
  size = 'sm',
}: StatusIndicatorProps) {
  const opacity = useSharedValue(1);
  const scale = useSharedValue(1);
  const config = statusConfig[status];

  useEffect(() => {
    if (config.animated) {
      opacity.value = withRepeat(
        withSequence(
          withTiming(0.4, { duration: 800, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        false,
      );
      scale.value = withRepeat(
        withSequence(
          withTiming(1.3, { duration: 800, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        false,
      );
    } else {
      opacity.value = 1;
      scale.value = 1;
    }
  }, [status]);

  const dotStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const dotSize = size === 'sm' ? 8 : 10;

  return (
    <View style={styles.container}>
      <View style={styles.dotWrapper}>
        <Animated.View
          style={[
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: config.color,
            },
            dotStyle,
          ]}
        />
      </View>
      <Text
        style={[
          size === 'sm' ? typography.small : typography.caption,
          { color: config.color, marginLeft: spacing.xs },
        ]}
      >
        {label || config.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dotWrapper: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
