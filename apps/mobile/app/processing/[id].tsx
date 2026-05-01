// ======================================
// Processing Screen — Reassuring progress animation
// ======================================
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
  FadeIn,
  FadeInUp,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useMeetingsStore } from '../../src/stores/meetingsStore';
import { colors, spacing, typography, borderRadius } from '../../src/theme';

const steps = [
  { key: 'upload', label: 'Uploading audio', icon: 'cloud-upload-outline' },
  { key: 'transcribe', label: 'Transcribing speech', icon: 'text-outline' },
  { key: 'extract', label: 'Extracting insights', icon: 'bulb-outline' },
  { key: 'done', label: 'Notes ready', icon: 'checkmark-circle-outline' },
];

export default function ProcessingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { processFullPipeline } = useMeetingsStore();
  const [currentStep, setCurrentStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Progress animation
  const progressWidth = useSharedValue(0);
  const dotScale = useSharedValue(1);

  useEffect(() => {
    dotScale.value = withRepeat(
      withSequence(
        withTiming(1.2, { duration: 600, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 600, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
  }, []);

  useEffect(() => {
    runPipeline();
  }, [id]);

  const pollStatus = async () => {
    let attempts = 0;
    while (attempts < 200) { // arbitrary timeout to prevent infinite loops (~10 mins)
      await new Promise(r => setTimeout(r, 3000));
      
      const store = useMeetingsStore.getState();
      await store.fetchMeetingDetail(id as string);
      const meeting = useMeetingsStore.getState().currentMeeting;
      
      if (!meeting) continue;

      if (meeting.transcriptStatus === 'failed' || meeting.notesStatus === 'failed') {
        throw new Error('Processing failed on server');
      }

      if (meeting.transcriptStatus === 'completed' && meeting.notesStatus !== 'completed' && meeting.notesStatus !== 'processing') {
        setCurrentStep(2);
        progressWidth.value = withTiming(75, { duration: 800 });
        // Kick off extraction
        await store.extractNotes(id as string);
      }

      if (meeting.notesStatus === 'completed') {
        return; // done!
      }
      
      attempts++;
    }
    throw new Error('Processing timed out');
  };

  const runPipeline = async () => {
    if (!id) return;

    try {
      // Step 1: Upload (already done if coming from recording)
      setCurrentStep(0);
      progressWidth.value = withTiming(25, { duration: 800 });
      await new Promise((r) => setTimeout(r, 500));

      // Step 2: Kick off Transcribe
      setCurrentStep(1);
      progressWidth.value = withTiming(50, { duration: 800 });
      await useMeetingsStore.getState().transcribeMeeting(id);

      // Wait via polling
      await pollStatus();

      // Step 4: Done
      setCurrentStep(3);
      progressWidth.value = withTiming(100, { duration: 600 });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      // Navigate to meeting detail after brief success moment
      setTimeout(() => {
        router.replace(`/meeting/${id}`);
      }, 1200);
    } catch (err: any) {
      setError(err.message || 'Processing failed');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const progressStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value}%`,
  }));

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: dotScale.value }],
  }));

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.center}>
        {/* Icon */}
        <Animated.View entering={FadeIn.delay(200).duration(600)} style={styles.iconContainer}>
          <Animated.View style={dotStyle}>
            <Ionicons
              name={steps[currentStep].icon as any}
              size={48}
              color={currentStep === 3 ? colors.success : colors.primary}
            />
          </Animated.View>
        </Animated.View>

        {/* Step label */}
        <Animated.Text
          entering={FadeInUp.delay(300).duration(500)}
          style={[typography.h2, { color: colors.textPrimary, marginTop: spacing['2xl'] }]}
        >
          {steps[currentStep].label}
        </Animated.Text>

        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm }]}>
          {currentStep < 3 ? 'This may take a moment...' : 'All done!'}
        </Text>

        {/* Progress bar */}
        <View style={styles.progressContainer}>
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, progressStyle]} />
          </View>
        </View>

        {/* Step indicators */}
        <View style={styles.stepsContainer}>
          {steps.map((step, i) => (
            <View key={step.key} style={styles.stepItem}>
              <View
                style={[
                  styles.stepDot,
                  i <= currentStep && {
                    backgroundColor: i === currentStep && currentStep < 3 ? colors.primary : colors.success,
                  },
                ]}
              />
              <Text
                style={[
                  typography.small,
                  {
                    color: i <= currentStep ? colors.textPrimary : colors.textTertiary,
                    marginTop: spacing.xs,
                  },
                ]}
              >
                {step.label}
              </Text>
            </View>
          ))}
        </View>

        {/* Error state */}
        {error && (
          <View style={styles.errorContainer}>
            <Ionicons name="warning-outline" size={20} color={colors.error} />
            <Text style={[typography.caption, { color: colors.error, marginLeft: spacing.sm }]}>
              {error}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing['3xl'],
  },
  iconContainer: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressContainer: {
    width: '100%',
    marginTop: spacing['3xl'],
  },
  progressTrack: {
    height: 4,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: 2,
  },
  stepsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: spacing['2xl'],
  },
  stepItem: {
    alignItems: 'center',
    flex: 1,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceMuted,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing['2xl'],
    padding: spacing.lg,
    backgroundColor: colors.error + '10',
    borderRadius: borderRadius.md,
  },
});
