// ======================================
// Chat Service (RAG — Auto-Fallback Models)
// ======================================
import { eq, and, desc, ilike, sql, inArray, cosineDistance } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings } from '../../db/schema/meetings.js';
import { knowledgeChunks, chatThreads, chatMessages, chatAnswers, retrievalHits } from '../../db/schema/knowledge.js';
import { chatCompletion } from '../../services/groq.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import { pipeline } from '@huggingface/transformers';

const CHAT_SYSTEM_PROMPT = `You are a meeting intelligence assistant. You help users recall and understand information from their past meetings.

RULES:
1. Answer ONLY based on the provided meeting context. Do not make up information.
2. If the context does not contain enough information to answer, say so clearly.
3. Always cite which meeting(s) your answer comes from. If your answer is based on a transcript snippet, you MUST cite the exact absolute timestamp provided in the snippet (e.g., "[02:30 PM]").
4. Be concise and actionable.
5. If the question is in Spanish, answer in Spanish. Otherwise answer in English.
6. Format your answer clearly with bullet points when listing items.`;

async function retrieveRelevantChunks(orgId: string, query: string, meetingId?: string, limit = 10) {
  let queryEmbedding: number[] | null = null;
  try {
    const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
    const output = await extractor(query, { pooling: 'mean', normalize: true });
    queryEmbedding = Array.from(output.data);
  } catch (e) {
    logger.warn({ err: e }, 'Failed to embed query');
  }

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
      .where(whereClause)
      .orderBy(desc(similarity))
      .limit(limit);

    scoredChunks = chunks.map(c => ({ ...c.chunk, score: c.score as number }));
  } else {
    const chunks = await db.select().from(knowledgeChunks).where(whereClause).limit(limit * 3);
    const words = query.split(/\\s+/).filter((w) => w.length > 2);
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

  const chunks = await retrieveRelevantChunks(data.orgId, data.message, data.meetingId);
  const context = chunks.map((c) => c.text).join('\n\n---\n\n');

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
    { role: 'system', content: CHAT_SYSTEM_PROMPT },
  ];

  if (context) {
    llmMessages.push({ role: 'system', content: `MEETING CONTEXT:\n\n${context}` });
  } else {
    llmMessages.push({ role: 'system', content: 'No relevant meeting context was found for this query. Let the user know.' });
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

  const [answer] = await db
    .insert(chatAnswers)
    .values({
      chatMessageId: assistantMessage.id,
      answerText,
      groundedMeetingIds: meetingIds,
      confidence: chunks.length > 0 ? 0.8 : 0.3,
    })
    .returning();

  const sourceMeetings = meetingIds.length > 0
    ? await db
        .select({ id: meetings.id, title: meetings.title, startedAt: meetings.startedAt })
        .from(meetings)
        .where(inArray(meetings.id, meetingIds))
    : [];

  logger.info({ threadId: thread.id, chunks: chunks.length, model: result.model }, 'Chat response generated');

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
