// ======================================
// Meeting Detail Screen — Structured notes, transcript, chat
// ======================================
import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Alert,
  Share,
  Linking,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  FlatList,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { FlashList } from '@shopify/flash-list';
import { Card, Chip, Button, StatusIndicator } from '../../src/components';
import { useMeetingsStore } from '../../src/stores/meetingsStore';
import { api } from '../../src/services/api';
import { colors, spacing, typography, borderRadius, shadows } from '../../src/theme';
import Markdown from 'react-native-markdown-display';
import { useAudioPlayer } from 'expo-audio';

type Tab = 'overview' | 'transcript';

// Deterministic speaker color palette
const SPEAKER_COLORS = [
  '#6366F1', // Indigo
  '#8B5CF6', // Violet
  '#EC4899', // Pink
  '#F59E0B', // Amber
  '#10B981', // Emerald
  '#06B6D4', // Cyan
  '#F97316', // Orange
  '#14B8A6', // Teal
];

function getSpeakerColor(index: number): string {
  return SPEAKER_COLORS[index % SPEAKER_COLORS.length];
}

function SectionHeader({ title, count }: { title: string; count?: number }) {
  return (
    <View style={detailStyles.sectionHeader}>
      <Text style={[typography.h3, { color: colors.textPrimary }]}>{title}</Text>
      {count !== undefined && count > 0 && (
        <Chip label={`${count}`} variant="accent" />
      )}
    </View>
  );
}

export default function MeetingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { currentMeeting, fetchMeetingDetail, isLoading, folders, moveMeetingToFolder, renameSpeaker, updateMeetingTitle } = useMeetingsStore();
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [exporting, setExporting] = useState(false);
  const [renameModalVisible, setRenameModalVisible] = useState(false);
  const [renamingSpeaker, setRenamingSpeaker] = useState<{ id: string; name: string } | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState<string | null>(null);
  const [renameTitleModalVisible, setRenameTitleModalVisible] = useState(false);
  const [renameTitleInput, setRenameTitleInput] = useState('');

  // Meeting-scoped Patrick chat
  const [chatVisible, setChatVisible] = useState(false);
  const [chatMessages, setChatMessages] = useState<Array<{ id: string; role: string; content: string; suggestions?: string[] }>>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatThreadId, setChatThreadId] = useState<string | null>(null);
  const chatListRef = useRef<FlatList>(null);

  const speakerColorMap = useMemo(() => {
    const map = new Map<string, string>();
    currentMeeting?.speakers?.forEach((s: any, i: number) => {
      map.set(s.id, getSpeakerColor(i));
    });
    return map;
  }, [currentMeeting?.speakers]);

  // Audio player setup
  const audioUrl = currentMeeting?.audio?.[0]?.url;
  const player = useAudioPlayer(audioUrl || null);

  const handlePlaySnippet = (speakerId: string) => {
    if (!player) return;
    const firstSegment = currentMeeting?.segments?.find((seg: any) => seg.speakerId === speakerId);
    if (firstSegment) {
      player.seekTo(firstSegment.startMs);
      player.play();
    }
  };

  const handleSeekAndPlay = (startMs: number) => {
    if (!player) return;
    player.seekTo(startMs);
    player.play();
  };

  // Calculate total words to get contribution %
  const totalWords = useMemo(() => {
    return currentMeeting?.segments?.reduce((acc: number, seg: any) => acc + (seg.text?.split(/\\s+/).length || 0), 0) || 1;
  }, [currentMeeting?.segments]);

  const speakerContribution = useMemo(() => {
    const map = new Map<string, number>();
    currentMeeting?.segments?.forEach((seg: any) => {
      const words = seg.text?.split(/\\s+/).length || 0;
      map.set(seg.speakerId, (map.get(seg.speakerId) || 0) + words);
    });
    return map;
  }, [currentMeeting?.segments]);

  useEffect(() => {
    if (id) fetchMeetingDetail(id);
  }, [id]);

  const handleExport = async () => {
    if (!id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setExporting(true);
    try {
      await api(`/meetings/${id}/export/coda`, { method: 'POST' });
      Alert.alert('Exported', 'Meeting exported to Coda successfully.');
    } catch (err: any) {
      Alert.alert('Export Failed', err.message);
    } finally {
      setExporting(false);
    }
  };
  
  const handleMoveFolder = () => {
    if (!id || !folders.length) {
      if (!folders.length) Alert.alert('No folders', 'Create a folder on the home screen first.');
      return;
    }
    
    Alert.alert(
      'Move to Folder',
      'Select a destination folder',
      [
        { text: 'None (Unarchive)', onPress: () => moveMeetingToFolder(id, null) },
        ...folders.map(f => ({
          text: f.name,
          onPress: () => moveMeetingToFolder(id, f.id)
        })),
        { text: 'Cancel', style: 'cancel' }
      ]
    );
  };

  const handleNativeShare = async () => {
    if (!currentMeeting || !id) return;
    
    try {
      const res = await api(`/meetings/${id}/share`, { method: 'POST' });
      const shareUrl = `https://your-api.onrender.com/s/${res.shareToken}`;

      let shareText = `Check out the notes and action items from our meeting: ${currentMeeting.title}\n\n${shareUrl}`;

      await Share.share({
        message: shareText,
        title: `Meeting Notes: ${currentMeeting.title}`,
        url: shareUrl, // iOS only
      });
    } catch (error: any) {
      Alert.alert('Error sharing', error.message);
    }
  };

  const handleEmailSummary = () => {
    if (!currentMeeting) return;
    
    const emails = currentMeeting.participants?.map(p => p.externalRef || '').filter(Boolean).join(',') || '';
    
    let body = `Meeting Summary: ${currentMeeting.title}\n\n`;
    if (currentMeeting.notes?.executiveSummary) {
      body += `${currentMeeting.notes.executiveSummary}\n\n`;
    }
    body += `Please see the app for full details, decisions, and action items.\n`;
    
    const subject = `Meeting Summary: ${currentMeeting.title}`;
    const url = `mailto:${emails}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    
    Linking.openURL(url).catch(() => Alert.alert('Error', 'Could not open email client.'));
  };

  if (isLoading || !currentMeeting) {
    return (
      <View style={[detailStyles.loadingContainer, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const m = currentMeeting;
  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'overview', label: 'Insights Dashboard' },
    { key: 'transcript', label: 'Transcript' },
  ];

  return (
    <View style={[detailStyles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={detailStyles.header}>
        <Pressable onPress={() => router.back()} style={detailStyles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title=""
            onPress={handleMoveFolder}
            variant="secondary"
            size="sm"
            icon={<Ionicons name="folder-open-outline" size={16} color={colors.textPrimary} />}
          />
          <Button
            title="Share"
            onPress={handleNativeShare}
            variant="secondary"
            size="sm"
            icon={<Ionicons name="share-social-outline" size={16} color={colors.textPrimary} />}
          />
          <Button
            title={exporting ? '' : 'Export'}
            onPress={handleExport}
            variant="secondary"
            size="sm"
            loading={exporting}
            icon={<Ionicons name="document-text-outline" size={16} color={colors.textPrimary} />}
          />
        </View>
      </View>

      {/* Meeting title + meta */}
      <View style={{ paddingHorizontal: spacing['2xl'], paddingTop: spacing.md }}>
        <Animated.View entering={FadeIn.duration(400)}>
          {currentMeeting.transcript?.engine === 'groq' && (
            <View style={{ backgroundColor: colors.warning + '20', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Ionicons name="warning-outline" size={16} color={colors.warning} />
              <Text style={[typography.small, { color: colors.warning, flex: 1 }]}>Speaker separation is limited (using fallback engine).</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[typography.h1, { color: colors.textPrimary, flex: 1, marginRight: spacing.sm }]} numberOfLines={2}>{m.title}</Text>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                setRenameTitleInput(m.title);
                setRenameTitleModalVisible(true);
              }}
              style={{ padding: spacing.sm }}
            >
              <Ionicons name="pencil-outline" size={20} color={colors.textTertiary} />
            </Pressable>
          </View>
          <View style={detailStyles.metaRow}>
            <Chip
              label={m.channel.replace('_', '-')}
              variant="default"
              icon={<Ionicons name="people-outline" size={12} color={colors.textSecondary} />}
            />
            <Chip label={m.languageHint.toUpperCase()} variant="default" />
            <StatusIndicator
              status={m.notesStatus === 'completed' ? 'ready' : m.notesStatus === 'processing' ? 'processing' : 'idle'}
            />
          </View>
        </Animated.View>
      </View>

      {/* Who's Here — Speaker overview */}
      {m.speakers && m.speakers.length > 0 && (
        <Animated.View entering={FadeIn.delay(100).duration(400)}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: spacing['2xl'], gap: spacing.sm, paddingBottom: spacing.sm }}
          >
            {m.speakers.map((s: any, i: number) => {
              const color = speakerColorMap.get(s.id) || colors.textTertiary;
              const initials = (s.displayName || s.label || '?').split(' ').map((w: string) => w[0]).join('').toUpperCase().slice(0, 2);
              const contribution = speakerContribution.get(s.id) || 0;
              const percentage = Math.round((contribution / totalWords) * 100);
              return (
                <Pressable
                  key={s.id}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setRenamingSpeaker({ id: s.id, name: s.displayName || s.label });
                    setRenameInput(s.displayName || s.label);
                    setRenameModalVisible(true);
                  }}
                  style={({ pressed }) => [
                    {
                      alignItems: 'center',
                      paddingHorizontal: spacing.sm,
                      paddingVertical: spacing.xs,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <View style={[
                    {
                      width: 44, height: 44, borderRadius: 22,
                      backgroundColor: color + '20',
                      borderWidth: 2, borderColor: color,
                      alignItems: 'center', justifyContent: 'center',
                    },
                  ]}>
                    <Text style={{ color, fontWeight: '700', fontSize: 14 }}>{initials}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 2 }}>
                    <Text style={[typography.small, { color: colors.textPrimary }]} numberOfLines={1}>
                      {s.displayName || s.label}
                    </Text>
                    {!s.isVerified && s.isKnownPerson && (
                      <Ionicons name="sparkles" size={10} color={colors.accent} />
                    )}
                  </View>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>{percentage}%</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      )}

      {/* Tab bar */}
      <View style={detailStyles.tabBar}>
        <View style={detailStyles.tabBarContent}>
          {tabs.map((tab) => (
            <Pressable
              key={tab.key}
              onPress={() => {
                setActiveTab(tab.key);
                Haptics.selectionAsync();
              }}
              style={[
                detailStyles.tab,
                activeTab === tab.key && detailStyles.tabActive,
              ]}
            >
              <Text
                style={[
                  typography.captionMedium,
                  { color: activeTab === tab.key ? colors.primary : colors.textSecondary },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Tab content */}
      <View style={{ flex: 1 }}>
        {activeTab === 'overview' && (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={detailStyles.scrollContent}>
            <Animated.View entering={FadeInDown.duration(300)}>
              
              {/* SUMMARY SECTION */}
              <View style={detailStyles.sectionHeader}>
                <Text style={[typography.h3, { color: colors.textPrimary }]}>Summary</Text>
                {m.notes && (
                  <Button
                    title="Email"
                    onPress={handleEmailSummary}
                    variant="accent"
                    size="sm"
                    icon={<Ionicons name="mail-outline" size={14} color={colors.primary} />}
                  />
                )}
              </View>
              {m.notes ? (
                <>
                  {m.notes.executiveSummary && (
                    <Card variant="elevated" style={detailStyles.summaryCard}>
                      <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.sm }]}>EXECUTIVE SUMMARY</Text>
                      <Text style={[typography.body, { color: colors.textPrimary }]}>{m.notes.executiveSummary}</Text>
                    </Card>
                  )}
                  <Card variant="elevated" style={detailStyles.summaryCard}>
                    <Markdown style={markdownStyles}>{m.notes.summary}</Markdown>
                  </Card>
                  {m.notes.detailedNotes && (
                    <>
                      <SectionHeader title="Detailed Notes" />
                      <Card variant="elevated" style={detailStyles.summaryCard}>
                        <Markdown style={markdownStyles}>{m.notes.detailedNotes}</Markdown>
                      </Card>
                    </>
                  )}
                  {m.notes.keyTakeaways && m.notes.keyTakeaways.length > 0 && (
                    <Card variant="elevated" style={detailStyles.summaryCard}>
                      <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.md }]}>KEY TAKEAWAYS</Text>
                      {m.notes.keyTakeaways.map((t: string, i: number) => (
                        <View key={i} style={detailStyles.takeawayItem}>
                          <View style={detailStyles.takeawayDot} />
                          <Text style={[typography.body, { color: colors.textPrimary, flex: 1 }]}>{t}</Text>
                        </View>
                      ))}
                    </Card>
                  )}
                </>
              ) : (
                <Card variant="default" style={detailStyles.emptyCard}>
                  <Text style={[typography.body, { color: colors.textSecondary }]}>No summary generated yet.</Text>
                </Card>
              )}

              {/* ACTION ITEMS SECTION */}
              <SectionHeader title="Action Items" count={m.actionItems?.length} />
              {m.actionItems && m.actionItems.length > 0 ? (
                m.actionItems.map((a: any) => (
                  <Card key={a.id} variant="elevated" style={detailStyles.itemCard}>
                    <View style={detailStyles.itemHeader}>
                      <View style={[detailStyles.itemIcon, { backgroundColor: colors.warning + '20' }]}>
                        <Ionicons name="flag-outline" size={16} color={colors.warning} />
                      </View>
                      <Text style={[typography.bodyMedium, { color: colors.textPrimary, flex: 1 }]}>{a.text}</Text>
                    </View>
                    <View style={detailStyles.itemMeta}>
                      {a.ownerName && <Chip label={a.ownerName} variant="accent" />}
                      <Chip label={a.priority} variant={a.priority === 'high' || a.priority === 'critical' ? 'warning' : 'default'} />
                      <Chip label={a.status} variant={a.status === 'done' ? 'success' : 'default'} />
                    </View>
                  </Card>
                ))
              ) : (
                <Card variant="default" style={detailStyles.emptyCard}>
                  <Text style={[typography.body, { color: colors.textSecondary }]}>No action items extracted.</Text>
                </Card>
              )}

              {/* DECISIONS SECTION */}
              <SectionHeader title="Decisions" count={m.decisions?.length} />
              {m.decisions && m.decisions.length > 0 ? (
                m.decisions.map((d: any) => (
                  <Card key={d.id} variant="elevated" style={detailStyles.itemCard}>
                    <View style={detailStyles.itemHeader}>
                      <View style={[detailStyles.itemIcon, { backgroundColor: colors.info + '20' }]}>
                        <Ionicons name="checkmark-done-outline" size={16} color={colors.info} />
                      </View>
                      <Text style={[typography.bodyMedium, { color: colors.textPrimary, flex: 1 }]}>{d.text}</Text>
                    </View>
                    {d.category && <View style={detailStyles.itemMeta}><Chip label={d.category} variant="default" /></View>}
                  </Card>
                ))
              ) : (
                <Card variant="default" style={detailStyles.emptyCard}>
                  <Text style={[typography.body, { color: colors.textSecondary }]}>No decisions recorded.</Text>
                </Card>
              )}

              {/* RISKS SECTION */}
              {m.risks && m.risks.length > 0 && (
                <>
                  <SectionHeader title="Risks" count={m.risks.length} />
                  {m.risks.map((r: any) => (
                    <Card key={r.id} variant="elevated" style={detailStyles.itemCard}>
                      <View style={detailStyles.itemHeader}>
                        <View style={[detailStyles.itemIcon, { backgroundColor: colors.error + '20' }]}>
                          <Ionicons name="warning-outline" size={16} color={colors.error} />
                        </View>
                        <Text style={[typography.bodyMedium, { color: colors.textPrimary, flex: 1 }]}>{r.text}</Text>
                      </View>
                      <View style={detailStyles.itemMeta}>
                        <Chip label={r.severity} variant={r.severity === 'high' || r.severity === 'critical' ? 'warning' : 'default'} />
                        {r.mitigation && (
                          <Text style={[typography.small, { color: colors.textSecondary, marginTop: spacing.sm }]}>Mitigation: {r.mitigation}</Text>
                        )}
                      </View>
                    </Card>
                  ))}
                </>
              )}

            </Animated.View>
          </ScrollView>
        )}

        {activeTab === 'transcript' && (
          <Animated.View entering={FadeInDown.duration(300)} style={{ flex: 1 }}>
            {/* Speaker filter chips */}
            {m.speakers && m.speakers.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: spacing['2xl'], gap: spacing.sm, paddingBottom: spacing.md }}
              >
                <Pressable
                  onPress={() => setSpeakerFilter(null)}
                  style={[
                    {
                      paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
                      borderRadius: borderRadius.full,
                      backgroundColor: speakerFilter === null ? colors.primary : colors.surfaceElevated,
                    },
                  ]}
                >
                  <Text style={[typography.smallMedium, { color: speakerFilter === null ? colors.textOnPrimary : colors.textPrimary }]}>
                    All
                  </Text>
                </Pressable>
                {m.speakers.map((s: any, i: number) => {
                  const color = speakerColorMap.get(s.id) || colors.textTertiary;
                  const isActive = speakerFilter === s.id;
                  return (
                    <Pressable
                      key={s.id}
                      onPress={() => setSpeakerFilter(isActive ? null : s.id)}
                      style={[
                        {
                          paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
                          borderRadius: borderRadius.full,
                          backgroundColor: isActive ? color : colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: isActive ? color : 'transparent',
                        },
                      ]}
                    >
                      <Text style={[typography.smallMedium, { color: isActive ? '#fff' : colors.textPrimary }]}>
                        {s.displayName || s.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {/* Transcript segments */}
            <View style={{ flex: 1, paddingHorizontal: spacing['2xl'] }}>
              {m.segments && m.segments.length > 0 ? (
                <FlashList
                  data={speakerFilter ? m.segments.filter((seg: any) => seg.speakerId === speakerFilter) : m.segments}
                  keyExtractor={(item: any) => item.id}
                  // @ts-ignore
                  estimatedItemSize={80}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingBottom: spacing['6xl'] }}
                  renderItem={({ item: seg }) => {
                    const speaker = m.speakers?.find((s: any) => s.id === seg.speakerId);
                    const speakerName = speaker?.displayName || speaker?.label || 'Speaker';
                    const color = speakerColorMap.get(seg.speakerId) || colors.textTertiary;
                    
                    const formatTime = (ms: number) => {
                      const totalSec = Math.floor(ms / 1000);
                      const mins = Math.floor(totalSec / 60);
                      const secs = totalSec % 60;
                      return `${mins}:${secs.toString().padStart(2, '0')}`;
                    };
                    
                    return (
                      <View style={{ marginBottom: spacing.md, flexDirection: 'row' }}>
                        {/* Color bar */}
                        <View style={{ width: 3, borderRadius: 2, backgroundColor: color, marginRight: spacing.md, marginTop: 2 }} />
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                            <Pressable
                              onPress={() => {
                                if (!speaker) return;
                                Haptics.selectionAsync();
                                setRenamingSpeaker({ id: speaker.id, name: speakerName });
                                setRenameInput(speakerName);
                                setRenameModalVisible(true);
                              }}
                            >
                              <Text style={[typography.label, { color }]}>
                                {speakerName}
                              </Text>
                            </Pressable>
                            {speaker && !speaker.isVerified && speaker.isKnownPerson && (
                              <Ionicons name="sparkles" size={10} color={colors.accent} />
                            )}
                            <Text style={[typography.small, { color: colors.textTertiary }]}>
                              {formatTime(seg.startMs)}
                            </Text>
                          </View>
                          <Pressable onPress={() => handleSeekAndPlay(seg.startMs)}>
                            <Text style={[typography.body, { color: colors.textPrimary, lineHeight: 24, marginTop: 2 }]}>
                              {seg.text}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  }}
                />
              ) : m.transcript ? (
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: spacing['6xl'] }}>
                  <Card variant="elevated" padding="lg">
                    <Text style={[typography.body, { color: colors.textPrimary, lineHeight: 26 }]}>{m.transcript.rawText}</Text>
                  </Card>
                </ScrollView>
              ) : (
                <Card variant="default" style={detailStyles.emptyCard}>
                  <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center' }]}>
                    No transcript available
                  </Text>
                </Card>
              )}
            </View>
          </Animated.View>
        )}
      </View>

      {/* Rename Speaker Modal */}
      <Modal
        visible={renameModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{
            flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'center', alignItems: 'center',
            padding: spacing['2xl'],
          }}
        >
          <Animated.View entering={FadeIn.duration(200)} style={{
            width: '100%', backgroundColor: colors.background,
            borderRadius: borderRadius.lg, padding: spacing['2xl'],
            ...shadows.lg,
          }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[typography.h3, { color: colors.textPrimary, marginBottom: spacing.md }]}>Rename Speaker</Text>
                <Pressable
                  onPress={() => {
                    if (renamingSpeaker) handlePlaySnippet(renamingSpeaker.id);
                  }}
                  style={{ padding: spacing.sm, marginBottom: spacing.md }}
                >
                  <Ionicons name="play-circle" size={28} color={colors.primary} />
                </Pressable>
              </View>
            <Text style={[typography.body, { color: colors.textSecondary, marginBottom: spacing.lg }]}>
              Enter the correct name for this speaker
            </Text>
            
            <TextInput
              style={{
                backgroundColor: colors.surfaceElevated,
                borderRadius: borderRadius.md,
                paddingHorizontal: spacing.md,
                height: 48,
                borderWidth: 1,
                borderColor: colors.borderLight,
                ...typography.body,
                color: colors.textPrimary,
                marginBottom: spacing.xl,
              }}
              placeholder="e.g. John Doe"
              placeholderTextColor={colors.textTertiary}
              value={renameInput}
              onChangeText={setRenameInput}
              autoFocus
              autoCapitalize="words"
            />
            
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md }}>
              <Pressable
                onPress={() => {
                  setRenameModalVisible(false);
                  setRenamingSpeaker(null);
                  setRenameInput('');
                }}
                style={{ paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: borderRadius.md }}
              >
                <Text style={[typography.bodyMedium, { color: colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  if (renamingSpeaker && renameInput.trim() && id) {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    try {
                      await renameSpeaker(id, renamingSpeaker.id, renameInput.trim());
                    } catch {}
                    setRenameModalVisible(false);
                    setRenamingSpeaker(null);
                    setRenameInput('');
                  }
                }}
                style={{
                  paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
                  borderRadius: borderRadius.md, backgroundColor: colors.primary,
                }}
              >
                <Text style={[typography.bodyMedium, { color: colors.textOnPrimary }]}>Save</Text>
              </Pressable>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Rename Title Modal */}
      <Modal
        visible={renameTitleModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTitleModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{
            flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'center', alignItems: 'center',
            padding: spacing['2xl'],
          }}
        >
          <Animated.View entering={FadeIn.duration(200)} style={{
            width: '100%', backgroundColor: colors.background,
            borderRadius: borderRadius.lg, padding: spacing['2xl'],
            ...shadows.lg,
          }}>
            <Text style={[typography.h3, { color: colors.textPrimary, marginBottom: spacing.sm }]}>Rename Meeting</Text>
            <Text style={[typography.body, { color: colors.textSecondary, marginBottom: spacing.lg }]}>
              Enter a new title for this meeting
            </Text>
            
            <TextInput
              style={{
                backgroundColor: colors.surfaceElevated,
                borderRadius: borderRadius.md,
                paddingHorizontal: spacing.md,
                height: 48,
                borderWidth: 1,
                borderColor: colors.borderLight,
                ...typography.body,
                color: colors.textPrimary,
                marginBottom: spacing.xl,
              }}
              placeholder="Meeting Title"
              placeholderTextColor={colors.textTertiary}
              value={renameTitleInput}
              onChangeText={setRenameTitleInput}
              autoFocus
              autoCapitalize="words"
            />
            
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md }}>
              <Pressable
                onPress={() => {
                  setRenameTitleModalVisible(false);
                  setRenameTitleInput('');
                }}
                style={{ paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: borderRadius.md }}
              >
                <Text style={[typography.bodyMedium, { color: colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  if (renameTitleInput.trim() && id) {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    try {
                      await updateMeetingTitle(id, renameTitleInput.trim());
                    } catch {}
                    setRenameTitleModalVisible(false);
                    setRenameTitleInput('');
                  }
                }}
                style={{
                  paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
                  borderRadius: borderRadius.md, backgroundColor: colors.primary,
                }}
              >
                <Text style={[typography.bodyMedium, { color: colors.textOnPrimary }]}>Save</Text>
              </Pressable>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Ask Patrick FAB */}
      {!chatVisible && (
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            setChatVisible(true);
          }}
          style={({ pressed }) => [{
            position: 'absolute',
            bottom: insets.bottom + 20,
            right: spacing['2xl'],
            backgroundColor: colors.primary,
            borderRadius: borderRadius.full,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.md,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            ...shadows.lg,
          }, pressed && { opacity: 0.8, transform: [{ scale: 0.95 }] }]}
        >
          <Ionicons name="sparkles" size={18} color={colors.textOnPrimary} />
          <Text style={[typography.bodyMedium, { color: colors.textOnPrimary }]}>Ask Patrick</Text>
        </Pressable>
      )}

      {/* Meeting-Scoped Chat Modal */}
      <Modal
        visible={chatVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setChatVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1, backgroundColor: colors.background }}
        >
          {/* Chat Header */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing['2xl'], borderBottomWidth: 1, borderBottomColor: colors.borderLight }}>
            <View>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>Patrick</Text>
              <Text style={[typography.small, { color: colors.textSecondary }]} numberOfLines={1}>
                Asking about: {m?.title || 'this meeting'}
              </Text>
            </View>
            <Pressable onPress={() => setChatVisible(false)}>
              <Ionicons name="close-circle" size={28} color={colors.textTertiary} />
            </Pressable>
          </View>

          {/* Chat Messages */}
          <FlatList
            ref={chatListRef}
            data={chatMessages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: spacing['2xl'], paddingBottom: spacing.lg }}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => chatListRef.current?.scrollToEnd()}
            ListEmptyComponent={() => (
              <View style={{ alignItems: 'center', paddingTop: spacing['3xl'] }}>
                <Text style={{ fontSize: 32 }}>🤖</Text>
                <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md }]}>
                  Ask me anything about this meeting
                </Text>
              </View>
            )}
            renderItem={({ item }) => (
              <View style={[{
                maxWidth: '85%',
                padding: spacing.lg,
                borderRadius: borderRadius.lg,
                marginBottom: spacing.md,
              }, item.role === 'user'
                ? { alignSelf: 'flex-end', backgroundColor: colors.primary, borderBottomRightRadius: borderRadius.xs }
                : { alignSelf: 'flex-start', backgroundColor: colors.surfaceElevated, borderBottomLeftRadius: borderRadius.xs, ...shadows.sm }
              ]}>
                {item.role === 'user' ? (
                  <Text style={[typography.body, { color: colors.textOnPrimary }]}>{item.content}</Text>
                ) : (
                  <Markdown style={{
                    body: { ...typography.body, color: colors.textPrimary },
                    strong: { fontWeight: '700' as const },
                    paragraph: { marginTop: 0, marginBottom: 6 },
                  }}>{item.content}</Markdown>
                )}
                {/* Suggestion chips */}
                {item.suggestions && item.suggestions.length > 0 && (
                  <View style={{ marginTop: spacing.sm, gap: spacing.xs }}>
                    {item.suggestions.map((s, i) => (
                      <Pressable
                        key={i}
                        onPress={async () => {
                          Haptics.selectionAsync();
                          const userMsg = { id: Date.now().toString(), role: 'user', content: s };
                          setChatMessages(prev => [...prev, userMsg]);
                          setChatLoading(true);
                          try {
                            const res = await api(`/meetings/${id}/chat`, { method: 'POST', body: JSON.stringify({ message: s, threadId: chatThreadId || undefined }) });
                            if (!chatThreadId) setChatThreadId(res.data.threadId);
                            setChatMessages(prev => [...prev, { id: res.data.message.id, role: 'assistant', content: res.data.answer.answerText, suggestions: res.data.suggestions }]);
                          } catch (e: any) {
                            setChatMessages(prev => [...prev, { id: Date.now().toString() + '-e', role: 'assistant', content: 'Sorry, something went wrong.' }]);
                          } finally { setChatLoading(false); }
                        }}
                        style={({ pressed }) => [{
                          flexDirection: 'row', alignItems: 'center',
                          backgroundColor: colors.primary + '08', borderWidth: 1, borderColor: colors.primary + '15',
                          borderRadius: borderRadius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
                        }, pressed && { opacity: 0.7 }]}
                      >
                        <Ionicons name="arrow-forward-circle-outline" size={12} color={colors.primary} />
                        <Text style={[typography.small, { color: colors.primary, marginLeft: spacing.xs }]} numberOfLines={1}>{s}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            )}
          />

          {/* Loading */}
          {chatLoading && (
            <View style={{ paddingHorizontal: spacing['2xl'], paddingBottom: spacing.sm }}>
              <Text style={[typography.small, { color: colors.textTertiary, fontStyle: 'italic' }]}>Patrick is thinking...</Text>
            </View>
          )}

          {/* Chat Input */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: spacing['2xl'], paddingTop: spacing.sm, paddingBottom: insets.bottom + spacing.sm, borderTopWidth: 1, borderTopColor: colors.borderLight, gap: spacing.sm }}>
            <TextInput
              style={{
                flex: 1, minHeight: 44, maxHeight: 100, backgroundColor: colors.surfaceElevated,
                borderRadius: borderRadius.xl, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
                ...typography.body, color: colors.textPrimary, borderWidth: 1, borderColor: colors.borderLight,
              }}
              value={chatInput}
              onChangeText={setChatInput}
              placeholder="Ask about this meeting..."
              placeholderTextColor={colors.textTertiary}
              multiline
              maxLength={2000}
              returnKeyType="send"
              onSubmitEditing={async () => {
                const text = chatInput.trim();
                if (!text || chatLoading) return;
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                const userMsg = { id: Date.now().toString(), role: 'user', content: text };
                setChatMessages(prev => [...prev, userMsg]);
                setChatInput('');
                setChatLoading(true);
                try {
                  const res = await api(`/meetings/${id}/chat`, { method: 'POST', body: JSON.stringify({ message: text, threadId: chatThreadId || undefined }) });
                  if (!chatThreadId) setChatThreadId(res.data.threadId);
                  setChatMessages(prev => [...prev, { id: res.data.message.id, role: 'assistant', content: res.data.answer.answerText, suggestions: res.data.suggestions }]);
                } catch (e: any) {
                  setChatMessages(prev => [...prev, { id: Date.now().toString() + '-e', role: 'assistant', content: 'Sorry, something went wrong.' }]);
                } finally { setChatLoading(false); }
              }}
            />
            <Pressable
              onPress={async () => {
                const text = chatInput.trim();
                if (!text || chatLoading) return;
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                const userMsg = { id: Date.now().toString(), role: 'user', content: text };
                setChatMessages(prev => [...prev, userMsg]);
                setChatInput('');
                setChatLoading(true);
                try {
                  const res = await api(`/meetings/${id}/chat`, { method: 'POST', body: JSON.stringify({ message: text, threadId: chatThreadId || undefined }) });
                  if (!chatThreadId) setChatThreadId(res.data.threadId);
                  setChatMessages(prev => [...prev, { id: res.data.message.id, role: 'assistant', content: res.data.answer.answerText, suggestions: res.data.suggestions }]);
                } catch (e: any) {
                  setChatMessages(prev => [...prev, { id: Date.now().toString() + '-e', role: 'assistant', content: 'Sorry, something went wrong.' }]);
                } finally { setChatLoading(false); }
              }}
              disabled={!chatInput.trim() || chatLoading}
              style={({ pressed }) => [{
                width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary,
                alignItems: 'center', justifyContent: 'center',
              }, (!chatInput.trim() || chatLoading) && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.9 }] }]}
            >
              <Ionicons name="arrow-up" size={20} color={colors.textOnPrimary} />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const markdownStyles = StyleSheet.create({
  body: { ...(typography.body as object), color: colors.textPrimary, lineHeight: 26 },
  heading1: { ...(typography.h1 as object), color: colors.textPrimary, marginTop: spacing.lg, marginBottom: spacing.sm },
  heading2: { ...(typography.h2 as object), color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.sm },
  heading3: { ...(typography.h3 as object), color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.sm },
  strong: { fontFamily: 'Inter_600SemiBold', fontWeight: '600' },
  em: { fontStyle: 'italic' },
  link: { color: colors.primary, textDecorationLine: 'none' },
  bullet_list: { marginTop: spacing.sm, marginBottom: spacing.sm },
  list_item: { marginBottom: spacing.xs },
});

const detailStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  loadingContainer: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing['2xl'], paddingVertical: spacing.md },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingHorizontal: spacing['2xl'], paddingBottom: spacing['6xl'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
  tabBar: { marginTop: spacing.lg, marginBottom: spacing.md },
  tabBarContent: { flexDirection: 'row', paddingHorizontal: spacing['2xl'], gap: spacing.sm },
  tab: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, borderRadius: borderRadius.full, backgroundColor: colors.surfaceElevated },
  tabActive: { backgroundColor: colors.primary + '12' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg, marginTop: spacing.lg },
  summaryCard: { marginBottom: spacing.md },
  itemCard: { marginBottom: spacing.md },
  itemHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  itemIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  itemMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md, marginLeft: 44 },
  emptyCard: { paddingVertical: spacing['3xl'], alignItems: 'center' },
  takeawayItem: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.sm },
  takeawayDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary, marginTop: 9, marginRight: spacing.md },
});
