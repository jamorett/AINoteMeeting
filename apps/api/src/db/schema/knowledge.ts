// ======================================
// Database Schema — Knowledge, Chat, Retrieval
// ======================================
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  real,
  timestamp,
  pgEnum,
  index,
  jsonb,
  vector,
} from 'drizzle-orm/pg-core';
import { organizations, users } from './core.js';
import { meetings } from './meetings.js';

// ---- Enums ----
export const chunkTypeEnum = pgEnum('chunk_type', [
  'transcript_segment',
  'summary',
  'decision',
  'action_item',
  'risk',
  'topic',
]);
export const chatScopeEnum = pgEnum('chat_scope', ['meeting', 'organization']);
export const chatRoleEnum = pgEnum('chat_role', ['user', 'assistant', 'system']);

// ---- Knowledge Chunks ----
export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    chunkType: chunkTypeEnum('chunk_type').notNull(),
    text: text('text').notNull(),
    embedding: vector('embedding', { dimensions: 384 }),
    sourceStartMs: integer('source_start_ms'),
    sourceEndMs: integer('source_end_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_chunks_org_id').on(t.orgId),
    meetingIdIdx: index('idx_chunks_meeting_id').on(t.meetingId),
    embeddingIdx: index('idx_chunks_embedding').using('hnsw', t.embedding.op('vector_cosine_ops')),
  }),
);

// ---- Chat Threads ----
export const chatThreads = pgTable(
  'chat_threads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    scope: chatScopeEnum('scope').notNull().default('organization'),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'set null' }),
    topic: varchar('topic', { length: 500 }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_threads_org_id').on(t.orgId),
    meetingIdIdx: index('idx_threads_meeting_id').on(t.meetingId),
  }),
);

// ---- Chat Messages ----
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    threadId: uuid('thread_id').references(() => chatThreads.id, { onDelete: 'cascade' }).notNull(),
    role: chatRoleEnum('role').notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    threadIdIdx: index('idx_messages_thread_id').on(t.threadId),
  }),
);

// ---- Retrieval Hits ----
export const retrievalHits = pgTable(
  'retrieval_hits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chatMessageId: uuid('chat_message_id').references(() => chatMessages.id, { onDelete: 'cascade' }).notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    knowledgeChunkId: uuid('knowledge_chunk_id').references(() => knowledgeChunks.id, { onDelete: 'cascade' }).notNull(),
    score: real('score').notNull(),
    reason: text('reason'),
  },
  (t) => ({
    messageIdIdx: index('idx_hits_message_id').on(t.chatMessageId),
  }),
);

// ---- Chat Answers ----
export const chatAnswers = pgTable(
  'chat_answers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chatMessageId: uuid('chat_message_id').references(() => chatMessages.id, { onDelete: 'cascade' }).notNull(),
    answerText: text('answer_text').notNull(),
    groundedMeetingIds: jsonb('grounded_meeting_ids').$type<string[]>(),
    citationSpanIds: jsonb('citation_span_ids').$type<string[]>(),
    confidence: real('confidence'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    messageIdIdx: index('idx_answers_message_id').on(t.chatMessageId),
  }),
);
