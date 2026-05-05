// ======================================
// Recording Screen — Live recording with waveform + timer
// ======================================
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  withSequence,
  withSpring,
  Easing,
  FadeIn,
  FadeInUp,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useAudioRecorder, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { useMeetingsStore } from '../../src/stores/meetingsStore';
import { colors, spacing, typography, borderRadius, shadows } from '../../src/theme';
import { MAX_FIDELITY_RECORDING_OPTIONS } from '../../src/utils/audioConfig';

function formatTime(ms: number) {
  const totalSec = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function WaveformVisualizer({ isActive }: { isActive: boolean }) {
  const bars = 24;
  return (
    <View style={waveStyles.container}>
      {Array.from({ length: bars }).map((_, i) => (
        <WaveBar key={i} index={i} isActive={isActive} />
      ))}
    </View>
  );
}

function WaveBar({ index, isActive }: { index: number; isActive: boolean }) {
  const height = useSharedValue(4);

  useEffect(() => {
    if (isActive) {
      const baseDelay = index * 50;
      height.value = withRepeat(
        withSequence(
          withTiming(8 + Math.random() * 28, {
            duration: 300 + Math.random() * 200,
            easing: Easing.inOut(Easing.ease),
          }),
          withTiming(4 + Math.random() * 8, {
            duration: 300 + Math.random() * 200,
            easing: Easing.inOut(Easing.ease),
          }),
        ),
        -1,
        true,
      );
    } else {
      height.value = withTiming(4, { duration: 300 });
    }
  }, [isActive]);

  const animatedStyle = useAnimatedStyle(() => ({
    height: height.value,
  }));

  return (
    <Animated.View
      style={[
        waveStyles.bar,
        { backgroundColor: isActive ? colors.primary : colors.textTertiary },
        animatedStyle,
      ]}
    />
  );
}

const waveStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    gap: 3,
  },
  bar: {
    width: 3,
    borderRadius: 2,
    minHeight: 4,
  },
});

export default function RecordingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { stopMeeting, uploadAudio, currentMeeting, fetchMeetingDetail } = useMeetingsStore();

  const [elapsedMs, setElapsedMs] = useState(0);
  const [isRecording, setIsRecording] = useState(true);
  
  const recordingOptions = React.useMemo(() => MAX_FIDELITY_RECORDING_OPTIONS, []);
  const audioRecorder = useAudioRecorder(recordingOptions);
  const [isStopping, setIsStopping] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Pulse animation for recording ring
  const pulseScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0.3);

  useEffect(() => {
    if (id) fetchMeetingDetail(id);
    startRecording();
    startTimer();

    // Pulse animation
    pulseScale.value = withRepeat(
      withSequence(
        withTiming(1.4, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
    pulseOpacity.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.3, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const startTimer = () => {
    const startTime = Date.now();
    timerRef.current = setInterval(() => {
      setElapsedMs(Date.now() - startTime);
    }, 100);
  };

  const startRecording = async () => {
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) return;

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
        shouldPlayInBackground: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
    } catch (err) {
      console.error('Recording failed:', err);
      Alert.alert('Error', 'Could not start recording. Please check permissions.');
    }
  };

  const handleStop = async () => {
    if (!isRecording || isStopping) return;
    setIsStopping(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    if (timerRef.current) clearInterval(timerRef.current);

    try {
      if (audioRecorder.isRecording) {
        await audioRecorder.stop();
      }
      
      setIsRecording(false);
      // Try both uri and url (different library versions use different names)
      const uri = audioRecorder.uri || (audioRecorder as any).url || audioRecorder.getStatus().url;
      console.log('Recording finished, URI:', uri);

      if (id) {
        // 1. Mark meeting as stopped first
        await stopMeeting(id);
        
        if (uri) {
          // 2. Upload audio
          await uploadAudio(id, uri);
          router.replace(`/processing/${id}`);
        } else {
          console.error('No URI found after stopping');
          Alert.alert('Error', 'The recording was lost. Please try again.');
          router.replace('/(tabs)');
        }
      }
    } catch (err: any) {
      console.error('Stop failed:', err);
      setIsRecording(false);
      Alert.alert('Upload Failed', err.message || 'Could not upload recording. Please check your connection.');
      // Don't navigate to processing if we failed to upload
    } finally {
      setIsStopping(false);
    }
  };

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: pulseOpacity.value,
  }));

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Recording indicator bar */}
      <Animated.View entering={FadeIn.duration(400)} style={styles.recordingBar}>
        <View style={styles.recordingDot} />
        <Text style={[typography.captionMedium, { color: colors.primary, marginLeft: spacing.sm }]}>
          Recording
        </Text>
      </Animated.View>

      {/* Consent indicator */}
      <Animated.View entering={FadeInUp.delay(200).duration(400)} style={styles.consentBadge}>
        <Ionicons name="shield-checkmark" size={14} color={colors.success} />
        <Text style={[typography.small, { color: colors.success, marginLeft: 4 }]}>
          Consent active
        </Text>
      </Animated.View>

      {/* Meeting title */}
      {currentMeeting?.title && (
        <Text style={[typography.h3, { color: colors.textPrimary, textAlign: 'center', paddingHorizontal: spacing['2xl'] }]}>
          {currentMeeting.title}
        </Text>
      )}

      {/* Center content */}
      <View style={styles.center}>
        {/* Timer */}
        <Animated.Text
          entering={FadeIn.delay(300).duration(600)}
          style={[styles.timer, { color: colors.textPrimary }]}
        >
          {formatTime(elapsedMs)}
        </Animated.Text>

        {/* Waveform */}
        <View style={styles.waveformContainer}>
          <WaveformVisualizer isActive={isRecording} />
        </View>

        {/* Stop button with pulse ring */}
        <View style={styles.stopContainer}>
          <Animated.View style={[styles.pulseRing, pulseStyle]} />
          <Pressable
            onPress={handleStop}
            disabled={isStopping}
            style={({ pressed }) => [
              styles.stopButton,
              (pressed || isStopping) && { transform: [{ scale: 0.95 }] },
              isStopping && { backgroundColor: colors.textSecondary },
            ]}
          >
            {isStopping ? (
              <ActivityIndicator color={colors.textOnPrimary} />
            ) : (
              <View style={styles.stopSquare} />
            )}
          </Pressable>
        </View>

        <Text style={[typography.captionMedium, { color: colors.textSecondary, marginTop: spacing.xl }]}>
          Tap to stop recording
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    backgroundColor: colors.primary + '10',
  },
  recordingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  consentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timer: {
    fontSize: 56,
    fontWeight: '200',
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
  waveformContainer: {
    marginTop: spacing['3xl'],
    marginBottom: spacing['4xl'],
    width: '80%',
  },
  stopContainer: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.recordingPulse,
    borderWidth: 2,
    borderColor: colors.primary + '20',
  },
  stopButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.lg,
  },
  stopSquare: {
    width: 24,
    height: 24,
    borderRadius: 4,
    backgroundColor: colors.textOnPrimary,
  },
});
