// ======================================
// Search Service
// ======================================
import { eq, and, ilike, desc, gte, lte, sql, count } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings } from '../../db/schema/meetings.js';
import { transcripts, meetingNotes, decisions, actionItems } from '../../db/schema/intelligence.js';
import { logger } from '../../core/logger.js';

export async function searchMeetings(data: {
  orgId: string;
  query: string;
  dateFrom?: string;
  dateTo?: string;
  channel?: string;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(data.limit || 20, 100);
  const offset = data.offset || 0;

  // Search across meetings, transcripts, notes, decisions, and action items
  // Using PostgreSQL FTS would be ideal, but simple ILIKE works for MVP
  const searchTerm = `%${data.query}%`;

  // Search meetings by title
  const conditions: any[] = [eq(meetings.orgId, data.orgId)];

  if (data.dateFrom) {
    conditions.push(gte(meetings.startedAt, new Date(data.dateFrom)));
  }
  if (data.dateTo) {
    conditions.push(lte(meetings.startedAt, new Date(data.dateTo)));
  }
  if (data.channel) {
    conditions.push(eq(meetings.channel, data.channel as any));
  }

  // Title search
  const titleResults = await db
    .select()
    .from(meetings)
    .where(and(...conditions, ilike(meetings.title, searchTerm)))
    .orderBy(desc(meetings.createdAt))
    .limit(limit)
    .offset(offset);

  // Transcript content search
  const transcriptResults = await db
    .select({ meetingId: transcripts.meetingId })
    .from(transcripts)
    .innerJoin(meetings, eq(meetings.id, transcripts.meetingId))
    .where(and(eq(meetings.orgId, data.orgId), ilike(transcripts.rawText, searchTerm)))
    .limit(limit);

  // Notes search
  const notesResults = await db
    .select({ meetingId: meetingNotes.meetingId })
    .from(meetingNotes)
    .innerJoin(meetings, eq(meetings.id, meetingNotes.meetingId))
    .where(and(eq(meetings.orgId, data.orgId), ilike(meetingNotes.summary, searchTerm)))
    .limit(limit);

  // Combine and deduplicate meeting IDs
  const allMeetingIds = new Set<string>();
  titleResults.forEach((m) => allMeetingIds.add(m.id));
  transcriptResults.forEach((r) => allMeetingIds.add(r.meetingId));
  notesResults.forEach((r) => allMeetingIds.add(r.meetingId));

  // Fetch full meeting data for all matching IDs
  const matchedMeetings =
    allMeetingIds.size > 0
      ? await db
          .select()
          .from(meetings)
          .where(sql`${meetings.id} = ANY(${[...allMeetingIds]})`)
          .orderBy(desc(meetings.createdAt))
      : [];

  logger.info({ query: data.query, results: matchedMeetings.length }, 'Search completed');

  return {
    data: matchedMeetings,
    total: matchedMeetings.length,
  };
}
