// ======================================
// Transcription Service (Groq Whisper — Auto-Fallback & Chunking)
// ======================================
import { createClient } from '@supabase/supabase-js';
import { eq, and } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { meetings, audioAssets } from '../../db/schema/meetings.js';
import { transcripts, transcriptSegments, speakers } from '../../db/schema/intelligence.js';
import { aiJobs } from '../../db/schema/operations.js';
import { config } from '../../config/env.js';
import { transcribeAudio } from '../../services/groq.js';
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
      engine: 'groq',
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
    const inputAudioPath = path.join(tmpDir, `input.${audio.fileType}`);
    await fs.writeFile(inputAudioPath, audioBuffer);

    // Groq/Whisper Limit is 25MB. If file > 24MB, chunk it. 
    // Otherwise just use 1 chunk.
    const fileSizeMB = audioBuffer.length / (1024 * 1024);
    let chunkPaths: string[] = [inputAudioPath];
    
    if (fileSizeMB > 24) {
      logger.info({ meetingId, fileSizeMB }, 'Audio exceeds 25MB, chunking into 20-minute segments');
      chunkPaths = await chunkAudio(inputAudioPath, tmpDir, 1200); // 20 mins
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

      // Adjust segment timestamps
      const adjustedSegments = result.segments.map((seg: any) => ({
        ...seg,
        start: seg.start + timeOffsetSecs,
        end: seg.end + timeOffsetSecs,
      }));

      aggregatedSegments = aggregatedSegments.concat(adjustedSegments);

      // Advance time offset by 20 minutes (1200s) for next chunk (if chunking occurred)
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

      // Batch insert segments to prevent PG parameter limit on huge meetings
      const chunkSize = 1000;
      for (let i = 0; i < segmentValues.length; i += chunkSize) {
        await db.insert(transcriptSegments).values(segmentValues.slice(i, i + chunkSize));
      }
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
        modelName: finalModel,
        outputRefId: transcript.id,
        finishedAt: new Date(),
      })
      .where(eq(aiJobs.id, job.id));

    logger.info({ meetingId, transcriptId: transcript.id, wordCount, chunks: chunkPaths.length }, 'Transcription completed');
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
