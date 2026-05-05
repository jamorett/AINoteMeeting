// ======================================
// Home Screen — Meeting List + Start CTA
// ======================================
import React, { useEffect, useCallback, useState } from 'react';
import {
  View,
  Text,
  RefreshControl,
  TextInput,
  Pressable,
  ScrollView,
  Alert,
  StyleSheet,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Swipeable } from 'react-native-gesture-handler';
import { FlashList } from '@shopify/flash-list';
import { useNetInfo } from '@react-native-community/netinfo';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Card, Chip, StatusIndicator } from '../../src/components';
import { useMeetingsStore } from '../../src/stores/meetingsStore';
import { colors, spacing, typography, borderRadius, shadows } from '../../src/theme';

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHrs < 24) return `${diffHrs}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getStatusType(meeting: any) {
  if (meeting.startedAt && !meeting.endedAt) return 'recording' as const;
  if (meeting.transcriptStatus === 'processing' || meeting.notesStatus === 'processing')
    return 'processing' as const;
  if (meeting.notesStatus === 'completed') return 'ready' as const;
  if (meeting.transcriptStatus === 'failed' || meeting.notesStatus === 'failed')
    return 'error' as const;
  return 'idle' as const;
}

const channelIcons: Record<string, string> = {
  in_person: 'people-outline',
  virtual: 'videocam-outline',
  hybrid: 'git-merge-outline',
};

function MeetingCard({ meeting, index }: { meeting: any; index: number }) {
  const router = useRouter();
  const status = getStatusType(meeting);
  const deleteMeeting = useMeetingsStore(s => s.deleteMeeting);

  const renderRightActions = () => {
    return (
      <Pressable
        style={{
          backgroundColor: colors.error,
          justifyContent: 'center',
          alignItems: 'center',
          width: 80,
          borderRadius: 16,
          marginBottom: spacing.md,
          marginLeft: spacing.sm,
        }}
        onPress={() => {
          Alert.alert('Delete Meeting', 'Are you sure you want to delete this meeting? This cannot be undone.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => deleteMeeting(meeting.id) },
          ]);
        }}
      >
        <Ionicons name="trash-outline" size={24} color={colors.textOnPrimary} />
      </Pressable>
    );
  };

  return (
    <Animated.View entering={FadeInDown.delay(index * 60).duration(400)}>
      <Swipeable renderRightActions={renderRightActions} overshootRight={false}>
        <Card
          onPress={() => router.push(`/meeting/${meeting.id}`)}
          variant="elevated"
          style={styles.meetingCard}
        >
          <View style={styles.cardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.bodyMedium, { color: colors.textPrimary }]} numberOfLines={2}>
                {meeting.title}
              </Text>
              <View style={styles.cardMeta}>
                <Ionicons
                  name={channelIcons[meeting.channel] as any || 'mic-outline'}
                  size={14}
                  color={colors.textTertiary}
                />
                <Text style={[typography.small, { color: colors.textTertiary, marginLeft: 4 }]}>
                  {formatDate(meeting.startedAt || meeting.createdAt)}
                </Text>
              </View>
            </View>
            <StatusIndicator status={status} />
          </View>

          {meeting.notesStatus === 'completed' && (
            <View style={styles.cardChips}>
              <Chip label="Notes ready" variant="success" />
            </View>
          )}
        </Card>
      </Swipeable>
    </Animated.View>
  );
}

function EmptyState() {
  return (
    <Animated.View entering={FadeIn.delay(200).duration(600)} style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <Ionicons name="mic-outline" size={48} color={colors.accent} />
      </View>
      <Text style={[typography.h3, { color: colors.textPrimary, marginTop: spacing.xl }]}>
        No meetings yet
      </Text>
      <Text
        style={[
          typography.body,
          { color: colors.textSecondary, marginTop: spacing.sm, textAlign: 'center' },
        ]}
      >
        Tap the button below to record your first meeting and turn it into searchable notes.
      </Text>
    </Animated.View>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const netInfo = useNetInfo();
  const { meetings, folders, isLoading, fetchMeetings, fetchFolders, activeFolderId, setActiveFolder, createFolder } = useMeetingsStore();
  const [search, setSearch] = useState('');
  const [isFolderModalVisible, setIsFolderModalVisible] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  useEffect(() => {
    fetchMeetings();
    fetchFolders();
  }, []);

  const onRefresh = useCallback(() => {
    fetchMeetings(search || undefined, activeFolderId);
  }, [search, activeFolderId]);

  const handleCreateFolder = () => {
    if (Platform.OS === 'ios') {
      Alert.prompt(
        'New Folder',
        'Enter a name for the new folder',
        [
          { text: 'Cancel', style: 'cancel' },
          { 
            text: 'Create', 
            onPress: async (text?: string) => {
              if (text) {
                const newId = await createFolder(text);
                setActiveFolder(newId);
              }
            } 
          },
        ],
        'plain-text'
      );
    } else {
      setIsFolderModalVisible(true);
    }
  };

  const submitFolder = async () => {
    if (newFolderName.trim()) {
      const newId = await createFolder(newFolderName.trim());
      setActiveFolder(newId);
      setNewFolderName('');
      setIsFolderModalVisible(false);
    }
  };

  const handleStartMeeting = async () => {
    if (netInfo.isConnected === false) {
      Alert.alert('Offline Mode', 'You must be connected to the internet to record or process new meetings.');
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    
    const state = useMeetingsStore.getState();
    try {
      const meetingId = await state.createMeeting({
        title: `Meeting — ${new Date().toLocaleDateString()}`,
        channel: 'in_person',
        languageHint: 'mixed',
        folderId: state.activeFolderId || undefined,
      });
      await state.startMeeting(meetingId);
      router.push(`/recording/${meetingId}`);
    } catch (err) {
      Alert.alert('Error', 'Failed to start meeting. Please try again.');
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={[typography.hero, { color: colors.textPrimary }]}>Meetings</Text>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Ionicons name="search-outline" size={18} color={colors.textTertiary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search meetings..."
          placeholderTextColor={colors.textTertiary}
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={() => fetchMeetings(search || undefined)}
          returnKeyType="search"
        />
      </View>

      {/* Folders Scroll */}
      <View style={{ paddingVertical: spacing.md }}>
        <ScrollView 
          horizontal 
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: spacing['2xl'], gap: spacing.sm }}
        >
          <Pressable 
            onPress={() => setActiveFolder(null)}
            style={[styles.folderChip, activeFolderId === null && styles.folderChipActive]}
          >
            <Text style={[typography.smallMedium, { color: activeFolderId === null ? colors.textOnPrimary : colors.textPrimary }]}>
              All Meetings
            </Text>
          </Pressable>
          {folders.map(f => (
            <Pressable 
              key={f.id}
              onPress={() => setActiveFolder(f.id)}
              style={[styles.folderChip, activeFolderId === f.id && styles.folderChipActive]}
            >
              <Text style={[typography.smallMedium, { color: activeFolderId === f.id ? colors.textOnPrimary : colors.textPrimary }]}>
                {f.name}
              </Text>
            </Pressable>
          ))}
          <Pressable onPress={handleCreateFolder} style={styles.folderChipDashed}>
            <Ionicons name="add" size={16} color={colors.textSecondary} />
            <Text style={[typography.smallMedium, { color: colors.textSecondary, marginLeft: 4 }]}>
              Folder
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Meeting List */}
      <View style={{ flex: 1, paddingHorizontal: spacing['2xl'] }}>
        <FlashList
          data={meetings}
          keyExtractor={(item) => item.id}
          renderItem={({ item, index }) => <MeetingCard meeting={item} index={index} />}
          // @ts-ignore
          estimatedItemSize={120}
          contentContainerStyle={{ paddingBottom: 120 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={!isLoading ? <EmptyState /> : null}
          refreshControl={
            <RefreshControl
              refreshing={isLoading && meetings.length === 0} // Only show top spinner if fully empty
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          onEndReached={() => {
            const { total, page, isLoading } = useMeetingsStore.getState();
            if (!isLoading && meetings.length < total) {
              fetchMeetings(search || undefined, activeFolderId, page + 1);
            }
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            isLoading && meetings.length > 0 ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ padding: spacing.lg }} />
            ) : null
          }
        />
      </View>

      {/* Floating Start Button */}
      <Animated.View
        entering={FadeInDown.delay(300).duration(500).springify()}
        style={[styles.fabContainer, { bottom: insets.bottom + 100 }]}
      >
        <Pressable
          onPress={handleStartMeeting}
          style={({ pressed }) => [
            styles.fab,
            netInfo.isConnected === false && { backgroundColor: colors.surfaceElevated, opacity: 0.8 },
            pressed && { transform: [{ scale: 0.95 }], opacity: 0.9 },
          ]}
        >
          <Ionicons name={netInfo.isConnected === false ? "cloud-offline" : "mic"} size={28} color={netInfo.isConnected === false ? colors.textSecondary : colors.textOnPrimary} />
          <Text style={[typography.bodyMedium, { color: netInfo.isConnected === false ? colors.textSecondary : colors.textOnPrimary, marginLeft: spacing.sm }]}>
            {netInfo.isConnected === false ? 'Offline' : 'New Meeting'}
          </Text>
        </Pressable>
      </Animated.View>

      {/* Folder Creation Modal (Android Fallback) */}
      <Modal
        visible={isFolderModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsFolderModalVisible(false)}
      >
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <Animated.View entering={FadeIn.duration(200)} style={styles.modalContent}>
            <Text style={[typography.h3, { color: colors.textPrimary, marginBottom: spacing.sm }]}>New Folder</Text>
            <Text style={[typography.body, { color: colors.textSecondary, marginBottom: spacing.lg }]}>Enter a name for the new folder</Text>
            
            <TextInput
              style={styles.modalInput}
              placeholder="Folder name"
              placeholderTextColor={colors.textTertiary}
              value={newFolderName}
              onChangeText={setNewFolderName}
              autoFocus
              autoCapitalize="words"
            />
            
            <View style={styles.modalButtons}>
              <Pressable 
                onPress={() => {
                  setIsFolderModalVisible(false);
                  setNewFolderName('');
                }}
                style={styles.modalButton}
              >
                <Text style={[typography.bodyMedium, { color: colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable 
                onPress={submitFolder}
                style={[styles.modalButton, styles.modalButtonPrimary]}
              >
                <Text style={[typography.bodyMedium, { color: colors.textOnPrimary }]}>Create</Text>
              </Pressable>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing['2xl'],
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing['2xl'],
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    height: 44,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  searchInput: {
    flex: 1,
    marginLeft: spacing.sm,
    ...typography.body,
    color: colors.textPrimary,
  },
  meetingCard: {
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  cardChips: {
    flexDirection: 'row',
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  emptyState: {
    alignItems: 'center',
    paddingTop: spacing['6xl'],
    paddingHorizontal: spacing['3xl'],
  },
  emptyIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.accent + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabContainer: {
    position: 'absolute',
    right: spacing['2xl'],
    left: spacing['2xl'],
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    height: 56,
    borderRadius: borderRadius.lg,
    ...shadows.lg,
  },
  folderChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  folderChipActive: {
    backgroundColor: colors.primary,
  },
  folderChipDashed: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: 'transparent',
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.textTertiary,
    borderStyle: 'dashed',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing['2xl'],
  },
  modalContent: {
    width: '100%',
    backgroundColor: colors.background,
    borderRadius: borderRadius.lg,
    padding: spacing['2xl'],
    ...shadows.lg,
  },
  modalInput: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    height: 48,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...typography.body,
    color: colors.textPrimary,
    marginBottom: spacing.xl,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
  },
  modalButton: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  modalButtonPrimary: {
    backgroundColor: colors.primary,
  },
});
