// ======================================
// Export Service (Coda Integration)
// ======================================
import { eq, and } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings, meetingParticipants } from '../../db/schema/meetings.js';
import { meetingNotes, decisions, actionItems, riskItems } from '../../db/schema/intelligence.js';
import { exportDestinations, syncJobs } from '../../db/schema/operations.js';
import { config } from '../../config/env.js';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

// Coda API base URL
const CODA_API_BASE = 'https://coda.io/apis/v1';

async function codaRequest(path: string, method: string, body?: unknown) {
  if (!config.CODA_API_KEY) {
    throw new ValidationError('Coda API key not configured');
  }

  const response = await fetch(`${CODA_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.CODA_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new ValidationError(`Coda API error: ${response.status} - ${errorText}`);
  }

  return response.json();
}

export async function exportToCoda(meetingId: string, orgId: string) {
  if (!config.CODA_API_KEY || !config.CODA_DOC_ID) {
    throw new ValidationError('Coda integration not configured. Set CODA_API_KEY and CODA_DOC_ID.');
  }

  // Get meeting with all data
  const [meeting] = await db
    .select()
    .from(meetings)
    .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
    .limit(1);

  if (!meeting) throw new NotFoundError('Meeting', meetingId);

  const [participants, notes, decisionsList, actionItemsList, risksList] = await Promise.all([
    db.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId)),
    db.select().from(meetingNotes).where(eq(meetingNotes.meetingId, meetingId)).limit(1),
    db.select().from(decisions).where(eq(decisions.meetingId, meetingId)),
    db.select().from(actionItems).where(eq(actionItems.meetingId, meetingId)),
    db.select().from(riskItems).where(eq(riskItems.meetingId, meetingId)),
  ]);

  // Get or create Coda table
  // First, try to list tables to find our meetings table
  const tablesResponse = await codaRequest(`/docs/${config.CODA_DOC_ID}/tables`, 'GET');
  let tableId = tablesResponse.items?.find((t: any) => t.name === 'Meetings')?.id;

  // If table doesn't exist, we'll use the first table or create via Pack
  if (!tableId && tablesResponse.items?.length > 0) {
    tableId = tablesResponse.items[0].id;
  }

  if (!tableId) {
    throw new ValidationError('No Coda table found. Create a "Meetings" table in your Coda doc.');
  }

  // Build row data
  const rowData = {
    cells: [
      { column: 'Meeting Title', value: meeting.title },
      { column: 'Date', value: meeting.startedAt?.toISOString() || meeting.createdAt.toISOString() },
      { column: 'Channel', value: meeting.channel },
      { column: 'Language', value: meeting.languageHint },
      { column: 'Participants', value: participants.map((p) => p.displayName).join(', ') },
      { column: 'Summary', value: notes[0]?.summary || 'No summary' },
      {
        column: 'Decisions',
        value: decisionsList.map((d, i) => `${i + 1}. ${d.text}`).join('\n') || 'None',
      },
      {
        column: 'Action Items',
        value:
          actionItemsList
            .map((a, i) => `${i + 1}. ${a.text}${a.ownerName ? ` (@${a.ownerName})` : ''} [${a.status}]`)
            .join('\n') || 'None',
      },
      {
        column: 'Risks',
        value:
          risksList.map((r, i) => `${i + 1}. ${r.text} [${r.severity}]`).join('\n') || 'None',
      },
      { column: 'Status', value: meeting.notesStatus },
    ],
  };

  // Upsert row to Coda
  await codaRequest(`/docs/${config.CODA_DOC_ID}/tables/${tableId}/rows`, 'POST', {
    rows: [rowData],
    keyColumns: ['Meeting Title'],
  });

  // Track sync job
  let [destination] = await db
    .select()
    .from(exportDestinations)
    .where(and(eq(exportDestinations.orgId, orgId), eq(exportDestinations.type, 'coda')))
    .limit(1);

  if (!destination) {
    [destination] = await db
      .insert(exportDestinations)
      .values({
        orgId,
        type: 'coda',
        name: 'Coda',
        configJson: { docId: config.CODA_DOC_ID },
        enabled: true,
      })
      .returning();
  }

  const [syncJob] = await db
    .insert(syncJobs)
    .values({
      orgId,
      exportDestinationId: destination.id,
      meetingId,
      status: 'synced',
    })
    .returning();

  logger.info({ meetingId, syncJobId: syncJob.id }, 'Exported to Coda');

  return { syncJob, exportedFields: Object.keys(rowData.cells) };
}
