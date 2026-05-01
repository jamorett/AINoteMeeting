// ======================================
// Deepgram Transcription Service (Speaker Diarization)
// ======================================
import { DeepgramClient } from '@deepgram/sdk';
import { config } from '../config/env.js';
import { logger } from '../core/logger.js';

let deepgramClient: DeepgramClient | null = null;

function getClient(): DeepgramClient {
  if (!deepgramClient) {
    if (!config.DEEPGRAM_API_KEY) {
      throw new Error('DEEPGRAM_API_KEY is not configured. Add it to your .env file.');
    }
    deepgramClient = new DeepgramClient({ apiKey: config.DEEPGRAM_API_KEY });
  }
  return deepgramClient;
}

export interface DeepgramTranscriptionResult {
  text: string;
  segments: Array<{
    text: string;
    start: number;  // seconds
    end: number;    // seconds
    speaker: number;
    confidence: number;
  }>;
  speakers: number[];  // unique speaker indices
  language: string;
  model: string;
}

/**
 * Transcribe audio using Deepgram with native speaker diarization.
 * Returns voice-fingerprinted speaker labels based on audio signal analysis.
 */
export async function transcribeWithDeepgram(
  audioBuffer: Buffer,
  options: {
    language?: string;
    mimetype?: string;
  } = {},
): Promise<DeepgramTranscriptionResult> {
  const client = getClient();

  logger.info({ language: options.language, size: audioBuffer.length }, 'Sending audio to Deepgram');

  let transcriptionResult: any;
  try {
    const response = await client.listen.v1.media.transcribeFile(
      audioBuffer,
      {
        model: 'nova-3',
        smart_format: true,
        diarize: true,
        utterances: true,
        paragraphs: true,
        language: options.language === 'mixed' ? undefined : options.language || 'en',
        detect_language: !options.language || options.language === 'mixed',
        punctuate: true,
        filler_words: false,
      }
    );
    transcriptionResult = response;
  } catch (error: any) {
    logger.error({ error }, 'Deepgram transcription failed');
    throw new Error(`Deepgram transcription failed: ${error.message || String(error)}`);
  }

  const channel = transcriptionResult?.result?.results?.channels?.[0] || transcriptionResult?.results?.channels?.[0];
  if (!channel) {
    throw new Error('Deepgram returned no transcription results');
  }

  // Extract the full transcript text
  const fullText = channel.alternatives?.[0]?.transcript || '';

  // Build segments from utterances (these have speaker labels)
  const utterances = transcriptionResult?.result?.results?.utterances || transcriptionResult?.results?.utterances || [];
  const segments = utterances.map((u: any) => ({
    text: u.transcript,
    start: u.start,
    end: u.end,
    speaker: u.speaker ?? 0,
    confidence: u.confidence ?? 0.8,
  }));

  // If no utterances, fall back to word-level speaker grouping
  if (segments.length === 0) {
    const words = channel.alternatives?.[0]?.words || [];
    let currentSpeaker = -1;
    let currentSegment: any = null;
    
    for (const word of words) {
      const speaker = word.speaker ?? 0;
      if (speaker !== currentSpeaker) {
        if (currentSegment) {
          segments.push(currentSegment);
        }
        currentSpeaker = speaker;
        currentSegment = {
          text: word.punctuated_word || word.word,
          start: word.start,
          end: word.end,
          speaker,
          confidence: word.confidence ?? 0.8,
        };
      } else if (currentSegment) {
        currentSegment.text += ' ' + (word.punctuated_word || word.word);
        currentSegment.end = word.end;
      }
    }
    if (currentSegment) {
      segments.push(currentSegment);
    }
  }

  // Collect unique speakers
  const uniqueSpeakers = Array.from(new Set<number>(segments.map((s: any) => s.speaker as number))).sort();

  const detectedLanguage = transcriptionResult?.result?.results?.channels?.[0]?.detected_language || transcriptionResult?.results?.channels?.[0]?.detected_language || options.language || 'en';

  logger.info({
    speakers: uniqueSpeakers.length,
    segments: segments.length,
    language: detectedLanguage,
    wordCount: fullText.split(/\s+/).length,
  }, 'Deepgram transcription completed');

  return {
    text: fullText,
    segments,
    speakers: uniqueSpeakers,
    language: detectedLanguage,
    model: 'deepgram-nova-3',
  };
}
