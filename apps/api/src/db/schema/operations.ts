// ======================================
// Database Schema — AI Jobs, Export, Audit, Feedback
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
  pgEnum,
  index,
  jsonb,
} from 'drizzle-orm/pg-core';
import { organizations, users } from './core.js';
import { meetings } from './meetings.js';

// ---- Enums ----
export const jobTypeEnum = pgEnum('job_type', [
  'transcription',
  'extraction',
  'embedding',
  'export',
  'retention_cleanup',
]);
export const jobStatusEnum = pgEnum('job_status', ['queued', 'processing', 'completed', 'failed', 'cancelled']);
export const exportTypeEnum = pgEnum('export_type', ['coda', 'notion', 'csv', 'email']);
export const syncStatusEnum = pgEnum('sync_status', ['pending', 'synced', 'failed', 'outdated']);
export const auditActionEnum = pgEnum('audit_action', [
  'create',
  'update',
  'delete',
  'view',
  'export',
  'download',
  'login',
  'logout',
]);
export const feedbackTargetTypeEnum = pgEnum('feedback_target_type', [
  'transcript',
  'summary',
  'decision',
  'action_item',
  'risk',
  'chat_answer',
]);

// ---- AI Jobs ----
export const aiJobs = pgTable(
  'ai_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }),
    jobType: jobTypeEnum('job_type').notNull(),
    status: jobStatusEnum('status').notNull().default('queued'),
    engine: varchar('engine', { length: 50 }),
    modelName: varchar('model_name', { length: 100 }),
    inputRefId: uuid('input_ref_id'),
    outputRefId: uuid('output_ref_id'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_jobs_org_id').on(t.orgId),
    meetingIdIdx: index('idx_jobs_meeting_id').on(t.meetingId),
    statusIdx: index('idx_jobs_status').on(t.status),
  }),
);

// ---- Model Configs ----
export const modelConfigs = pgTable(
  'model_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    purpose: varchar('purpose', { length: 50 }).notNull(),
    provider: varchar('provider', { length: 50 }).notNull(),
    modelName: varchar('model_name', { length: 100 }).notNull(),
    temperature: real('temperature').default(0.1),
    maxTokens: integer('max_tokens').default(4096),
    languageMode: varchar('language_mode', { length: 20 }),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_model_configs_org_id').on(t.orgId),
  }),
);

// ---- Export Destinations ----
export const exportDestinations = pgTable(
  'export_destinations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    type: exportTypeEnum('type').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    configJson: jsonb('config_json').$type<Record<string, unknown>>(),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_exports_org_id').on(t.orgId),
  }),
);

// ---- Sync Jobs ----
export const syncJobs = pgTable(
  'sync_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    exportDestinationId: uuid('export_destination_id')
      .references(() => exportDestinations.id, { onDelete: 'cascade' })
      .notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    status: syncStatusEnum('status').notNull().default('pending'),
    lastPayloadHash: varchar('last_payload_hash', { length: 128 }),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_sync_meeting_id').on(t.meetingId),
    destinationIdIdx: index('idx_sync_destination_id').on(t.exportDestinationId),
  }),
);

// ---- Audit Logs ----
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: auditActionEnum('action').notNull(),
    entityType: varchar('entity_type', { length: 50 }).notNull(),
    entityId: uuid('entity_id'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_audit_org_id').on(t.orgId),
    createdAtIdx: index('idx_audit_created_at').on(t.createdAt),
    userIdIdx: index('idx_audit_user_id').on(t.userId),
  }),
);

// ---- Feedback ----
export const feedback = pgTable(
  'feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    targetType: feedbackTargetTypeEnum('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    rating: integer('rating'),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_feedback_meeting_id').on(t.meetingId),
  }),
);
