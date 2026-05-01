// ======================================
// Environment Configuration (Zod-validated)
// ======================================
import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  // Server
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // Supabase
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  DATABASE_URL: z.string().min(1),

  // Groq (free tier)
  GROQ_API_KEY: z.string().min(1),

  // Deepgram (optional — for speaker diarization)
  DEEPGRAM_API_KEY: z.string().optional(),
  TRANSCRIPTION_ENGINE: z.enum(['groq', 'deepgram']).default('groq'),

  // JWT
  JWT_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // Coda (optional)
  CODA_API_KEY: z.string().optional(),
  CODA_DOC_ID: z.string().optional(),

  // Audio
  AUDIO_STORAGE_BUCKET: z.string().default('meeting-audio'),
  MAX_AUDIO_FILE_SIZE_MB: z.coerce.number().default(500),

  // AI
  TRANSCRIPTION_MODEL: z.string().default('whisper-large-v3'),
  LLM_MODEL: z.string().default('llama-3.3-70b-versatile'),
  LLM_TEMPERATURE: z.coerce.number().default(0.1),
  LLM_MAX_TOKENS: z.coerce.number().default(4096),

  // Retention
  RETENTION_RAW_AUDIO_DAYS: z.coerce.number().default(90),
  RETENTION_TRANSCRIPT_DAYS: z.coerce.number().default(365),
  RETENTION_SUMMARY_DAYS: z.coerce.number().default(365),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
export type Config = z.infer<typeof envSchema>;
