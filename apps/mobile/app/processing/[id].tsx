// ======================================
// Processing Screen — Reassuring progress animation
// ======================================
import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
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

/** Wrap a promise with a timeout */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms)
    ),
  ]);
}

export default function ProcessingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { processFullPipeline } = useMeetingsStore();
  const [currentStep, setCurrentStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const hasStarted = useRef(false);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    // Guard against double-fire
    if (hasStarted.current) return;
    hasStarted.current = true;
    runPipeline();

    return () => {
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    };
  }, [id]);

  const startElapsedTimer = () => {
    const startTime = Date.now();
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);
  };

  const stopElapsedTimer = () => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  };

  const pollStatus = async () => {
    let attempts = 0;
    let lastError = '';
    while (attempts < 120) { // ~6 minutes max polling
      await new Promise(r => setTimeout(r, 3000));
      
      try {
        const store = useMeetingsStore.getState();
        await store.fetchMeetingDetail(id as string);
        const meeting = useMeetingsStore.getState().currentMeeting;
        
        if (!meeting) {
          attempts++;
          continue;
        }

        if (meeting.transcriptStatus === 'failed') {
          throw new Error('Transcription failed on server. The audio may be corrupted or in an unsupported format. Try recording again.');
        }
        if (meeting.notesStatus === 'failed') {
          throw new Error('Note extraction failed on server. The transcription was saved — try extracting again from the meeting detail screen.');
        }

        if (meeting.transcriptStatus === 'completed' && meeting.notesStatus !== 'completed' && meeting.notesStatus !== 'processing') {
          setCurrentStep(2);
          progressWidth.value = withTiming(75, { duration: 800 });
          // Kick off extraction
          try {
            await withTimeout(store.extractNotes(id as string), 120000, 'Extraction');
          } catch (extractErr: any) {
            // If extraction fails, don't crash — the transcription is saved
            console.warn('Extraction failed, will retry on next poll:', extractErr.message);
          }
        }

        if (meeting.notesStatus === 'completed') {
          return; // done!
        }
      } catch (pollErr: any) {
        // If it's a definitive failure, throw immediately
        if (pollErr.message?.includes('failed on server')) {
          throw pollErr;
        }
        // Otherwise it's a transient network error — keep polling
        lastError = pollErr.message || 'Network error';
        console.warn('Poll error (retrying):', lastError);
      }
      
      attempts++;
    }
    throw new Error(`Processing timed out after ${Math.floor(attempts * 3 / 60)} minutes. ${lastError ? `Last error: ${lastError}. ` : ''}Your recording was saved — check the meeting list.`);
  };

  const runPipeline = async () => {
    if (!id) return;

    startElapsedTimer();

    try {
      // Check if already transcribing (prevent duplicate runs)
      const store = useMeetingsStore.getState();
      await store.fetchMeetingDetail(id);
      const meeting = useMeetingsStore.getState().currentMeeting;

      if (meeting?.transcriptStatus === 'completed' && meeting?.notesStatus === 'completed') {
        // Already done — skip straight to viewing
        stopElapsedTimer();
        setCurrentStep(3);
        progressWidth.value = withTiming(100, { duration: 600 });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setTimeout(() => router.replace(`/meeting/${id}`), 800);
        return;
      }

      // Step 1: Upload (already done if coming from recording)
      setCurrentStep(0);
      progressWidth.value = withTiming(25, { duration: 800 });
      await new Promise((r) => setTimeout(r, 500));

      // Step 2: Kick off Transcribe (with timeout)
      if (!meeting || meeting.transcriptStatus === 'pending') {
        setCurrentStep(1);
        progressWidth.value = withTiming(50, { duration: 800 });
        try {
          await withTimeout(
            useMeetingsStore.getState().transcribeMeeting(id),
            120000,
            'Transcription'
          );
        } catch (transcribeErr: any) {
          // Check if it's a server connectivity issue vs actual transcription failure
          const msg = transcribeErr.message || '';
          if (msg.includes('timed out')) {
            // Transcription request timed out — it may still be processing server-side, poll for status
            console.warn('Transcription request timed out, will poll for status...');
          } else if (msg.includes('Network') || msg.includes('fetch') || msg.includes('ECONNREFUSED') || msg.includes('500') || msg.includes('502') || msg.includes('503')) {
            throw new Error(`Cannot reach the server. Please check your internet connection and make sure the API server is running. (${msg})`);
          } else {
            throw transcribeErr;
          }
        }
      } else {
        setCurrentStep(1);
        progressWidth.value = withTiming(50, { duration: 400 });
      }

      // Wait via polling
      await pollStatus();

      // Step 4: Done
      stopElapsedTimer();
      setCurrentStep(3);
      progressWidth.value = withTiming(100, { duration: 600 });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      // Navigate to meeting detail after brief success moment
      setTimeout(() => {
        router.replace(`/meeting/${id}`);
      }, 1200);
    } catch (err: any) {
      stopElapsedTimer();
      setError(err.message || 'Processing failed');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const handleRetry = () => {
    setError(null);
    setCurrentStep(0);
    setElapsedSec(0);
    hasStarted.current = false;
    runPipeline();
    hasStarted.current = true;
  };

  const handleCancel = () => {
    stopElapsedTimer();
    router.replace('/(tabs)');
  };

  const formatElapsed = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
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
          {currentStep < 3
            ? `Processing for ${formatElapsed(elapsedSec)}...`
            : 'All done!'}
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
            <Text style={[typography.caption, { color: colors.error, marginLeft: spacing.sm, flex: 1 }]}>
              {error}
            </Text>
          </View>
        )}

        {/* Action buttons */}
        <View style={styles.actionButtons}>
          {error ? (
            <>
              <Pressable
                onPress={handleRetry}
                style={[styles.actionButton, { backgroundColor: colors.primary }]}
              >
                <Ionicons name="refresh-outline" size={18} color={colors.textOnPrimary} />
                <Text style={[typography.captionMedium, { color: colors.textOnPrimary, marginLeft: spacing.sm }]}>
                  Retry
                </Text>
              </Pressable>
              <Pressable
                onPress={handleCancel}
                style={[styles.actionButton, { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border }]}
              >
                <Text style={[typography.captionMedium, { color: colors.textSecondary }]}>
                  Go Home
                </Text>
              </Pressable>
            </>
          ) : currentStep < 3 ? (
            <Pressable
              onPress={handleCancel}
              style={[styles.actionButton, { backgroundColor: 'transparent' }]}
            >
              <Text style={[typography.caption, { color: colors.textTertiary }]}>
                Cancel
              </Text>
            </Pressable>
          ) : null}
        </View>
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
  actionButtons: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing['2xl'],
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
});
