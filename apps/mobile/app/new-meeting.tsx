// ======================================
// New Meeting Screen — One-tap quick start
// ======================================
import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Button, Card, Chip } from '../src/components';
import { useMeetingsStore } from '../src/stores/meetingsStore';
import { colors, spacing, typography, borderRadius } from '../src/theme';

export default function NewMeetingScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { folderId } = useLocalSearchParams<{ folderId?: string }>();
  const { createMeeting, startMeeting, folders, isLoading } = useMeetingsStore();

  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState<'in_person' | 'virtual' | 'hybrid'>('in_person');
  const [language, setLanguage] = useState<'en' | 'es' | 'mixed'>('en');

  // Find the folder name if we have a folderId
  const folderName = folderId ? folders.find(f => f.id === folderId)?.name : undefined;

  const channels = [
    { key: 'in_person', label: 'In Person', icon: 'people-outline' },
    { key: 'virtual', label: 'Virtual', icon: 'videocam-outline' },
    { key: 'hybrid', label: 'Hybrid', icon: 'git-merge-outline' },
  ] as const;

  const languages = [
    { key: 'en', label: 'English' },
    { key: 'es', label: 'Español' },
    { key: 'mixed', label: 'Mixed' },
  ] as const;

  const handleQuickStart = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try {
      const meetingTitle = title.trim() || `Meeting — ${new Date().toLocaleDateString()}`;
      const meetingId = await createMeeting({
        title: meetingTitle,
        channel,
        languageHint: language,
        folderId: folderId || undefined,
      });
      await startMeeting(meetingId);
      router.replace(`/recording/${meetingId}`);
    } catch {}
  };

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Back button */}
      <Pressable onPress={() => router.back()} style={styles.backButton}>
        <Ionicons name="close" size={24} color={colors.textPrimary} />
      </Pressable>

      <Animated.View entering={FadeInDown.delay(100).duration(500)}>
        <Text style={[typography.h1, { color: colors.textPrimary, marginTop: spacing.lg }]}>
          New Meeting
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.xs }]}>
          Set up and start recording
        </Text>
        {folderName && (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm }}>
            <Ionicons name="folder-outline" size={14} color={colors.accent} />
            <Text style={[typography.small, { color: colors.accent, marginLeft: 4 }]}>
              Saving to "{folderName}"
            </Text>
          </View>
        )}
      </Animated.View>

      {/* Title */}
      <Animated.View entering={FadeInDown.delay(200).duration(500)} style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>MEETING TITLE</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="e.g., Weekly standup, Sprint planning..."
          placeholderTextColor={colors.textTertiary}
        />
      </Animated.View>

      {/* Channel */}
      <Animated.View entering={FadeInDown.delay(300).duration(500)} style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>MEETING TYPE</Text>
        <View style={styles.optionGrid}>
          {channels.map((ch) => (
            <Pressable
              key={ch.key}
              onPress={() => {
                setChannel(ch.key);
                Haptics.selectionAsync();
              }}
              style={[
                styles.optionCard,
                channel === ch.key && styles.optionCardSelected,
              ]}
            >
              <Ionicons
                name={ch.icon as any}
                size={24}
                color={channel === ch.key ? colors.primary : colors.textSecondary}
              />
              <Text
                style={[
                  typography.captionMedium,
                  {
                    color: channel === ch.key ? colors.primary : colors.textSecondary,
                    marginTop: spacing.sm,
                  },
                ]}
              >
                {ch.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>

      {/* Language */}
      <Animated.View entering={FadeInDown.delay(400).duration(500)} style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>LANGUAGE</Text>
        <View style={styles.chipRow}>
          {languages.map((lang) => (
            <Chip
              key={lang.key}
              label={lang.label}
              selected={language === lang.key}
              onPress={() => {
                setLanguage(lang.key);
                Haptics.selectionAsync();
              }}
            />
          ))}
        </View>
      </Animated.View>

      {/* Consent note */}
      <Animated.View entering={FadeInDown.delay(500).duration(500)} style={styles.section}>
        <Card variant="default" padding="lg">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} />
            <Text style={[typography.captionMedium, { color: colors.textPrimary, marginLeft: spacing.sm }]}>
              Recording consent
            </Text>
          </View>
          <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm }]}>
            All participants will be notified that this meeting is being recorded.
          </Text>
        </Card>
      </Animated.View>

      {/* Start button */}
      <Animated.View entering={FadeInDown.delay(600).duration(500)} style={styles.startSection}>
        <Button
          title="Start Recording"
          onPress={handleQuickStart}
          loading={isLoading}
          size="lg"
          icon={<Ionicons name="mic" size={22} color={colors.textOnPrimary} />}
          style={{ width: '100%' }}
        />
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing['2xl'], paddingBottom: spacing['6xl'] },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  section: { marginTop: spacing['2xl'] },
  sectionLabel: {
    color: colors.textTertiary,
    marginBottom: spacing.md,
  },
  input: {
    height: 52,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.lg,
    ...typography.body,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  optionGrid: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  optionCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.xl,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.lg,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary + '08',
  },
  chipRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  startSection: {
    marginTop: spacing['3xl'],
    alignItems: 'center',
  },
});
