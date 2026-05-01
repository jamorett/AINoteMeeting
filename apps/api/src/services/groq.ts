// ======================================
// Groq Client with Auto-Fallback Model Discovery
// ======================================
import Groq from 'groq-sdk';
import { config } from '../config/env.js';
import { logger } from '../core/logger.js';

const groq = new Groq({ apiKey: config.GROQ_API_KEY });

// LLM model preference order (free tier compatible)
const LLM_FALLBACK_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-70b-versatile',
  'llama-3.2-90b-vision-preview',
  'llama-3.1-8b-instant',
  'llama3-70b-8192',
  'llama3-8b-8192',
  'gemma2-9b-it',
  'mixtral-8x7b-32768',
];

// STT model preference order
const STT_FALLBACK_MODELS = [
  'whisper-large-v3-turbo',
  'whisper-large-v3',
  'distil-whisper-large-v3-en',
];

let resolvedLLMModel: string | null = null;
let resolvedSTTModel: string | null = null;

/**
 * Discovers which models are available on the current Groq account.
 * Caches the result so it only runs once.
 */
async function discoverAvailableModels(): Promise<string[]> {
  try {
    const models = await groq.models.list();
    const ids = (models.data || []).map((m: any) => m.id);
    logger.info({ modelCount: ids.length, models: ids }, 'Groq models discovered');
    return ids;
  } catch (err) {
    logger.warn({ err }, 'Failed to list Groq models, using configured defaults');
    return [];
  }
}

/**
 * Returns the best available LLM model, trying each fallback in order.
 */
export async function getLLMModel(): Promise<string> {
  if (resolvedLLMModel) return resolvedLLMModel;

  // If user configured a specific model, try it first
  const preferred = [config.LLM_MODEL, ...LLM_FALLBACK_MODELS];
  // Deduplicate
  const candidates = [...new Set(preferred)];

  const available = await discoverAvailableModels();

  if (available.length > 0) {
    for (const model of candidates) {
      if (available.includes(model)) {
        resolvedLLMModel = model;
        logger.info({ model }, '✅ LLM model selected');
        return model;
      }
    }
    // If none of our preferred models found, use first available chat model
    const chatModels = available.filter(
      (id) =>
        id.includes('llama') ||
        id.includes('gemma') ||
        id.includes('mixtral') ||
        id.includes('qwen'),
    );
    if (chatModels.length > 0) {
      resolvedLLMModel = chatModels[0];
      logger.info({ model: resolvedLLMModel }, '✅ LLM model (auto-detected)');
      return resolvedLLMModel;
    }
  }

  // Fallback to configured model if discovery failed
  resolvedLLMModel = config.LLM_MODEL;
  logger.warn({ model: resolvedLLMModel }, '⚠️  Using configured LLM model (discovery unavailable)');
  return resolvedLLMModel;
}

/**
 * Returns the best available STT model, trying each fallback in order.
 */
export async function getSTTModel(): Promise<string> {
  if (resolvedSTTModel) return resolvedSTTModel;

  const preferred = [config.TRANSCRIPTION_MODEL, ...STT_FALLBACK_MODELS];
  const candidates = [...new Set(preferred)];

  const available = await discoverAvailableModels();

  if (available.length > 0) {
    for (const model of candidates) {
      if (available.includes(model)) {
        resolvedSTTModel = model;
        logger.info({ model }, '✅ STT model selected');
        return model;
      }
    }
    // Auto-detect any whisper model
    const whisperModels = available.filter((id) => id.includes('whisper'));
    if (whisperModels.length > 0) {
      resolvedSTTModel = whisperModels[0];
      logger.info({ model: resolvedSTTModel }, '✅ STT model (auto-detected)');
      return resolvedSTTModel;
    }
  }

  resolvedSTTModel = config.TRANSCRIPTION_MODEL;
  logger.warn({ model: resolvedSTTModel }, '⚠️  Using configured STT model (discovery unavailable)');
  return resolvedSTTModel;
}

/**
 * Executes a chat completion with automatic model fallback.
 * If the selected model fails, tries the next available one.
 */
export async function chatCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: {
    temperature?: number;
    max_tokens?: number;
    response_format?: { type: string };
  } = {},
): Promise<{ text: string; model: string }> {
  const preferred = [await getLLMModel(), ...LLM_FALLBACK_MODELS];
  const candidates = [...new Set(preferred)];

  for (const model of candidates) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        messages,
        temperature: options.temperature ?? config.LLM_TEMPERATURE,
        max_tokens: options.max_tokens ?? config.LLM_MAX_TOKENS,
        response_format: options.response_format as any,
      });

      const text = completion.choices[0]?.message?.content || '';

      // Cache this model as working
      resolvedLLMModel = model;

      return { text, model };
    } catch (err: any) {
      const isModelError =
        err.status === 404 ||
        err.status === 400 ||
        err.message?.includes('model') ||
        err.message?.includes('not found') ||
        err.message?.includes('not available');

      if (isModelError) {
        logger.warn({ model, err: err.message }, `Model ${model} unavailable, trying next...`);
        continue;
      }

      // Rate limit or other transient error — don't fallback, just throw
      throw err;
    }
  }

  throw new Error('No available LLM model found on Groq. Check your API key and plan.');
}

/**
 * Fast chat completion using the smallest available model.
 * Ideal for simple tasks like re-ranking, classification, intent detection.
 */
export async function chatCompletionFast(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: {
    temperature?: number;
    max_tokens?: number;
    response_format?: { type: string };
  } = {},
): Promise<{ text: string; model: string }> {
  const fastModels = ['llama-3.1-8b-instant', 'llama3-8b-8192', 'gemma2-9b-it'];

  for (const model of fastModels) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        messages,
        temperature: options.temperature ?? 0.1,
        max_tokens: options.max_tokens ?? 500,
        response_format: options.response_format as any,
      });
      return { text: completion.choices[0]?.message?.content || '', model };
    } catch (err: any) {
      if (err.status === 404 || err.status === 400) continue;
      throw err;
    }
  }

  // Fall back to the main model if no fast model is available
  return chatCompletion(messages, options);
}

/**
 * Executes an audio transcription with automatic model fallback.
 */
export async function transcribeAudio(
  file: File,
  options: {
    language?: string;
  } = {},
): Promise<{ text: string; segments: any[]; language: string; model: string }> {
  const preferred = [await getSTTModel(), ...STT_FALLBACK_MODELS];
  const candidates = [...new Set(preferred)];

  for (const model of candidates) {
    try {
      const transcription = await groq.audio.transcriptions.create({
        file,
        model,
        response_format: 'verbose_json',
        language: options.language,
        timestamp_granularities: ['segment'],
      });

      resolvedSTTModel = model;

      return {
        text: transcription.text,
        segments: (transcription as any).segments || [],
        language: (transcription as any).language || options.language || 'en',
        model,
      };
    } catch (err: any) {
      const isModelError =
        err.status === 404 ||
        err.status === 400 ||
        err.message?.includes('model') ||
        err.message?.includes('not found');

      if (isModelError) {
        logger.warn({ model, err: err.message }, `STT model ${model} unavailable, trying next...`);
        continue;
      }
      throw err;
    }
  }

  throw new Error('No available STT model found on Groq. Check your API key and plan.');
}

export { groq };
