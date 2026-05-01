// ======================================
// Meeting Service
// ======================================
import { eq, and, desc, ilike, sql, count } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import {
  meetings,
  meetingParticipants,
  audioAssets,
} from '../../db/schema/meetings.js';
import { transcripts, transcriptSegments, speakers, meetingNotes, decisions, actionItems, riskItems, topics } from '../../db/schema/intelligence.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import { createClient } from '@supabase/supabase-js';
import { config } from '../../config/env.js';

const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);

export async function createMeeting(data: {
  orgId: string;
  createdByUserId: string;
  folderId?: string;
  title: string;
  channel?: string;
  languageHint?: string;
  processingMode?: string;
  locationName?: string;
  virtualProvider?: string;
  virtualJoinLink?: string;
  plannedStartAt?: string;
  participants?: Array<{ displayName: string; userId?: string; role?: string }>;
}) {
  const [meeting] = await db
    .insert(meetings)
    .values({
      orgId: data.orgId,
      folderId: data.folderId,
      createdByUserId: data.createdByUserId,
      title: data.title,
      channel: (data.channel as any) || 'in_person',
      languageHint: data.languageHint || 'en',
      processingMode: data.processingMode || 'cloud',
      locationName: data.locationName,
      virtualProvider: data.virtualProvider,
      virtualJoinLink: data.virtualJoinLink,
      plannedStartAt: data.plannedStartAt ? new Date(data.plannedStartAt) : undefined,
    })
    .returning();

  // Add participants if provided
  if (data.participants && data.participants.length > 0) {
    await db.insert(meetingParticipants).values(
      data.participants.map((p) => ({
        meetingId: meeting.id,
        userId: p.userId || undefined,
        displayName: p.displayName,
        role: p.role || 'attendee',
      })),
    );
  }

  logger.info({ meetingId: meeting.id, orgId: data.orgId }, 'Meeting created');
  return meeting;
}

export async function getMeeting(meetingId: string, orgId: string) {
  const [meeting] = await db
    .select()
    .from(meetings)
    .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
    .limit(1);

  if (!meeting) {
    throw new NotFoundError('Meeting', meetingId);
  }

  return meeting;
}

export async function getMeetingDetail(meetingId: string, orgId: string) {
  const meeting = await getMeeting(meetingId, orgId);

  const [
    participantsList,
    audioList,
    transcriptList,
    notesList,
    decisionsList,
    actionItemsList,
    riskItemsList,
    topicsList,
  ] = await Promise.all([
    db.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId)),
    db.select().from(audioAssets).where(eq(audioAssets.meetingId, meetingId)),
    db.select().from(transcripts).where(eq(transcripts.meetingId, meetingId)).limit(1),
    db.select().from(meetingNotes).where(eq(meetingNotes.meetingId, meetingId)).orderBy(desc(meetingNotes.version)).limit(1),
    db.select().from(decisions).where(eq(decisions.meetingId, meetingId)),
    db.select().from(actionItems).where(eq(actionItems.meetingId, meetingId)),
    db.select().from(riskItems).where(eq(riskItems.meetingId, meetingId)),
    db.select().from(topics).where(eq(topics.meetingId, meetingId)),
  ]);

  // Get transcript segments if transcript exists
  let segmentsList: any[] = [];
  let speakersList: any[] = [];
  if (transcriptList.length > 0) {
    [segmentsList, speakersList] = await Promise.all([
      db.select().from(transcriptSegments).where(eq(transcriptSegments.transcriptId, transcriptList[0].id)).orderBy(transcriptSegments.startMs),
      db.select().from(speakers).where(eq(speakers.meetingId, meetingId)),
    ]);
  }

  return {
    ...meeting,
    participants: participantsList,
    audio: audioList,
    transcript: transcriptList[0] || null,
    segments: segmentsList,
    speakers: speakersList,
    notes: notesList[0] || null,
    decisions: decisionsList,
    actionItems: actionItemsList,
    risks: riskItemsList,
    topics: topicsList,
  };
}

export async function listMeetings(
  orgId: string,
  options: { page?: number; pageSize?: number; search?: string; folderId?: string } = {},
) {
  const page = options.page || 1;
  const pageSize = Math.min(options.pageSize || 20, 100);
  const offset = (page - 1) * pageSize;

  let whereClause = eq(meetings.orgId, orgId);

  if (options.search) {
    whereClause = and(
      whereClause,
      ilike(meetings.title, `%${options.search}%`),
    ) as any;
  }

  if (options.folderId) {
    whereClause = and(
      whereClause,
      eq(meetings.folderId, options.folderId),
    ) as any;
  }

  const [meetingList, [{ total }]] = await Promise.all([
    db
      .select()
      .from(meetings)
      .where(whereClause)
      .orderBy(desc(meetings.createdAt))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(meetings)
      .where(whereClause),
  ]);

  return {
    data: meetingList,
    total: Number(total),
    page,
    pageSize,
    totalPages: Math.ceil(Number(total) / pageSize),
  };
}

export async function updateMeeting(
  meetingId: string,
  orgId: string,
  data: Partial<{
    title: string;
    folderId: string | null;
    channel: string;
    languageHint: string;
    locationName: string;
    consentNotes: string;
    recordingAllowed: boolean;
  }>,
) {
  const meeting = await getMeeting(meetingId, orgId);

  const [updated] = await db
    .update(meetings)
    .set({ ...data, updatedAt: new Date() } as any)
    .where(eq(meetings.id, meetingId))
    .returning();

  return updated;
}

export async function startMeeting(meetingId: string, orgId: string) {
  await getMeeting(meetingId, orgId);

  const [updated] = await db
    .update(meetings)
    .set({ startedAt: new Date(), updatedAt: new Date() })
    .where(eq(meetings.id, meetingId))
    .returning();

  logger.info({ meetingId }, 'Meeting started');
  return updated;
}

export async function stopMeeting(meetingId: string, orgId: string) {
  await getMeeting(meetingId, orgId);

  const [updated] = await db
    .update(meetings)
    .set({ endedAt: new Date(), updatedAt: new Date() })
    .where(eq(meetings.id, meetingId))
    .returning();

  logger.info({ meetingId }, 'Meeting stopped');
  return updated;
}

export async function deleteMeeting(meetingId: string, orgId: string) {
  await getMeeting(meetingId, orgId);

  const audioList = await db
    .select()
    .from(audioAssets)
    .where(eq(audioAssets.meetingId, meetingId));

  await db.delete(meetings).where(eq(meetings.id, meetingId));

  for (const audio of audioList) {
    if (audio.storageUri) {
      await supabase.storage
        .from(config.AUDIO_STORAGE_BUCKET)
        .remove([audio.storageUri])
        .catch(err => logger.error({ err, uri: audio.storageUri }, 'Failed to delete audio file from Supabase'));
    }
  }

  logger.info({ meetingId, orgId }, 'Meeting and assets deleted');
}
