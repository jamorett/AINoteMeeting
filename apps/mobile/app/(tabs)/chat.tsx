// ======================================
// Chat Tab — Patrick AI Agent
// ======================================
import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Animated, {
  FadeInDown,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Markdown from 'react-native-markdown-display';
import { Card } from '../../src/components';
import { api } from '../../src/services/api';
import { colors, spacing, typography, borderRadius, shadows } from '../../src/theme';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  confidence?: number;
  sources?: Array<{ meetingId: string; meetingTitle: string; meetingDate: string; sourceStartMs?: number }>;
  suggestions?: string[];
}

// Animated typing dot
function TypingDot({ delay }: { delay: number }) {
  const opacity = useSharedValue(0.3);

  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 400, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.3, { duration: 400, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return <Animated.View style={[styles.typingDot, style, { marginLeft: delay > 0 ? 4 : 0 }]} />;
}

// Phased typing indicator inside a bubble
function ThinkingBubble({ elapsed }: { elapsed: number }) {
  const phase = elapsed < 2000 ? 'Searching your meetings...' : elapsed < 5000 ? 'Analyzing context...' : 'Composing answer...';
  const icon = elapsed < 2000 ? 'search-outline' : elapsed < 5000 ? 'analytics-outline' : 'create-outline';
  
  return (
    <View style={[styles.messageBubble, styles.assistantBubble, { paddingVertical: spacing.md }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Ionicons name={icon as any} size={14} color={colors.textTertiary} />
        <Text style={[typography.caption, { color: colors.textTertiary, fontStyle: 'italic' }]}>{phase}</Text>
        <View style={{ flexDirection: 'row', marginLeft: spacing.xs }}>
          <TypingDot delay={0} />
          <TypingDot delay={1} />
          <TypingDot delay={2} />
        </View>
      </View>
    </View>
  );
}

const FALLBACK_QUESTIONS = [
  "What action items came out of the last meeting?",
  "What decisions were made recently?",
  "Summarize my most recent meeting",
  "What risks were identified?",
];

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  const [historyThreads, setHistoryThreads] = useState<any[]>([]);
  const [exampleQuestions, setExampleQuestions] = useState<string[]>(FALLBACK_QUESTIONS);
  const [thinkingElapsed, setThinkingElapsed] = useState(0);
  const flatListRef = useRef<FlatList>(null);
  const thinkingTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Fetch dynamic examples on mount
  useEffect(() => {
    (async () => {
      try {
        const res = await api('/chat-examples');
        if (res.data && res.data.length > 0) {
          setExampleQuestions(res.data);
        }
      } catch { /* fallback to static */ }
    })();
  }, []);

  // Manage thinking timer
  useEffect(() => {
    if (isLoading) {
      setThinkingElapsed(0);
      thinkingTimer.current = setInterval(() => {
        setThinkingElapsed(prev => prev + 500);
      }, 500);
    } else {
      if (thinkingTimer.current) {
        clearInterval(thinkingTimer.current);
        thinkingTimer.current = null;
      }
      setThinkingElapsed(0);
    }
    return () => {
      if (thinkingTimer.current) clearInterval(thinkingTimer.current);
    };
  }, [isLoading]);

  const handleSend = async (overrideMessage?: string) => {
    const messageText = overrideMessage || input.trim();
    if (!messageText || isLoading) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: messageText,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const res = await api('/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: userMessage.content,
          threadId: threadId || undefined,
        }),
      });

      if (!threadId) setThreadId(res.data.threadId);

      const assistantMessage: Message = {
        id: res.data.message.id,
        role: 'assistant',
        content: res.data.answer.answerText,
        confidence: res.data.answer.confidence,
        sources: res.data.sources,
        suggestions: res.data.suggestions,
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err: any) {
      console.error('CHAT_FRONTEND_ERROR:', err?.message || err);
      const errorText = err?.message?.includes('Unauthorized') || err?.message?.includes('401')
        ? 'Your session has expired. Please log out and log back in.'
        : `Sorry, I could not process your question. Error: ${err?.message || 'Unknown error'}. Please try again.`;
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString() + '-err',
          role: 'assistant',
          content: errorText,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleNewChat = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setMessages([]);
    setThreadId(null);
    setInput('');
  };

  const handleExampleTap = (question: string) => {
    Haptics.selectionAsync();
    handleSend(question);
  };

  const mdStyles = {
    body: { ...typography.body, color: colors.textPrimary },
    strong: { fontWeight: '700' as const },
    bullet_list: { marginVertical: 4 },
    list_item: { marginVertical: 2 },
    paragraph: { marginTop: 0, marginBottom: 6 },
  };

  const getConfidenceInfo = (confidence?: number) => {
    if (!confidence || confidence >= 0.7) return { label: 'High confidence', color: colors.success, icon: 'shield-checkmark-outline' as const };
    if (confidence >= 0.4) return { label: 'Moderate confidence', color: colors.warning || '#F59E0B', icon: 'alert-circle-outline' as const };
    return { label: 'Low confidence', color: colors.error, icon: 'help-circle-outline' as const };
  };

  const renderMessage = ({ item, index }: { item: Message; index: number }) => (
    <Animated.View
      entering={FadeInDown.delay(50).duration(300)}
      style={[
        styles.messageBubble,
        item.role === 'user' ? styles.userBubble : styles.assistantBubble,
      ]}
    >
      {item.role === 'user' ? (
        <Text style={[typography.body, { color: colors.textOnPrimary }]}>
          {item.content}
        </Text>
      ) : (
        <Markdown style={mdStyles}>{item.content}</Markdown>
      )}

      {/* Confidence badge */}
      {item.role === 'assistant' && item.confidence != null && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, opacity: 0.7 }}>
          <Ionicons name={getConfidenceInfo(item.confidence).icon} size={12} color={getConfidenceInfo(item.confidence).color} />
          <Text style={[typography.small, { color: getConfidenceInfo(item.confidence).color, marginLeft: 4 }]}>
            {getConfidenceInfo(item.confidence).label}
          </Text>
        </View>
      )}

      {/* Tappable source buttons */}
      {item.sources && item.sources.length > 0 && (
        <View style={styles.sourcesContainer}>
          <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.sm }]}>
            SOURCES
          </Text>
          {item.sources.map((s, i) => (
            <Pressable
              key={i}
              onPress={() => {
                Haptics.selectionAsync();
                router.push(`/meeting/${s.meetingId}`);
              }}
              style={({ pressed }) => [
                styles.sourceButton,
                pressed && { opacity: 0.7, transform: [{ scale: 0.98 }] },
              ]}
            >
              <Ionicons name="document-text-outline" size={16} color={colors.primary} />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={[typography.captionMedium, { color: colors.textPrimary }]} numberOfLines={1}>
                  {s.meetingTitle}
                </Text>
                {s.meetingDate && (
                  <Text style={[typography.small, { color: colors.textTertiary, marginTop: 2 }]}>
                    {new Date(s.meetingDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </Text>
                )}
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
          ))}
        </View>
      )}

      {/* Suggestion chips */}
      {item.suggestions && item.suggestions.length > 0 && (
        <View style={styles.suggestionsContainer}>
          {item.suggestions.map((s, i) => (
            <Pressable
              key={i}
              onPress={() => {
                Haptics.selectionAsync();
                handleSend(s);
              }}
              style={({ pressed }) => [
                styles.suggestionChip,
                pressed && { opacity: 0.7, transform: [{ scale: 0.98 }] },
              ]}
            >
              <Ionicons name="arrow-forward-circle-outline" size={14} color={colors.primary} />
              <Text style={[typography.small, { color: colors.primary, marginLeft: spacing.xs, flex: 1 }]} numberOfLines={2}>
                {s}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </Animated.View>
  );

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[typography.hero, { color: colors.textPrimary }]}>Patrick</Text>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.xs }]}>
              Your meeting intelligence agent
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Pressable
              onPress={async () => {
                try {
                  const res = await api('/chat');
                  setHistoryThreads(res.data);
                  setIsHistoryVisible(true);
                } catch (e) { }
              }}
              style={styles.newChatButton}
            >
              <Ionicons name="time-outline" size={22} color={colors.primary} />
            </Pressable>
            {messages.length > 0 && (
              <Pressable
                onPress={handleNewChat}
                style={styles.newChatButton}
              >
                <Ionicons name="add-circle-outline" size={22} color={colors.primary} />
                <Text style={[typography.captionMedium, { color: colors.primary, marginLeft: 4 }]}>
                  New
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      <Modal
        visible={isHistoryVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsHistoryVisible(false)}
      >
        <View style={[styles.container, { paddingTop: Platform.OS === 'ios' ? 0 : insets.top }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: spacing['2xl'] }}>
            <Text style={[typography.h2, { color: colors.textPrimary }]}>Chat History</Text>
            <Pressable onPress={() => setIsHistoryVisible(false)}>
              <Ionicons name="close-circle" size={28} color={colors.textTertiary} />
            </Pressable>
          </View>
          <FlatList
            data={historyThreads}
            keyExtractor={item => item.id}
            contentContainerStyle={{ paddingHorizontal: spacing['2xl'], paddingBottom: spacing['2xl'] }}
            renderItem={({ item }) => (
              <Pressable
                style={{ paddingVertical: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.borderLight }}
                onPress={async () => {
                  setIsHistoryVisible(false);
                  setIsLoading(true);
                  setThreadId(item.id);
                  try {
                    const res = await api(`/chat/${item.id}`);
                    setMessages(res.data.messages);
                  } catch (e) { } finally { setIsLoading(false); }
                }}
              >
                <Text style={[typography.bodyMedium, { color: colors.textPrimary }]} numberOfLines={1}>{item.topic}</Text>
                <Text style={[typography.small, { color: colors.textTertiary, marginTop: spacing.xs }]}>
                  {new Date(item.updatedAt).toLocaleDateString()}
                </Text>
              </Pressable>
            )}
            ListEmptyComponent={() => (
              <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center', marginTop: spacing['2xl'] }]}>
                No past chats found.
              </Text>
            )}
          />
        </View>
      </Modal>

      {/* Messages */}
      {messages.length === 0 ? (
        <View style={styles.emptyState}>
          <Animated.View entering={FadeIn.delay(200).duration(600)}>
            <View style={styles.emptyIcon}>
              <Text style={{ fontSize: 36 }}>🤖</Text>
            </View>
          </Animated.View>
          <Text style={[typography.h3, { color: colors.textPrimary, textAlign: 'center', marginTop: spacing.xl }]}>
            Hey, I'm Patrick
          </Text>
          <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.sm }]}>
            Ask me anything about your meetings
          </Text>

          {/* Example questions */}
          <View style={styles.examplesContainer}>
            {exampleQuestions.map((q, i) => (
              <Animated.View key={i} entering={FadeInDown.delay(300 + i * 100).duration(400)}>
                <Pressable
                  onPress={() => handleExampleTap(q)}
                  style={({ pressed }) => [
                    styles.exampleChip,
                    pressed && { opacity: 0.7, transform: [{ scale: 0.98 }] },
                  ]}
                >
                  <Ionicons name="chatbubble-outline" size={14} color={colors.primary} />
                  <Text style={[typography.caption, { color: colors.textPrimary, marginLeft: spacing.sm, flex: 1 }]}>
                    {q}
                  </Text>
                  <Ionicons name="arrow-forward" size={14} color={colors.textTertiary} />
                </Pressable>
              </Animated.View>
            ))}
          </View>
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messageList}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd()}
          ListFooterComponent={isLoading ? <ThinkingBubble elapsed={thinkingElapsed} /> : null}
        />
      )}

      {/* Input */}
      <View style={[styles.inputContainer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Ask Patrick..."
          placeholderTextColor={colors.textTertiary}
          multiline
          maxLength={2000}
          returnKeyType="send"
          onSubmitEditing={() => handleSend()}
          blurOnSubmit={false}
        />
        <Pressable
          onPress={() => handleSend()}
          disabled={!input.trim() || isLoading}
          style={({ pressed }) => [
            styles.sendButton,
            (!input.trim() || isLoading) && { opacity: 0.4 },
            pressed && { transform: [{ scale: 0.9 }] },
          ]}
        >
          <Ionicons name="arrow-up" size={20} color={colors.textOnPrimary} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: spacing['2xl'],
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  newChatButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary + '10',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing['2xl'],
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.accent + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  examplesContainer: {
    width: '100%',
    marginTop: spacing['2xl'],
    gap: spacing.sm,
  },
  exampleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  messageList: {
    paddingHorizontal: spacing['2xl'],
    paddingBottom: spacing.lg,
  },
  messageBubble: {
    maxWidth: '85%',
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    marginBottom: spacing.md,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: colors.primary,
    borderBottomRightRadius: borderRadius.xs,
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceElevated,
    borderBottomLeftRadius: borderRadius.xs,
    ...shadows.sm,
  },
  sourcesContainer: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    gap: spacing.sm,
  },
  sourceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary + '08',
    borderWidth: 1,
    borderColor: colors.primary + '20',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  suggestionsContainer: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    gap: spacing.xs,
  },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary + '08',
    borderWidth: 1,
    borderColor: colors.primary + '15',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  typingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.textTertiary,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: spacing['2xl'],
    paddingTop: spacing.sm,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.xl,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    ...typography.body,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
