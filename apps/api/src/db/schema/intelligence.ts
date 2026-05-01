// ======================================
// Database Schema — Transcripts, Speakers, Notes, Decisions, Actions, Risks, Topics
// ======================================
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  real,
  boolean,
  timestamp,
  date,
  pgEnum,
  index,
  jsonb,
  customType,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { meetings } from './meetings.js';
import { users } from './core.js';

// ---- Custom Types ----
const customTsVector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

// ---- Enums ----
export const actionItemStatusEnum = pgEnum('action_item_status', ['open', 'in_progress', 'done', 'cancelled']);
export const actionItemPriorityEnum = pgEnum('action_item_priority', ['low', 'medium', 'high', 'critical']);
export const riskSeverityEnum = pgEnum('risk_severity', ['low', 'medium', 'high', 'critical']);

// ---- Speakers ----
export const speakers = pgTable(
  'speakers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    label: varchar('label', { length: 50 }).notNull(),
    displayName: varchar('display_name', { length: 255 }),
    role: varchar('role', { length: 255 }),
    contributionSummary: text('contribution_summary'),
    identityConfidence: real('identity_confidence'),
    isKnownPerson: boolean('is_known_person').notNull().default(false),
    isVerified: boolean('is_verified').notNull().default(false),
  },
  (t) => ({
    meetingIdIdx: index('idx_speakers_meeting_id').on(t.meetingId),
  }),
);

// ---- Transcripts ----
export const transcripts = pgTable(
  'transcripts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    audioAssetId: uuid('audio_asset_id'),
    engine: varchar('engine', { length: 50 }).notNull(),
    modelName: varchar('model_name', { length: 100 }).notNull(),
    languageDetected: varchar('language_detected', { length: 10 }),
    confidence: real('confidence'),
    rawText: text('raw_text').notNull(),
    searchVector: customTsVector('search_vector').generatedAlwaysAs(sql`to_tsvector('english', "raw_text")`),
    normalizedText: text('normalized_text'),
    wordCount: integer('word_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_transcripts_meeting_id').on(t.meetingId),
    searchIdx: index('idx_transcripts_search').using('gin', t.searchVector),
  }),
);

// ---- Transcript Segments ----
export const transcriptSegments = pgTable(
  'transcript_segments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transcriptId: uuid('transcript_id').references(() => transcripts.id, { onDelete: 'cascade' }).notNull(),
    speakerId: uuid('speaker_id').references(() => speakers.id, { onDelete: 'set null' }),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    text: text('text').notNull(),
    confidence: real('confidence'),
    isNoise: boolean('is_noise').notNull().default(false),
    isOverlappedSpeech: boolean('is_overlapped_speech').notNull().default(false),
  },
  (t) => ({
    transcriptIdIdx: index('idx_segments_transcript_id').on(t.transcriptId),
  }),
);

// ---- Meeting Notes ----
export const meetingNotes = pgTable(
  'meeting_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    version: integer('version').notNull().default(1),
    summary: text('summary').notNull(),
    searchVector: customTsVector('search_vector').generatedAlwaysAs(sql`to_tsvector('english', "summary")`),
    executiveSummary: text('executive_summary'),
    detailedNotes: text('detailed_notes'),
    keyTakeaways: jsonb('key_takeaways').$type<string[]>(),
    generatedByJobId: uuid('generated_by_job_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_notes_meeting_id').on(t.meetingId),
    searchIdx: index('idx_meeting_notes_search').using('gin', t.searchVector),
  }),
);

// ---- Decisions ----
export const decisions = pgTable(
  'decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    text: text('text').notNull(),
    category: varchar('category', { length: 100 }),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    confidence: real('confidence'),
    sourceStartMs: integer('source_start_ms'),
    sourceEndMs: integer('source_end_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_decisions_meeting_id').on(t.meetingId),
  }),
);

// ---- Action Items ----
export const actionItems = pgTable(
  'action_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    text: text('text').notNull(),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    ownerName: varchar('owner_name', { length: 255 }),
    dueDate: date('due_date'),
    priority: actionItemPriorityEnum('priority').notNull().default('medium'),
    status: actionItemStatusEnum('status').notNull().default('open'),
    confidence: real('confidence'),
    sourceStartMs: integer('source_start_ms'),
    sourceEndMs: integer('source_end_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_action_items_meeting_id').on(t.meetingId),
  }),
);

// ---- Risk Items ----
export const riskItems = pgTable(
  'risk_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    text: text('text').notNull(),
    category: varchar('category', { length: 100 }),
    severity: riskSeverityEnum('severity').notNull().default('medium'),
    probability: varchar('probability', { length: 50 }),
    mitigation: text('mitigation'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 50 }).notNull().default('open'),
    sourceStartMs: integer('source_start_ms'),
    sourceEndMs: integer('source_end_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_risk_items_meeting_id').on(t.meetingId),
  }),
);

// ---- Topics ----
export const topics = pgTable(
  'topics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    score: real('score'),
    sourceStartMs: integer('source_start_ms'),
    sourceEndMs: integer('source_end_ms'),
  },
  (t) => ({
    meetingIdIdx: index('idx_topics_meeting_id').on(t.meetingId),
  }),
);

// ---- Entity Mentions ----
export const entityMentions = pgTable(
  'entity_mentions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    entityType: varchar('entity_type', { length: 50 }).notNull(),
    entityValue: varchar('entity_value', { length: 500 }).notNull(),
    sourceStartMs: integer('source_start_ms'),
    sourceEndMs: integer('source_end_ms'),
    confidence: real('confidence'),
  },
  (t) => ({
    meetingIdIdx: index('idx_entity_mentions_meeting_id').on(t.meetingId),
  }),
);

// ---- Citation Spans ----
export const citationSpans = pgTable(
  'citation_spans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    artifactType: varchar('artifact_type', { length: 50 }).notNull(),
    artifactId: uuid('artifact_id').notNull(),
    startMs: integer('start_ms'),
    endMs: integer('end_ms'),
    previewText: text('preview_text'),
    transcriptSegmentIds: jsonb('transcript_segment_ids').$type<string[]>(),
  },
  (t) => ({
    meetingIdIdx: index('idx_citations_meeting_id').on(t.meetingId),
  }),
);
