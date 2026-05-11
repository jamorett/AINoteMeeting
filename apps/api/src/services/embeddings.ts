// ======================================
// Embedding Service — Singleton (Xenova/all-MiniLM-L6-v2)
// ======================================
import { pipeline } from '@huggingface/transformers';
import { logger } from '../core/logger.js';

let extractor: any = null;
let initPromise: Promise<void> | null = null;
let isReady = false;

/**
 * Initialize the embedding pipeline once at startup.
 * Safe to call multiple times — only the first call does work.
 */
export async function initEmbeddings(): Promise<void> {
  if (process.env.DISABLE_EMBEDDINGS === 'true') {
    logger.info('⏭️  Embeddings disabled by env (DISABLE_EMBEDDINGS=true) — vector search will use keyword fallback');
    return;
  }
  if (isReady) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      logger.info('🔄 Loading embedding model (Xenova/all-MiniLM-L6-v2)...');
      extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
      isReady = true;
      logger.info('✅ Embedding model loaded successfully');
    } catch (err) {
      logger.warn({ err }, '⚠️  Failed to load embedding model — vector search will be unavailable, falling back to keyword search');
      extractor = null;
      isReady = false;
    }
  })();

  return initPromise;
}

/**
 * Generate an embedding vector for the given text.
 * Returns null if the model is not available.
 */
export async function getEmbedding(text: string): Promise<number[] | null> {
  // Ensure initialization has been attempted
  if (!initPromise) {
    await initEmbeddings();
  } else {
    await initPromise;
  }

  if (!extractor) return null;

  try {
    const output = await extractor(text, { pooling: 'mean', normalize: true });
    return Array.from(output.data);
  } catch (err) {
    logger.warn({ err }, 'Failed to generate embedding for text');
    return null;
  }
}

/**
 * Check if the embedding model is ready.
 */
export function isEmbeddingReady(): boolean {
  return isReady;
}
