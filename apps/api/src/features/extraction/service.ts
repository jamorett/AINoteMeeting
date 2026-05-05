// ======================================
// Extraction Service (Groq LLM — Auto-Fallback)
// ======================================
import { eq, and } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings } from '../../db/schema/meetings.js';
import { transcripts, transcriptSegments, meetingNotes, decisions, actionItems, riskItems, topics, entityMentions, speakers } from '../../db/schema/intelligence.js';
import { users } from '../../db/schema/core.js';
import { knowledgeChunks } from '../../db/schema/knowledge.js';
import { aiJobs } from '../../db/schema/operations.js';
import { config } from '../../config/env.js';
import { chatCompletion } from '../../services/groq.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import { getEmbedding } from '../../services/embeddings.js';

const EXTRACTION_PROMPT = `You are a meeting intelligence assistant. Analyze the following meeting transcript and extract structured information.

Return a JSON object with EXACTLY these fields:
{
  "suggestedTitle": "A short, descriptive 3-5 word title for this meeting (e.g. 'Weekly Sync', 'Product Planning')",
  "summary": "A 3-5 sentence summary of the meeting",
  "executiveSummary": "A 1-2 sentence executive summary",
  "detailedNotes": "A comprehensive, polished chronological or thematic breakdown of the entire conversation. Correct any transcription errors based on context to ensure the notes make perfect sense. Use Markdown formatting (e.g., bullet points, bold text, and paragraphs with \\n\\n) to make it highly readable.",
  "speakers": [
    {"label": "Speaker 1", "displayName": "Name or null", "role": "Speaker Role or null", "confidence": 0.8, "contributionSummary": "A brief summary of what they contributed"}
  ],
  "keyTakeaways": ["takeaway 1", "takeaway 2", ...],
  "decisions": [
    {"text": "description of decision", "category": "category", "ownerName": "person name or null"}
  ],
  "actionItems": [
    {"text": "description of action", "ownerName": "person name or null", "priority": "low|medium|high|critical", "dueDate": "YYYY-MM-DD or null"}
  ],
  "risks": [
    {"text": "description of risk", "category": "category", "severity": "low|medium|high|critical", "mitigation": "suggested mitigation or null"}
  ],
  "topics": [
    {"name": "topic name", "score": 0.0-1.0}
  ],
  "entities": [
    {"type": "person|organization|project|product|location|date|amount", "value": "entity value"}
  ]
}

CRITICAL INSTRUCTIONS:
1. FORMATTING: Use rich Markdown formatting (bullet points, bold text, newlines with \\n\\n) inside the "detailedNotes" field to ensure it is not just a single long paragraph.
2. TENSE & VOICE: Use an active, direct voice. If the transcript appears to be a solo recording or a personal voice memo, use first-person or second-person instead of third-person reported speech (e.g. avoid "The speaker mentioned...").
3. SPEAKERS: You are provided with a diarized transcript (e.g., "Speaker 1: text"). Use the conversational context to infer the real names, roles, or titles of these speakers and return them in the "speakers" array mapping to their labels. If it is clearly a single person recording a voice memo, ensure there is only ONE speaker in the array.
4. CONTEXTUAL CORRECTION: Transcripts often contain phonetic mistakes, misheard words, or disjointed sentences. Do not blindly copy the literal transcript. Use your intelligence to infer the intended meaning, correct any erroneous words based on context, and output a logical, fluent, and highly accurate narrative.
5. NO GHOST SPEAKERS: Do NOT invent or hallucinate new speakers. ONLY assign names and roles to the exact speaker labels provided in the TRANSCRIPT text.

Be thorough but concise. If a field cannot be determined, use null or empty arrays.
If the transcript is in Spanish, provide summaries in Spanish but keep JSON keys in English.

TRANSCRIPT:
`;

export async function extractNotes(meetingId: string, orgId: string) {
  const [meeting] = await db
    .select()
    .from(meetings)
    .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
    .limit(1);

  if (!meeting) throw new NotFoundError('Meeting', meetingId);

  const [transcript] = await db
    .select()
    .from(transcripts)
    .where(eq(transcripts.meetingId, meetingId))
    .limit(1);

  if (!transcript) throw new NotFoundError('Transcript for meeting', meetingId);

  const [segmentsList, speakersList] = await Promise.all([
    db.select().from(transcriptSegments).where(eq(transcriptSegments.transcriptId, transcript.id)).orderBy(transcriptSegments.startMs),
    db.select().from(speakers).where(eq(speakers.meetingId, meetingId)),
  ]);

  const [job] = await db
    .insert(aiJobs)
    .values({
      orgId,
      meetingId,
      jobType: 'extraction',
      status: 'processing',
      engine: 'groq',
      modelName: 'auto',
      inputRefId: transcript.id,
      startedAt: new Date(),
    })
    .returning();

  await db
    .update(meetings)
    .set({ notesStatus: 'processing', updatedAt: new Date() })
    .where(eq(meetings.id, meetingId));

  try {
    // Build diarized transcript text
    let fullText = '';
    if (segmentsList.length > 0) {
      const speakerMap = new Map(speakersList.map(s => [s.id, s.label]));
      fullText = segmentsList.map(seg => {
        const spkLabel = seg.speakerId ? speakerMap.get(seg.speakerId) || 'Unknown Speaker' : 'Unknown Speaker';
        return `${spkLabel}: ${seg.text}`;
      }).join('\n');
    } else {
      fullText = transcript.rawText;
    }

    // Detect single-speaker recordings for better prompt tuning
    const [creator] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, meeting.createdByUserId)).limit(1);
    const creatorName = creator?.fullName || 'the meeting creator';
    
    const isSingleSpeaker = speakersList.length <= 1;
    const speakerPrefix = isSingleSpeaker
      ? `\nIMPORTANT: This is a solo voice memo recorded by ONE person. Write all notes in first-person perspective using the creator's name (e.g., "I (${creatorName}) discussed...", "My plan is..."). Do NOT use third-person phrasing like "The speaker mentioned...". The speakers array should contain exactly ONE entry.\n`
      : `\nThis meeting has ${speakersList.length} speakers. Identify each speaker by their conversational context and assign them names/roles when possible. NEVER invent new speakers.\n`;

    const maxChars = 20000;
    const textChunks: string[] = [];
    if (fullText.length <= maxChars) {
      textChunks.push(fullText);
    } else {
      let startIndex = 0;
      while (startIndex < fullText.length) {
        let endIndex = startIndex + maxChars;
        if (endIndex < fullText.length) {
          const lastNewline = fullText.lastIndexOf('\n', endIndex);
          if (lastNewline > startIndex) endIndex = lastNewline;
        }
        textChunks.push(fullText.slice(startIndex, endIndex));
        startIndex = endIndex;
      }
    }

    const mergedExtracted: any = {
      suggestedTitle: '',
      summary: '',
      executiveSummary: '',
      detailedNotes: '',
      keyTakeaways: [],
      decisions: [],
      actionItems: [],
      risks: [],
      topics: [],
      entities: [],
      speakers: []
    };

    let modelUsed = '';

    for (const chunk of textChunks) {
      const result = await chatCompletion(
        [
          {
            role: 'system',
            content: 'You are a precise meeting analysis assistant. Always respond with valid JSON only, no markdown or extra text.',
          },
          {
            role: 'user',
            content: EXTRACTION_PROMPT + speakerPrefix + '\n\nTRANSCRIPT PART:\n' + chunk,
          },
        ],
        {
          temperature: 0.1, // Force low temp for reliable JSON
          max_tokens: config.LLM_MAX_TOKENS,
          response_format: { type: 'json_object' },
        },
      );
      
      modelUsed = result.model;
      
      try {
        const parsed = JSON.parse(result.text || '{}');
        if (parsed.suggestedTitle && !mergedExtracted.suggestedTitle) mergedExtracted.suggestedTitle = parsed.suggestedTitle;
        if (parsed.summary) mergedExtracted.summary += parsed.summary + '\n';
        if (parsed.executiveSummary) mergedExtracted.executiveSummary += parsed.executiveSummary + '\n';
        if (parsed.detailedNotes) mergedExtracted.detailedNotes += parsed.detailedNotes + '\n\n';
        if (parsed.keyTakeaways) mergedExtracted.keyTakeaways.push(...parsed.keyTakeaways);
        if (parsed.decisions) mergedExtracted.decisions.push(...parsed.decisions);
        if (parsed.actionItems) mergedExtracted.actionItems.push(...parsed.actionItems);
        if (parsed.risks) mergedExtracted.risks.push(...parsed.risks);
        if (parsed.topics) mergedExtracted.topics.push(...parsed.topics);
        if (parsed.entities) mergedExtracted.entities.push(...parsed.entities);
        if (parsed.speakers) mergedExtracted.speakers.push(...parsed.speakers);
      } catch (err) {
        logger.warn({ err }, 'Failed to parse JSON for transcript chunk');
      }
    }

    if (textChunks.length > 1) {
       mergedExtracted.summary = "Combined Summary:\n" + mergedExtracted.summary;
       mergedExtracted.executiveSummary = "Combined Executive Summary:\n" + mergedExtracted.executiveSummary;
    }

    const extracted = mergedExtracted;

    // Save meeting notes
    const [note] = await db
      .insert(meetingNotes)
      .values({
        meetingId,
        version: 1,
        summary: extracted.summary || 'No summary generated',
        executiveSummary: extracted.executiveSummary,
        detailedNotes: extracted.detailedNotes,
        keyTakeaways: extracted.keyTakeaways || [],
        generatedByJobId: job.id,
      })
      .returning();

    // Save speakers
    if (extracted.speakers?.length > 0) {
      const existingSpeakers = await db.select().from(speakers).where(eq(speakers.meetingId, meetingId));
      
      if (existingSpeakers.length > 0) {
        // Update existing speakers (created by transcription) — but SKIP human-verified ones
        for (let i = 0; i < Math.min(existingSpeakers.length, extracted.speakers.length); i++) {
          const existing = existingSpeakers[i];
          const s = extracted.speakers[i];

          // Never overwrite a speaker the user has manually verified
          if (existing.isVerified) {
            // Still update contribution summary and role if missing
            await db.update(speakers).set({
              contributionSummary: existing.contributionSummary || s.contributionSummary,
              role: existing.role || s.role,
            }).where(eq(speakers.id, existing.id));
            continue;
          }

          await db.update(speakers).set({
            displayName: s.displayName || s.label,
            role: s.role,
            contributionSummary: s.contributionSummary,
            identityConfidence: typeof s.confidence === 'number' ? s.confidence : 0.8,
            isKnownPerson: !!s.displayName,
          }).where(eq(speakers.id, existing.id));
        }
      } else {
        await db.insert(speakers).values(
          extracted.speakers.map((s: any, index: number) => ({
            meetingId,
            label: s.label || `Speaker ${index + 1}`,
            displayName: s.displayName || s.label,
            role: s.role,
            contributionSummary: s.contributionSummary,
            isKnownPerson: !!s.displayName,
            identityConfidence: typeof s.confidence === 'number' ? s.confidence : 0.8,
          }))
        );
      }
    }

    // Save decisions
    if (extracted.decisions?.length > 0) {
      await db.insert(decisions).values(
        extracted.decisions.map((d: any) => ({
          meetingId,
          text: d.text,
          category: d.category,
          confidence: 0.8,
        })),
      );
    }

    // Save action items
    if (extracted.actionItems?.length > 0) {
      await db.insert(actionItems).values(
        extracted.actionItems.map((a: any) => ({
          meetingId,
          text: a.text,
          ownerName: a.ownerName,
          priority: a.priority || 'medium',
          status: 'open',
          dueDate: a.dueDate || null,
          confidence: 0.8,
        })),
      );
    }

    // Save risk items
    if (extracted.risks?.length > 0) {
      await db.insert(riskItems).values(
        extracted.risks.map((r: any) => ({
          meetingId,
          text: r.text,
          category: r.category,
          severity: r.severity || 'medium',
          mitigation: r.mitigation,
          status: 'open',
        })),
      );
    }

    // Save topics
    if (extracted.topics?.length > 0) {
      await db.insert(topics).values(
        extracted.topics.map((t: any) => ({
          meetingId,
          name: t.name,
          score: t.score,
        })),
      );
    }

    // Save entity mentions
    if (extracted.entities?.length > 0) {
      await db.insert(entityMentions).values(
        extracted.entities.map((e: any) => ({
          meetingId,
          entityType: e.type,
          entityValue: e.value,
        })),
      );
    }

    // Create knowledge chunks for RAG
    const chunks: Array<{ orgId: string; meetingId: string; chunkType: any; text: string; sourceStartMs?: number; sourceEndMs?: number }> = [];

    // Add transcript segments to knowledge chunks
    if (segmentsList && segmentsList.length > 0) {
      const speakerMap = new Map(speakersList.map(s => [s.id, s.displayName || s.label]));

      const baseTime = meeting.startedAt ? new Date(meeting.startedAt).getTime() : new Date().getTime();
      const formatAbsTime = (offsetMs: number) => {
        const d = new Date(baseTime + offsetMs);
        return d.toLocaleTimeString('en-US', { hour: '2-digit', minute:'2-digit', hour12: true });
      };

      const windowSize = 15;
      const stepSize = 7;

      for (let i = 0; i < segmentsList.length; i += stepSize) {
        const chunkSegments = segmentsList.slice(i, i + windowSize);
        if (chunkSegments.length === 0) break;

        let currentChunkText = '';
        for (const seg of chunkSegments) {
          const spkLabel = seg.speakerId ? speakerMap.get(seg.speakerId) || 'Unknown' : 'Unknown';
          currentChunkText += `[${formatAbsTime(seg.startMs)}] ${spkLabel}: ${seg.text}\n`;
        }

        const currentChunkStart = chunkSegments[0].startMs;
        const currentChunkEnd = chunkSegments[chunkSegments.length - 1].endMs;

        chunks.push({
          orgId,
          meetingId,
          chunkType: 'transcript_segment',
          text: `Meeting: ${meeting.title}\nTranscript snippet:\n${currentChunkText.trim()}`,
          sourceStartMs: currentChunkStart,
          sourceEndMs: currentChunkEnd,
        });

        // If this chunk reaches the end of the segments list, we are done
        if (i + windowSize >= segmentsList.length) break;
      }
    }

    chunks.push({
      orgId,
      meetingId,
      chunkType: 'summary',
      text: `Meeting: ${meeting.title}\nSummary: ${extracted.summary}\nKey Takeaways: ${(extracted.keyTakeaways || []).join('; ')}`,
    });

    for (const d of extracted.decisions || []) {
      chunks.push({
        orgId,
        meetingId,
        chunkType: 'decision',
        text: `Decision from "${meeting.title}": ${d.text}${d.category ? ` (Category: ${d.category})` : ''}`,
      });
    }

    for (const a of extracted.actionItems || []) {
      chunks.push({
        orgId,
        meetingId,
        chunkType: 'action_item',
        text: `Action item from "${meeting.title}": ${a.text}${a.ownerName ? ` (Owner: ${a.ownerName})` : ''}${a.dueDate ? ` (Due: ${a.dueDate})` : ''}`,
      });
    }

    for (const r of extracted.risks || []) {
      chunks.push({
        orgId,
        meetingId,
        chunkType: 'risk',
        text: `Risk from "${meeting.title}": ${r.text}${r.severity ? ` (Severity: ${r.severity})` : ''}${r.mitigation ? ` (Mitigation: ${r.mitigation})` : ''}`,
      });
    }

    // Embeddings generation (using singleton)
    const dbChunks: any[] = [];
    for (const chunk of chunks) {
      const embedding = await getEmbedding(chunk.text);
      dbChunks.push({
         ...chunk,
         embedding
      });
    }

    if (dbChunks.length > 0) {
      await db.insert(knowledgeChunks).values(dbChunks);
    }

    // Update statuses and optionally the title
    let newTitle = meeting.title;
    if (extracted.suggestedTitle && (meeting.title.startsWith('Meeting — ') || meeting.title === 'Uploaded Meeting')) {
      newTitle = extracted.suggestedTitle;
    }

    await db
      .update(meetings)
      .set({ notesStatus: 'completed', title: newTitle, updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    await db
      .update(aiJobs)
      .set({ status: 'completed', modelName: modelUsed, outputRefId: note.id, finishedAt: new Date() })
      .where(eq(aiJobs.id, job.id));

    logger.info(
      {
        meetingId,
        noteId: note.id,
        model: modelUsed,
        decisions: extracted.decisions?.length || 0,
        actionItems: extracted.actionItems?.length || 0,
        risks: extracted.risks?.length || 0,
        chunks: chunks.length,
      },
      'Extraction completed',
    );

    return { note, extracted };
  } catch (error) {
    await db
      .update(meetings)
      .set({ notesStatus: 'failed', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    await db
      .update(aiJobs)
      .set({ status: 'failed', errorMessage: (error as Error).message, finishedAt: new Date() })
      .where(eq(aiJobs.id, job.id));

    logger.error({ err: error, meetingId }, 'Extraction failed');
    throw error;
  }
}
