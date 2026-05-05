// ======================================
// Database Schema — Meetings, Participants, Audio, Consent
// ======================================
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  pgEnum,
  index,
} from 'drizzle-orm/pg-core';
import { organizations, users } from './core.js';

// ---- Enums ----
export const meetingChannelEnum = pgEnum('meeting_channel', ['in_person', 'virtual', 'hybrid']);
export const transcriptStatusEnum = pgEnum('transcript_status', ['pending', 'processing', 'completed', 'failed']);
export const notesStatusEnum = pgEnum('notes_status', ['pending', 'processing', 'completed', 'failed']);
export const consentStatusEnum = pgEnum('consent_status', ['not_required', 'pending', 'granted', 'denied', 'partial']);
export const consentMethodEnum = pgEnum('consent_method', ['verbal', 'written', 'in_app', 'external']);

// ---- Folders ----
export const folders = pgTable(
  'folders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_folders_org_id').on(t.orgId),
  }),
);

// ---- Meetings ----
export const meetings = pgTable(
  'meetings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    folderId: uuid('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id).notNull(),
    title: varchar('title', { length: 500 }).notNull(),
    channel: meetingChannelEnum('channel').notNull().default('in_person'),
    languageHint: varchar('language_hint', { length: 10 }).notNull().default('en'),
    processingMode: varchar('processing_mode', { length: 20 }).notNull().default('cloud'),
    locationName: varchar('location_name', { length: 255 }),
    virtualProvider: varchar('virtual_provider', { length: 100 }),
    virtualJoinLink: text('virtual_join_link'),
    plannedStartAt: timestamp('planned_start_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    consentStatus: consentStatusEnum('consent_status').notNull().default('not_required'),
    consentNotes: text('consent_notes'),
    recordingAllowed: boolean('recording_allowed').notNull().default(true),
    autoDeleteRawAudio: boolean('auto_delete_raw_audio').notNull().default(false),
    transcriptStatus: transcriptStatusEnum('transcript_status').notNull().default('pending'),
    notesStatus: notesStatusEnum('notes_status').notNull().default('pending'),
    chatEnabled: boolean('chat_enabled').notNull().default(true),
    shareToken: varchar('share_token', { length: 128 }).unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_meetings_org_id').on(t.orgId),
    folderIdIdx: index('idx_meetings_folder_id').on(t.folderId),
    startedAtIdx: index('idx_meetings_started_at').on(t.startedAt),
    createdByIdx: index('idx_meetings_created_by').on(t.createdByUserId),
  }),
);

// ---- Meeting Participants ----
export const meetingParticipants = pgTable(
  'meeting_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    displayName: varchar('display_name', { length: 255 }).notNull(),
    externalRef: varchar('external_ref', { length: 255 }),
    role: varchar('role', { length: 50 }).notNull().default('attendee'),
    consentGiven: boolean('consent_given').notNull().default(false),
    consentGivenAt: timestamp('consent_given_at', { withTimezone: true }),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    leftAt: timestamp('left_at', { withTimezone: true }),
  },
  (t) => ({
    meetingIdIdx: index('idx_participants_meeting_id').on(t.meetingId),
  }),
);

// ---- Audio Assets ----
export const audioAssets = pgTable(
  'audio_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    captureDeviceId: uuid('capture_device_id'),
    storageUri: text('storage_uri').notNull(),
    encrypted: boolean('encrypted').notNull().default(false),
    encryptionKeyRef: varchar('encryption_key_ref', { length: 255 }),
    fileType: varchar('file_type', { length: 20 }).notNull().default('m4a'),
    durationMs: integer('duration_ms'),
    sampleRateHz: integer('sample_rate_hz'),
    channels: integer('channels').default(1),
    checksum: varchar('checksum', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => ({
    meetingIdIdx: index('idx_audio_meeting_id').on(t.meetingId),
  }),
);

// ---- Consent Events ----
export const consentEvents = pgTable(
  'consent_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    method: consentMethodEnum('method').notNull(),
    status: consentStatusEnum('status').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    meetingIdIdx: index('idx_consent_meeting_id').on(t.meetingId),
  }),
);
