// ======================================
// Database Schema — Organizations, Users, Memberships, Devices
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

// ---- Enums ----
export const userRoleEnum = pgEnum('user_role', ['owner', 'admin', 'member', 'viewer']);
export const orgRoleEnum = pgEnum('org_role', ['owner', 'admin', 'member', 'viewer']);
export const languageHintEnum = pgEnum('language_hint', ['en', 'es', 'mixed']);
export const processingModeEnum = pgEnum('processing_mode', ['cloud', 'local', 'hybrid']);
export const deviceTypeEnum = pgEnum('device_type', ['phone', 'tablet', 'recorder', 'desktop']);
export const planTierEnum = pgEnum('plan_tier', ['free', 'pro']);

// ---- Organizations ----
export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  industry: varchar('industry', { length: 100 }),
  timezone: varchar('timezone', { length: 50 }).notNull().default('UTC'),
  defaultLanguage: languageHintEnum('default_language').notNull().default('en'),
  defaultProcessingMode: processingModeEnum('default_processing_mode').notNull().default('cloud'),
  retentionDaysRawAudio: integer('retention_days_raw_audio').notNull().default(90),
  retentionDaysTranscript: integer('retention_days_transcript').notNull().default(365),
  retentionDaysSummary: integer('retention_days_summary').notNull().default(365),
  planTier: planTierEnum('plan_tier').notNull().default('free'),
  revenuecatAppUserId: varchar('revenuecat_app_user_id', { length: 255 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---- Users ----
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
  supabaseAuthId: uuid('supabase_auth_id').unique(),
  fullName: varchar('full_name', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }),
  role: userRoleEnum('role').notNull().default('member'),
  locale: varchar('locale', { length: 10 }).notNull().default('en'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---- Org Memberships ----
export const orgMemberships = pgTable(
  'org_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    orgRole: orgRoleEnum('org_role').notNull().default('member'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_org_memberships_org_id').on(t.orgId),
    userIdIdx: index('idx_org_memberships_user_id').on(t.userId),
  }),
);

// ---- Devices ----
export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    deviceType: deviceTypeEnum('device_type').notNull().default('phone'),
    name: varchar('name', { length: 255 }),
    platform: varchar('platform', { length: 50 }),
    firmwareVersion: varchar('firmware_version', { length: 50 }),
    appVersion: varchar('app_version', { length: 50 }),
    pairedUserId: uuid('paired_user_id').references(() => users.id, { onDelete: 'set null' }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgIdIdx: index('idx_devices_org_id').on(t.orgId),
  }),
);
