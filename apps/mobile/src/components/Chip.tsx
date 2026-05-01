// ======================================
// Chip / Tag Component
// ======================================
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { colors, borderRadius, spacing, typography } from '../theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface ChipProps {
  label: string;
  variant?: 'default' | 'accent' | 'active' | 'success' | 'warning';
  onPress?: () => void;
  selected?: boolean;
  icon?: React.ReactNode;
}

export function Chip({
  label,
  variant = 'default',
  onPress,
  selected = false,
  icon,
}: ChipProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const variantColors = {
    default: { bg: colors.surfaceMuted, text: colors.textSecondary },
    accent: { bg: colors.accent + '40', text: colors.primary },
    active: { bg: colors.primary, text: colors.textOnPrimary },
    success: { bg: colors.success + '20', text: colors.success },
    warning: { bg: colors.warning + '20', text: colors.warning },
  };

  const v = selected ? variantColors.active : variantColors[variant];

  const content = (
    <>
      {icon && <View style={{ marginRight: spacing.xs }}>{icon}</View>}
      <Text style={[typography.smallMedium, { color: v.text }]}>{label}</Text>
    </>
  );

  if (onPress) {
    return (
      <AnimatedPressable
        onPress={onPress}
        onPressIn={() => {
          scale.value = withSpring(0.95, { damping: 15, stiffness: 400 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 15, stiffness: 300 });
        }}
        style={[styles.chip, { backgroundColor: v.bg }, animatedStyle]}
      >
        {content}
      </AnimatedPressable>
    );
  }

  return <View style={[styles.chip, { backgroundColor: v.bg }]}>{content}</View>;
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: borderRadius.full,
  },
});
