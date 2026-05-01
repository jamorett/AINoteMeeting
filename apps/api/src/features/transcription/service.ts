// ======================================
// Transcription Service (Groq Whisper + Deepgram — Auto-Fallback & Chunking)
// ======================================
import { createClient } from '@supabase/supabase-js';
import { eq, and } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings, audioAssets } from '../../db/schema/meetings.js';
import { transcripts, transcriptSegments, speakers } from '../../db/schema/intelligence.js';
import { aiJobs } from '../../db/schema/operations.js';
import { config } from '../../config/env.js';
import { transcribeAudio } from '../../services/groq.js';
import { transcribeWithDeepgram } from '../../services/deepgram.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

ffmpeg.setFfmpegPath(ffmpegInstaller.path);

const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);

// Helper to chunk audio
async function chunkAudio(inputPath: string, outputDir: string, segmentTimeSecs: number = 1200): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const outputPattern = path.join(outputDir, 'chunk_%03d.m4a');
    ffmpeg(inputPath)
      .outputOptions([
        '-f segment',
        `-segment_time ${segmentTimeSecs}`,
        '-c copy'
      ])
      .output(outputPattern)
      .on('end', async () => {
        try {
          const files = await fs.readdir(outputDir);
          const chunks = files.filter(f => f.startsWith('chunk_')).sort();
          resolve(chunks.map(f => path.join(outputDir, f)));
        } catch (e) {
          reject(e);
        }
      })
      .on('error', (err) => {
        reject(err);
      })
      .run();
  });
}

/**
 * Transcribe using Deepgram (with native speaker diarization)
 */
async function transcribeWithDeepgramEngine(
  meetingId: string,
  orgId: string,
  meeting: any,
  audio: any,
  job: any,
  audioBuffer: Buffer,
) {
  const result = await transcribeWithDeepgram(audioBuffer, {
    language: meeting.languageHint === 'mixed' ? undefined : meeting.languageHint,
    mimetype: `audio/${audio.fileType}`,
  });

  const wordCount = result.text.split(/\s+/).length;

  // Save transcript
  const [transcript] = await db
    .insert(transcripts)
    .values({
      meetingId,
      audioAssetId: audio.id,
      engine: 'deepgram',
      modelName: result.model,
      languageDetected: result.language,
      confidence: null,
      rawText: result.text,
      normalizedText: result.text,
      wordCount,
    })
    .returning();

  // Create speakers from Deepgram's diarization
  const speakerMap = new Map<string, string>();

  if (result.speakers.length > 0) {
    for (const spkIdx of result.speakers) {
      const label = `Speaker ${spkIdx + 1}`;
      const [speaker] = await db
        .insert(speakers)
        .values({ meetingId, label, displayName: label })
        .returning();
      speakerMap.set(String(spkIdx), speaker.id);
    }
  } else {
    // Fallback: single speaker
    const [speaker] = await db
      .insert(speakers)
      .values({ meetingId, label: 'Speaker 1', displayName: 'Speaker 1' })
      .returning();
    speakerMap.set('0', speaker.id);
  }

  // Save segments
  if (result.segments.length > 0) {
    const segmentValues = result.segments.map((seg) => ({
      transcriptId: transcript.id,
      speakerId: speakerMap.get(String(seg.speaker)) || speakerMap.values().next().value,
      startMs: Math.round(seg.start * 1000),
      endMs: Math.round(seg.end * 1000),
      text: seg.text || '',
      confidence: seg.confidence,
      isNoise: false,
      isOverlappedSpeech: false,
    }));

    // Batch insert
    const chunkSize = 1000;
    for (let i = 0; i < segmentValues.length; i += chunkSize) {
      await db.insert(transcriptSegments).values(segmentValues.slice(i, i + chunkSize));
    }
  }

  logger.info({
    meetingId,
    transcriptId: transcript.id,
    wordCount,
    speakers: result.speakers.length,
    segments: result.segments.length,
  }, 'Deepgram transcription completed');

  return transcript;
}

/**
 * Transcribe using Groq Whisper (with chunking for large files)
 */
async function transcribeWithGroqEngine(
  meetingId: string,
  orgId: string,
  meeting: any,
  audio: any,
  job: any,
  audioBuffer: Buffer,
  tmpDir: string,
) {
  const inputAudioPath = path.join(tmpDir, `input.${audio.fileType}`);
  await fs.writeFile(inputAudioPath, audioBuffer);

  // Groq/Whisper Limit is 25MB. If file > 24MB, chunk it.
  const fileSizeMB = audioBuffer.length / (1024 * 1024);
  let chunkPaths: string[] = [inputAudioPath];
  
  if (fileSizeMB > 24) {
    logger.info({ meetingId, fileSizeMB }, 'Audio exceeds 25MB, chunking into 20-minute segments');
    chunkPaths = await chunkAudio(inputAudioPath, tmpDir, 1200);
  }

  const chunkPromises = chunkPaths.map(async (chunkPath, i) => {
    const chunkBuffer = await fs.readFile(chunkPath);
    const audioFile = new File([chunkBuffer], `chunk_${i}.${audio.fileType}`, {
      type: `audio/${audio.fileType}`,
    });

    logger.info({ meetingId, chunk: i + 1, total: chunkPaths.length }, 'Transcribing chunk');
    
    const result = await transcribeAudio(audioFile, {
      language: meeting.languageHint === 'mixed' ? undefined : meeting.languageHint,
    });

    return { result, index: i };
  });

  const chunkResults = await Promise.all(chunkPromises);

  let fullRawText = '';
  let aggregatedSegments: any[] = [];
  let timeOffsetSecs = 0;
  let finalModel = 'auto';
  let finalLang = 'en';

  for (const { result, index } of chunkResults) {
    fullRawText += (fullRawText ? ' ' : '') + result.text;
    finalModel = result.model;
    if (index === 0) finalLang = result.language;

    const adjustedSegments = result.segments.map((seg: any) => ({
      ...seg,
      start: seg.start + timeOffsetSecs,
      end: seg.end + timeOffsetSecs,
    }));

    aggregatedSegments = aggregatedSegments.concat(adjustedSegments);

    if (chunkPaths.length > 1) {
       timeOffsetSecs += 1200;
    }
  }

  const wordCount = fullRawText.split(/\s+/).length;

  // Save transcript
  const [transcript] = await db
    .insert(transcripts)
    .values({
      meetingId,
      audioAssetId: audio.id,
      engine: 'groq',
      modelName: finalModel,
      languageDetected: finalLang,
      confidence: null,
      rawText: fullRawText,
      normalizedText: fullRawText,
      wordCount,
    })
    .returning();

  // Process segments and speakers
  const speakerMap = new Map<string, string>();

  if (aggregatedSegments.length > 0) {
    const uniqueSpeakers = new Set<number>();
    for (const seg of aggregatedSegments) {
      if (seg.speaker !== undefined && seg.speaker !== null) {
        uniqueSpeakers.add(seg.speaker);
      }
    }

    if (uniqueSpeakers.size === 0) {
      const [speaker] = await db
        .insert(speakers)
        .values({ meetingId, label: 'Speaker 1', displayName: 'Speaker 1' })
        .returning();
      speakerMap.set('0', speaker.id);
    } else {
      for (const spkIdx of uniqueSpeakers) {
        const label = `Speaker ${spkIdx + 1}`;
        const [speaker] = await db
          .insert(speakers)
          .values({ meetingId, label, displayName: label })
          .returning();
        speakerMap.set(String(spkIdx), speaker.id);
      }
    }

    const segmentValues = aggregatedSegments.map((seg: any) => ({
      transcriptId: transcript.id,
      speakerId: speakerMap.get(String(seg.speaker ?? 0)) || speakerMap.values().next().value,
      startMs: Math.round((seg.start || 0) * 1000),
      endMs: Math.round((seg.end || 0) * 1000),
      text: seg.text || '',
      confidence: seg.avg_logprob ? Math.exp(seg.avg_logprob) : null,
      isNoise: seg.no_speech_prob > 0.8,
      isOverlappedSpeech: false,
    }));

    const chunkSize = 1000;
    for (let i = 0; i < segmentValues.length; i += chunkSize) {
      await db.insert(transcriptSegments).values(segmentValues.slice(i, i + chunkSize));
    }
  }

  logger.info({ meetingId, transcriptId: transcript.id, wordCount, chunks: chunkPaths.length }, 'Groq transcription completed');
  return transcript;
}

export async function transcribeMeeting(meetingId: string, orgId: string) {
  // Get meeting and audio asset
  const [meeting] = await db
    .select()
    .from(meetings)
    .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
    .limit(1);

  if (!meeting) throw new NotFoundError('Meeting', meetingId);

  const [audio] = await db
    .select()
    .from(audioAssets)
    .where(eq(audioAssets.meetingId, meetingId))
    .limit(1);

  if (!audio) throw new NotFoundError('AudioAsset for meeting', meetingId);

  // Create AI job record
  const [job] = await db
    .insert(aiJobs)
    .values({
      orgId,
      meetingId,
      jobType: 'transcription',
      status: 'processing',
      engine: config.TRANSCRIPTION_ENGINE,
      modelName: 'auto',
      inputRefId: audio.id,
      startedAt: new Date(),
    })
    .returning();

  // Update meeting status
  await db
    .update(meetings)
    .set({ transcriptStatus: 'processing', updatedAt: new Date() })
    .where(eq(meetings.id, meetingId));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `meeting_${meetingId}_`));

  try {
    // Download audio from Supabase Storage
    const { data: audioData, error: downloadError } = await supabase.storage
      .from(config.AUDIO_STORAGE_BUCKET)
      .download(audio.storageUri);

    if (downloadError || !audioData) {
      throw new Error(`Failed to download audio: ${downloadError?.message}`);
    }

    const audioBuffer = Buffer.from(await audioData.arrayBuffer());

    let transcript;

    // Use Deepgram if configured and API key is available
    if (config.TRANSCRIPTION_ENGINE === 'deepgram' && config.DEEPGRAM_API_KEY) {
      logger.info({ meetingId }, 'Using Deepgram for transcription (with speaker diarization)');
      transcript = await transcribeWithDeepgramEngine(meetingId, orgId, meeting, audio, job, audioBuffer);
    } else {
      logger.info({ meetingId }, 'Using Groq Whisper for transcription');
      transcript = await transcribeWithGroqEngine(meetingId, orgId, meeting, audio, job, audioBuffer, tmpDir);
    }

    // Update statuses
    await db
      .update(meetings)
      .set({ transcriptStatus: 'completed', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    await db
      .update(aiJobs)
      .set({
        status: 'completed',
        modelName: config.TRANSCRIPTION_ENGINE === 'deepgram' ? 'deepgram-nova-3' : 'auto',
        outputRefId: transcript.id,
        finishedAt: new Date(),
      })
      .where(eq(aiJobs.id, job.id));

    return transcript;
  } catch (error) {
    await db
      .update(meetings)
      .set({ transcriptStatus: 'failed', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    await db
      .update(aiJobs)
      .set({
        status: 'failed',
        errorMessage: (error as Error).message,
        finishedAt: new Date(),
      })
      .where(eq(aiJobs.id, job.id));

    logger.error({ err: error, meetingId }, 'Transcription failed');
    throw error;
  } finally {
    // Cleanup temp files
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch (cleanupErr) {
      logger.warn({ err: cleanupErr, tmpDir }, 'Failed to cleanup tmp dir');
    }
  }
}
