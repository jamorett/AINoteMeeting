// ======================================
// Chat Service (RAG — Auto-Fallback Models)
// ======================================
import { eq, and, desc, ilike, sql, inArray, cosineDistance } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings } from '../../db/schema/meetings.js';
import { users } from '../../db/schema/core.js';
import { knowledgeChunks, chatThreads, chatMessages, chatAnswers, retrievalHits } from '../../db/schema/knowledge.js';
import { chatCompletion, chatCompletionFast } from '../../services/groq.js';
import { getEmbedding } from '../../services/embeddings.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

function buildSystemPrompt(userName?: string): string {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const greeting = userName ? `The user's name is ${userName}.` : '';
  return `You are a meeting intelligence assistant. You help users recall and understand information from their past meetings.

Today's date is ${today}. ${greeting}

RULES:
1. Answer based on the provided meeting context. If you are unsure, say so clearly but still try to be helpful.
2. Always cite which meeting(s) your answer comes from. If your answer is based on a transcript snippet, you MUST cite the exact absolute timestamp provided in the snippet (e.g., "[02:30 PM]").
3. Be concise and actionable.
4. If the question is in Spanish, answer in Spanish. Otherwise answer in English.
5. Format your answer using **Markdown**: use bullet points, bold text, and clear structure when listing items.
6. If the context is limited or low-confidence, preface your answer with "Based on limited context from your meetings..."
7. If no context is available, let the user know and suggest rephrasing their question or being more specific.
8. When greeting the user or in casual conversation, be warm and friendly. Suggest specific questions they could ask based on their meetings.`;
}

async function retrieveRelevantChunks(orgId: string, query: string, meetingId?: string, limit = 10) {
  // Generate embedding for the query using the singleton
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
    // Vector search — high quality
    const similarity = sql`1 - (${cosineDistance(knowledgeChunks.embedding, queryEmbedding)})`;
    const chunks = await db
      .select({ chunk: knowledgeChunks, score: similarity })
      .from(knowledgeChunks)
      .where(and(whereClause, sql`${knowledgeChunks.embedding} IS NOT NULL`))
      .orderBy(desc(similarity))
      .limit(limit);

    scoredChunks = chunks.map(c => ({ ...c.chunk, score: c.score as number }));
  } else {
    // Keyword fallback — fixed regex (was \\\\s+ which split on literal backslashes)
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

export async function chat(data: {
  orgId: string;
  userId: string;
  meetingId?: string;
  message: string;
  threadId?: string;
}) {
  // Fetch user's name for personalized prompt
  let userName: string | undefined;
  try {
    const [user] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, data.userId)).limit(1);
    userName = user?.fullName || undefined;
  } catch { /* non-critical */ }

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

  const [userMessage] = await db
    .insert(chatMessages)
    .values({ threadId: thread.id, role: 'user', content: data.message })
    .returning();

  let chunks = await retrieveRelevantChunks(data.orgId, data.message, data.meetingId);

  // RAG Re-ranking — only when there are many chunks (>5), using the fast 8B model
  if (chunks.length > 5) {
    const rerankPrompt = `Given the question: "${data.message}"
Which of these chunks are relevant? Return a JSON object with a single key "relevant_indices" containing an array of the indices (0-based) of relevant chunks.
${chunks.map((c, i) => `[${i}] ${c.text.slice(0, 300).replace(/\n/g, ' ')}`).join('\n')}`;

    try {
      const rerankResult = await chatCompletionFast([
        { role: 'system', content: 'You are a precise relevance ranking assistant. Output only valid JSON.' },
        { role: 'user', content: rerankPrompt }
      ], { temperature: 0.1, max_tokens: 150, response_format: { type: 'json_object' }});
      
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

  // Build context with chunk type prefixes
  const context = chunks.map((c) => {
    const typePrefix = c.chunkType ? `[${(c.chunkType as string).toUpperCase().replace('_', ' ')}] ` : '';
    return `${typePrefix}${c.text}`;
  }).join('\n\n---\n\n');

  // Determine confidence tier
  const avgScore = chunks.length > 0
    ? chunks.reduce((sum, c) => sum + (c.score as number), 0) / chunks.length
    : 0;
  const hasHighConfidence = chunks.length > 0 && avgScore > 0.5;
  const hasLowConfidence = chunks.length > 0 && !hasHighConfidence;

  const history = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.threadId, thread.id))
    .orderBy(desc(chatMessages.createdAt))
    .limit(6);

  const historyMessages = history
    .reverse()
    .slice(0, -1)
    .map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));

  const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: buildSystemPrompt(userName) },
  ];

  if (hasHighConfidence) {
    llmMessages.push({ role: 'system', content: `MEETING CONTEXT (high confidence):\n\n${context}` });
  } else if (hasLowConfidence) {
    llmMessages.push({ role: 'system', content: `MEETING CONTEXT (limited relevance — use with caution, let the user know if you're uncertain):\n\n${context}` });
  } else {
    llmMessages.push({ role: 'system', content: 'No relevant meeting context was found for this query. Let the user know, and suggest they rephrase their question or ask about a specific meeting topic. Be helpful and offer example questions they could try.' });
  }

  llmMessages.push(...historyMessages);
  llmMessages.push({ role: 'user', content: data.message });

  // Call Groq — auto-fallback
  const result = await chatCompletion(llmMessages, {
    temperature: 0.3,
    max_tokens: 2048,
  });

  const answerText = result.text || 'I could not generate a response.';

  const [assistantMessage] = await db
    .insert(chatMessages)
    .values({ threadId: thread.id, role: 'assistant', content: answerText })
    .returning();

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

  const confidence = hasHighConfidence ? 0.85 : hasLowConfidence ? 0.5 : 0.2;

  const [answer] = await db
    .insert(chatAnswers)
    .values({
      chatMessageId: assistantMessage.id,
      answerText,
      groundedMeetingIds: meetingIds,
      confidence,
    })
    .returning();

  const sourceMeetings = meetingIds.length > 0
    ? await db
        .select({ id: meetings.id, title: meetings.title, startedAt: meetings.startedAt })
        .from(meetings)
        .where(inArray(meetings.id, meetingIds))
    : [];

  logger.info({ threadId: thread.id, chunks: chunks.length, avgScore: avgScore.toFixed(2), confidence, model: result.model }, 'Chat response generated');

  return {
    threadId: thread.id,
    message: assistantMessage,
    answer,
    sources: sourceMeetings.map((m) => ({
      meetingId: m.id,
      meetingTitle: m.title,
      meetingDate: m.startedAt?.toISOString() || '',
    })),
  };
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
