// ======================================
// Chat Service — "Patrick" AI Agent (RAG + Intent Routing + Tool Use)
// ======================================
import { eq, and, desc, asc, sql, inArray, cosineDistance, count, gte } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings } from '../../db/schema/meetings.js';
import { users } from '../../db/schema/core.js';
import { actionItems, decisions, riskItems, speakers } from '../../db/schema/intelligence.js';
import { knowledgeChunks, chatThreads, chatMessages, chatAnswers, retrievalHits } from '../../db/schema/knowledge.js';
import { chatCompletion, chatCompletionFast } from '../../services/groq.js';
import { getEmbedding } from '../../services/embeddings.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

// ── Intent types ──
type Intent = 'greeting' | 'follow_up' | 'specific_question' | 'meta_question' | 'cross_meeting';

// ── System prompt builder ──
function buildSystemPrompt(userName?: string, briefingContext?: string): string {
  const now = new Date();
  const today = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  // Relative time helpers
  const lastWeekStart = new Date(now);
  lastWeekStart.setDate(now.getDate() - now.getDay() - 7);
  const lastWeekEnd = new Date(lastWeekStart);
  lastWeekEnd.setDate(lastWeekStart.getDate() + 6);
  const fmtDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  const greeting = userName ? `The user's name is ${userName}.` : '';
  const briefing = briefingContext ? `\nCURRENT STATUS:\n${briefingContext}\n` : '';

  return `You are Patrick — the user's personal meeting intelligence agent.

You have access to the user's complete meeting history — transcripts, decisions, action items, risks, and speaker information. You are proactive, warm, and precise.

PERSONALITY:
- Be conversational but efficient. No filler words.
- When you find relevant information, present it with confidence and structure.
- When you're uncertain, say so honestly — but still try to help.
- Anticipate what the user might want to know next.
- Use emoji sparingly but naturally (✅ for completed items, ⚠️ for risks, 📋 for action items, 🎯 for decisions).

CAPABILITIES:
- Recall specific conversations, quotes, and decisions from past meetings.
- Track action items and their status across meetings.
- Identify patterns and recurring topics across multiple meetings.
- Provide executive briefings and status updates.
- Answer meta questions about the user's data (e.g., "How many meetings do I have?").

Today's date is ${today}. ${greeting}
${briefing}
RELATIVE TIME REFERENCE:
- "Last week" means ${fmtDate(lastWeekStart)} to ${fmtDate(lastWeekEnd)}.
- "Yesterday" means ${fmtDate(new Date(now.getTime() - 86400000))}.
- When the user uses relative time expressions, interpret them relative to today and mention specific dates in your answer.

RULES:
1. Answer based on the provided meeting context. If you are unsure, say so clearly but still try to be helpful.
2. Always cite which meeting(s) your answer comes from when applicable. If your answer is based on a transcript snippet, cite the timestamp (e.g., "[02:30 PM]").
3. Be concise and actionable.
4. If the question is in Spanish, answer in Spanish. Otherwise answer in English.
5. Format your answer using **Markdown**: use bullet points, bold text, and clear structure when listing items.
6. If the context is limited or low-confidence, preface with "Based on limited context from your meetings..."
7. If no context is available, let the user know and suggest rephrasing.
8. When greeting the user, be warm and proactively share useful information from their meeting data.`;
}

// ── Intent detection ──
async function detectIntent(message: string, hasHistory: boolean): Promise<Intent> {
  const lowerMsg = message.toLowerCase().trim();

  // Fast heuristic checks before calling LLM
  const greetingPatterns = /^(hi|hello|hey|hola|buenos|good morning|good afternoon|good evening|what's up|sup|yo)\b/i;
  if (greetingPatterns.test(lowerMsg) && lowerMsg.length < 30) return 'greeting';

  const metaPatterns = /^(how many|count|list all|show me all|show all|what are my|cuántos|cuántas|dame todos)/i;
  if (metaPatterns.test(lowerMsg)) return 'meta_question';

  const followUpPatterns = /^(tell me more|more details|expand|elaborate|what about|and |also |why|how so|can you explain|what do you mean)/i;
  if (hasHistory && followUpPatterns.test(lowerMsg)) return 'follow_up';

  // For ambiguous messages, use the fast model
  try {
    const result = await chatCompletionFast([
      { role: 'system', content: 'Classify the user message intent. Return JSON: {"intent": "greeting"|"follow_up"|"specific_question"|"meta_question"|"cross_meeting"}. "meta_question" = asking about their data (counts, lists, overdue items). "cross_meeting" = asking about patterns across multiple meetings or about a person across meetings. "follow_up" = continuing a previous conversation thread. "greeting" = casual hello/hi. "specific_question" = everything else.' },
      { role: 'user', content: `Message: "${message}"\nHas prior conversation: ${hasHistory}` }
    ], { temperature: 0, max_tokens: 30, response_format: { type: 'json_object' } });

    const parsed = JSON.parse(result.text || '{}');
    if (['greeting', 'follow_up', 'specific_question', 'meta_question', 'cross_meeting'].includes(parsed.intent)) {
      return parsed.intent as Intent;
    }
  } catch (e) {
    logger.warn({ err: e }, 'Intent detection failed, defaulting to specific_question');
  }

  return hasHistory ? 'follow_up' : 'specific_question';
}

// ── Database tool use for meta questions ──
async function gatherMetaContext(orgId: string, message: string): Promise<string> {
  const parts: string[] = [];

  try {
    // Meeting count
    const [{ total: meetingCount }] = await db.select({ total: count() }).from(meetings).where(eq(meetings.orgId, orgId));
    parts.push(`Total meetings recorded: ${meetingCount}`);

    // Recent meetings
    const recentMeetings = await db.select({ title: meetings.title, startedAt: meetings.startedAt, createdAt: meetings.createdAt })
      .from(meetings).where(eq(meetings.orgId, orgId)).orderBy(desc(meetings.createdAt)).limit(5);
    if (recentMeetings.length > 0) {
      parts.push('Recent meetings:\n' + recentMeetings.map((m, i) => {
        const date = m.startedAt ? new Date(m.startedAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'No date';
        return `  ${i + 1}. "${m.title}" — ${date}`;
      }).join('\n'));
    }

    // Open action items
    const meetingIds = recentMeetings.length > 0
      ? await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.orgId, orgId))
      : [];
    if (meetingIds.length > 0) {
      const ids = meetingIds.map(m => m.id);
      const openActions = await db.select()
        .from(actionItems)
        .where(and(inArray(actionItems.meetingId, ids), eq(actionItems.status, 'open')))
        .orderBy(desc(actionItems.createdAt))
        .limit(10);
      parts.push(`Open action items: ${openActions.length}`);
      if (openActions.length > 0) {
        parts.push('Action items:\n' + openActions.map((a, i) =>
          `  ${i + 1}. ${a.text}${a.ownerName ? ` (Owner: ${a.ownerName})` : ''}${a.priority ? ` [${a.priority}]` : ''}${a.dueDate ? ` Due: ${a.dueDate}` : ''}`
        ).join('\n'));
      }

      // Recent decisions
      const recentDecisions = await db.select()
        .from(decisions)
        .where(inArray(decisions.meetingId, ids))
        .orderBy(desc(decisions.createdAt))
        .limit(5);
      if (recentDecisions.length > 0) {
        parts.push('Recent decisions:\n' + recentDecisions.map((d, i) =>
          `  ${i + 1}. ${d.text}${d.category ? ` [${d.category}]` : ''}`
        ).join('\n'));
      }

      // Open risks
      const openRisks = await db.select()
        .from(riskItems)
        .where(and(inArray(riskItems.meetingId, ids), eq(riskItems.status, 'open')))
        .limit(5);
      if (openRisks.length > 0) {
        parts.push(`Open risks: ${openRisks.length}\n` + openRisks.map((r, i) =>
          `  ${i + 1}. ${r.text} [${r.severity}]`
        ).join('\n'));
      }
    }
  } catch (e) {
    logger.warn({ err: e }, 'Meta context gathering failed');
  }

  return parts.join('\n\n');
}

// ── Greeting briefing ──
async function gatherBriefing(orgId: string): Promise<string> {
  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86400000);

    const [{ total: totalMeetings }] = await db.select({ total: count() }).from(meetings).where(eq(meetings.orgId, orgId));
    const [{ total: weekMeetings }] = await db.select({ total: count() }).from(meetings)
      .where(and(eq(meetings.orgId, orgId), gte(meetings.createdAt, weekAgo)));

    const recentMeeting = await db.select({ title: meetings.title, startedAt: meetings.startedAt })
      .from(meetings).where(eq(meetings.orgId, orgId)).orderBy(desc(meetings.createdAt)).limit(1);

    const meetingIds = await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.orgId, orgId));
    let openActionCount = 0;
    if (meetingIds.length > 0) {
      const [{ total }] = await db.select({ total: count() }).from(actionItems)
        .where(and(inArray(actionItems.meetingId, meetingIds.map(m => m.id)), eq(actionItems.status, 'open')));
      openActionCount = total;
    }

    const parts = [
      `Total meetings: ${totalMeetings}`,
      `Meetings this week: ${weekMeetings}`,
      `Open action items: ${openActionCount}`,
    ];
    if (recentMeeting[0]) {
      const date = recentMeeting[0].startedAt
        ? new Date(recentMeeting[0].startedAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
        : 'recently';
      parts.push(`Most recent meeting: "${recentMeeting[0].title}" on ${date}`);
    }
    return parts.join('\n');
  } catch (e) {
    logger.warn({ err: e }, 'Briefing gathering failed');
    return '';
  }
}

// ── Suggested follow-up questions ──
async function generateSuggestions(question: string, answerText: string): Promise<string[]> {
  try {
    const result = await chatCompletionFast([
      { role: 'system', content: 'Based on the Q&A below, suggest 2-3 short, natural follow-up questions the user might want to ask. Return JSON: {"suggestions": ["...", "..."]}. Keep each suggestion under 60 characters.' },
      { role: 'user', content: `Question: "${question}"\nAnswer: "${answerText.slice(0, 500)}"` }
    ], { temperature: 0.3, max_tokens: 150, response_format: { type: 'json_object' } });

    const parsed = JSON.parse(result.text || '{}');
    if (Array.isArray(parsed.suggestions)) {
      return parsed.suggestions.slice(0, 3).filter((s: any) => typeof s === 'string' && s.length > 0);
    }
  } catch (e) {
    logger.warn({ err: e }, 'Suggestion generation failed');
  }
  return [];
}

// ── Retrieve relevant chunks ──
async function retrieveRelevantChunks(orgId: string, query: string, meetingId?: string, limit = 10) {
  const queryEmbedding = await getEmbedding(query);

  let whereClause;
  if (meetingId) {
    whereClause = and(
      eq(knowledgeChunks.orgId, orgId),
      eq(knowledgeChunks.meetingId, meetingId),
    );
  } else {
    whereClause = eq(knowledgeChunks.orgId, orgId);
  }

  let scoredChunks = [];

  if (queryEmbedding) {
    const similarity = sql`1 - (${cosineDistance(knowledgeChunks.embedding, queryEmbedding)})`;
    const chunks = await db
      .select({ chunk: knowledgeChunks, score: similarity })
      .from(knowledgeChunks)
      .where(and(whereClause, sql`${knowledgeChunks.embedding} IS NOT NULL`))
      .orderBy(desc(similarity))
      .limit(limit);

    scoredChunks = chunks.map(c => ({ ...c.chunk, score: c.score as number }));
  } else {
    // Keyword fallback
    const chunks = await db.select().from(knowledgeChunks).where(whereClause).limit(limit * 3);
    const words = query.split(/\s+/).filter((w) => w.length > 2);
    scoredChunks = chunks.map((chunk) => {
      const lowerText = chunk.text.toLowerCase();
      let score = 0;
      if (lowerText.includes(query.toLowerCase())) score += 10;
      for (const word of words) {
        if (lowerText.includes(word.toLowerCase())) score += 1;
      }
      return { ...chunk, score };
    }).filter(c => c.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  return scoredChunks;
}

// ══════════════════════════════════════
// Main chat function
// ══════════════════════════════════════
export async function chat(data: {
  orgId: string;
  userId: string;
  meetingId?: string;
  message: string;
  threadId?: string;
}) {
  // Fetch user's name
  let userName: string | undefined;
  try {
    const [user] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, data.userId)).limit(1);
    userName = user?.fullName || undefined;
  } catch { /* non-critical */ }

  // ── Thread management ──
  let thread;
  if (data.threadId) {
    const [existing] = await db
      .select()
      .from(chatThreads)
      .where(and(eq(chatThreads.id, data.threadId), eq(chatThreads.orgId, data.orgId)))
      .limit(1);
    if (!existing) throw new NotFoundError('ChatThread', data.threadId);
    thread = existing;
  } else {
    [thread] = await db
      .insert(chatThreads)
      .values({
        orgId: data.orgId,
        scope: data.meetingId ? 'meeting' : 'organization',
        meetingId: data.meetingId || null,
        topic: data.message.slice(0, 200),
        createdByUserId: data.userId,
      })
      .returning();
  }

  // ── FIX A1: Fetch conversation history BEFORE inserting the new message ──
  const priorMessages = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.threadId, thread.id))
    .orderBy(asc(chatMessages.createdAt))
    .limit(20);

  // Take the last 10 messages for LLM context
  const historyMessages = priorMessages
    .slice(-10)
    .map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));

  // NOW insert the user message
  const [userMessage] = await db
    .insert(chatMessages)
    .values({ threadId: thread.id, role: 'user', content: data.message })
    .returning();

  // ── Intent detection (B1) ──
  const hasHistory = historyMessages.length > 0;
  const intent = await detectIntent(data.message, hasHistory);
  logger.info({ intent, threadId: thread.id }, 'Intent detected');

  // ── FIX A2: Build hydrated query for follow-ups ──
  let searchQuery = data.message;
  if (intent === 'follow_up' && historyMessages.length > 0) {
    // Combine last 3 turns + current message for richer embedding search
    const recentTurns = historyMessages.slice(-3).map(m => m.content).join('\n');
    searchQuery = `${recentTurns}\n${data.message}`;
  }

  // ── Gather context based on intent ──
  let chunks: any[] = [];
  let metaContext = '';
  let briefingContext = '';

  if (intent === 'greeting') {
    // Skip RAG, gather a briefing instead
    briefingContext = await gatherBriefing(data.orgId);
  } else if (intent === 'meta_question') {
    // Query the database directly
    metaContext = await gatherMetaContext(data.orgId, data.message);
    // Also do a light RAG search in case the meta question references specific content
    chunks = await retrieveRelevantChunks(data.orgId, searchQuery, data.meetingId, 5);
  } else if (intent === 'cross_meeting') {
    // Search across ALL meetings with higher limit
    chunks = await retrieveRelevantChunks(data.orgId, searchQuery, undefined, 15);
  } else {
    // Normal RAG retrieval
    chunks = await retrieveRelevantChunks(data.orgId, searchQuery, data.meetingId);
  }

  // ── FIX A4: Re-ranking with increased truncation ──
  if (chunks.length > 5) {
    const rerankPrompt = `Given the question: "${data.message}"
Which of these chunks are relevant? Return a JSON object with a single key "relevant_indices" containing an array of the indices (0-based) of relevant chunks.
${chunks.map((c, i) => `[${i}] ${c.text.slice(0, 600).replace(/\n/g, ' ')}`).join('\n')}`;

    try {
      const rerankResult = await chatCompletionFast([
        { role: 'system', content: 'You are a precise relevance ranking assistant. Output only valid JSON.' },
        { role: 'user', content: rerankPrompt }
      ], { temperature: 0.1, max_tokens: 150, response_format: { type: 'json_object' } });

      const parsed = JSON.parse(rerankResult.text || '{}');
      if (Array.isArray(parsed.relevant_indices) && parsed.relevant_indices.length > 0) {
        chunks = parsed.relevant_indices
          .filter((idx: any) => typeof idx === 'number' && idx >= 0 && idx < chunks.length)
          .map((idx: number) => chunks[idx]);
      }
    } catch (e) {
      logger.warn({ err: e }, 'RAG re-ranking failed, using original chunks');
    }
  }

  // ── Build context ──
  const ragContext = chunks.map((c) => {
    const typePrefix = c.chunkType ? `[${(c.chunkType as string).toUpperCase().replace('_', ' ')}] ` : '';
    return `${typePrefix}${c.text}`;
  }).join('\n\n---\n\n');

  // ── FIX A5: Calibrated confidence thresholds ──
  const avgScore = chunks.length > 0
    ? chunks.reduce((sum: number, c: any) => sum + (c.score as number), 0) / chunks.length
    : 0;
  const hasHighConfidence = chunks.length > 0 && avgScore > 0.35;
  const hasLowConfidence = chunks.length > 0 && !hasHighConfidence;

  // ── Build LLM messages ──
  const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: buildSystemPrompt(userName, briefingContext) },
  ];

  // Inject context based on intent
  if (intent === 'greeting') {
    llmMessages.push({ role: 'system', content: 'The user is greeting you. Be warm and proactive. Share a brief status update from their meeting data (shown in CURRENT STATUS above). Suggest 1-2 things they might want to ask about.' });
  } else if (intent === 'meta_question' && metaContext) {
    llmMessages.push({ role: 'system', content: `DATABASE RESULTS (use this to answer the user's question precisely):\n\n${metaContext}` });
    if (ragContext) {
      llmMessages.push({ role: 'system', content: `ADDITIONAL MEETING CONTEXT:\n\n${ragContext}` });
    }
  } else if (intent === 'cross_meeting' && chunks.length > 0) {
    // Group chunks by meeting for cross-meeting synthesis
    const byMeeting = new Map<string, typeof chunks>();
    for (const c of chunks) {
      const list = byMeeting.get(c.meetingId) || [];
      list.push(c);
      byMeeting.set(c.meetingId, list);
    }
    llmMessages.push({ role: 'system', content: `CROSS-MEETING CONTEXT (${byMeeting.size} meetings found):\n\nSynthesize a timeline or pattern across these meetings. Mention which meetings contributed and when.\n\n${ragContext}` });
  } else if (hasHighConfidence) {
    llmMessages.push({ role: 'system', content: `MEETING CONTEXT (high confidence):\n\n${ragContext}` });
  } else if (hasLowConfidence) {
    llmMessages.push({ role: 'system', content: `MEETING CONTEXT (limited relevance — use with caution, let the user know if you're uncertain):\n\n${ragContext}` });
  } else {
    llmMessages.push({ role: 'system', content: 'No relevant meeting context was found for this query. Let the user know, and suggest they rephrase their question or ask about a specific meeting topic. Be helpful and offer example questions they could try.' });
  }

  // Add conversation history
  llmMessages.push(...historyMessages);
  llmMessages.push({ role: 'user', content: data.message });

  // ── Call Groq ──
  const result = await chatCompletion(llmMessages, {
    temperature: 0.3,
    max_tokens: 2048,
  });

  const answerText = result.text || 'I could not generate a response.';

  // Save assistant message
  const [assistantMessage] = await db
    .insert(chatMessages)
    .values({ threadId: thread.id, role: 'assistant', content: answerText })
    .returning();

  // ── FIX A3: Bump thread updatedAt ──
  await db.update(chatThreads)
    .set({ updatedAt: new Date() })
    .where(eq(chatThreads.id, thread.id));

  // Save retrieval hits
  const meetingIds = [...new Set(chunks.map((c) => c.meetingId))];
  if (chunks.length > 0) {
    await db.insert(retrievalHits).values(
      chunks.map((c) => ({
        chatMessageId: assistantMessage.id,
        meetingId: c.meetingId,
        knowledgeChunkId: c.id,
        score: c.score,
      })),
    );
  }

  // Calibrated confidence output
  const confidence = hasHighConfidence ? 0.9 : hasLowConfidence ? 0.6 : intent === 'greeting' ? 1.0 : intent === 'meta_question' ? 0.95 : 0.25;

  const [answer] = await db
    .insert(chatAnswers)
    .values({
      chatMessageId: assistantMessage.id,
      answerText,
      groundedMeetingIds: meetingIds,
      confidence,
    })
    .returning();

  // Source meetings with start timestamps from best chunk
  const sourceMeetings = meetingIds.length > 0
    ? await db
        .select({ id: meetings.id, title: meetings.title, startedAt: meetings.startedAt })
        .from(meetings)
        .where(inArray(meetings.id, meetingIds))
    : [];

  // ── B3: Generate follow-up suggestions (fire-and-forget style, but awaited) ──
  const suggestions = intent !== 'greeting'
    ? await generateSuggestions(data.message, answerText)
    : [];

  logger.info({
    threadId: thread.id,
    intent,
    chunks: chunks.length,
    avgScore: avgScore.toFixed(2),
    confidence,
    model: result.model,
    suggestions: suggestions.length,
  }, 'Patrick response generated');

  return {
    threadId: thread.id,
    message: assistantMessage,
    answer,
    sources: sourceMeetings.map((m) => {
      // Find the best chunk for this meeting to get sourceStartMs
      const bestChunk = chunks.find(c => c.meetingId === m.id);
      return {
        meetingId: m.id,
        meetingTitle: m.title,
        meetingDate: m.startedAt?.toISOString() || '',
        sourceStartMs: bestChunk?.sourceStartMs || null,
      };
    }),
    suggestions,
    intent,
  };
}

// ── Get dynamic example questions ──
export async function getDynamicExamples(orgId: string): Promise<string[]> {
  const examples: string[] = [];
  try {
    const recent = await db.select({ title: meetings.title })
      .from(meetings).where(eq(meetings.orgId, orgId)).orderBy(desc(meetings.createdAt)).limit(3);

    if (recent.length > 0) {
      examples.push(`Summarize "${recent[0].title}"`);
    }
    if (recent.length > 1) {
      examples.push(`What decisions were made in "${recent[1].title}"?`);
    }

    // Check for open action items
    const meetingIds = await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.orgId, orgId));
    if (meetingIds.length > 0) {
      const [{ total }] = await db.select({ total: count() }).from(actionItems)
        .where(and(inArray(actionItems.meetingId, meetingIds.map(m => m.id)), eq(actionItems.status, 'open')));
      if (total > 0) {
        examples.push(`What are my ${total} open action items?`);
      }
    }

    // Always add a generic cross-meeting question
    examples.push('What risks have been identified across my meetings?');
  } catch (e) {
    logger.warn({ err: e }, 'Dynamic examples failed');
    examples.push('What action items came out of the last meeting?');
    examples.push('What decisions were made recently?');
    examples.push('Summarize my most recent meeting');
  }

  return examples.slice(0, 4);
}

export async function getThread(threadId: string, orgId: string) {
  const [thread] = await db
    .select()
    .from(chatThreads)
    .where(and(eq(chatThreads.id, threadId), eq(chatThreads.orgId, orgId)))
    .limit(1);
  if (!thread) throw new NotFoundError('ChatThread', threadId);

  const messages = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.threadId, threadId))
    .orderBy(chatMessages.createdAt);

  return { thread, messages };
}

export async function listThreads(orgId: string, meetingId?: string) {
  let whereClause = eq(chatThreads.orgId, orgId);
  if (meetingId) {
    whereClause = and(whereClause, eq(chatThreads.meetingId, meetingId)) as any;
  }
  return db
    .select()
    .from(chatThreads)
    .where(whereClause)
    .orderBy(desc(chatThreads.updatedAt))
    .limit(50);
}
