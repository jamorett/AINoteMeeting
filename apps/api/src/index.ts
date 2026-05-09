// ======================================
// Meeting Intelligence API — Entry Point
// ======================================
import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');   // Railway doesn't support IPv6 outbound


import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config/env.js';
import { logger } from './core/logger.js';
import { errorHandler } from './core/middleware.js';
import { db, testConnection } from './db/connection.js';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import rateLimit from 'express-rate-limit';
import { isEmbeddingReady } from './services/embeddings.js';

// Routes
import { authRoutes } from './features/auth/routes.js';
import { meetingRoutes } from './features/meetings/routes.js';
import { folderRoutes } from './features/folders/routes.js';
import { audioRoutes } from './features/audio/routes.js';
import { transcriptionRoutes } from './features/transcription/routes.js';
import { extractionRoutes } from './features/extraction/routes.js';
import { chatRoutes } from './features/chat/routes.js';
import { searchRoutes } from './features/search/routes.js';
import { exportRoutes } from './features/export/routes.js';
import { auditRoutes } from './features/audit/routes.js';
import { billingRoutes } from './features/billing/routes.js';
import { shareRoutes } from './features/share/routes.js';

const app = express();

// ---- Global Middleware ----
app.use(helmet());
app.use(
  cors({
    origin: config.NODE_ENV === 'production' ? false : '*',
    credentials: true,
  }),
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, _res, next) => {
  logger.debug({ method: req.method, url: req.url }, 'Request');
  next();
});

// ---- Health Check (enhanced) ----
app.get('/health', async (_req, res) => {
  const dbOk = await testConnection().catch(() => false);
  res.json({
    status: dbOk ? 'ok' : 'degraded',
    version: '0.1.0',
    env: config.NODE_ENV,
    db: dbOk ? 'connected' : 'disconnected',
    embeddings: isEmbeddingReady() ? 'ready' : 'loading',
    transcriptionEngine: config.TRANSCRIPTION_ENGINE,
    timestamp: new Date().toISOString(),
  });
});

// ---- Rate Limiters ----
const chatLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // 20 chat messages per minute
  message: { success: false, error: 'Too many requests. Please wait a moment.' },
});

const pipelineLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5, // 5 transcription/extraction jobs per minute
  message: { success: false, error: 'Too many processing requests. Please wait.' },
});

// ---- API Routes ----
app.use('/auth', authRoutes);
app.use('/meetings', meetingRoutes);
app.use('/meetings', audioRoutes); // /meetings/:id/audio
app.use('/meetings', pipelineLimiter, transcriptionRoutes); // /meetings/:id/transcribe
app.use('/meetings', pipelineLimiter, extractionRoutes); // /meetings/:id/extract
app.use('/meetings', exportRoutes); // /meetings/:id/export/coda
app.use('/s', shareRoutes); // /s/:shareToken
app.use('/folders', folderRoutes);
app.use('/', chatLimiter, chatRoutes); // /chat and /meetings/:id/chat
app.use('/search', searchRoutes);
app.use('/audit', auditRoutes);
app.use('/billing', billingRoutes);

// ---- 404 handler ----
app.use((_req, res) => {
  res.status(404).json({ success: false, error: 'Route not found' });
});

// ---- Global error handler ----
app.use(errorHandler);

import { getLLMModel, getSTTModel } from './services/groq.js';
import { initEmbeddings } from './services/embeddings.js';

// ---- Start Server ----
async function start() {
  const dbOk = await testConnection();
  if (!dbOk) {
    logger.warn('⚠️  Starting without database connection — some features will fail');
  } else if (config.NODE_ENV !== 'production') {
    try {
      logger.info('🔄 Running database migrations...');
      await migrate(db, { migrationsFolder: './drizzle' });
      logger.info('✅ Database migrations applied');
    } catch (e) {
      logger.error({ err: e }, '❌ Failed to run database migrations');
    }
  } else {
    logger.info('✅ Database connected (skipping migrations in production)');
  }

  app.listen(config.PORT, '0.0.0.0', () => {
    logger.info(`🚀 Meeting Intelligence API running on port ${config.PORT}`);
    logger.info(`📊 Environment: ${config.NODE_ENV}`);
    logger.info(`🗄️  Database: ${dbOk ? 'Connected' : 'Not connected'}`);
    
    // Discover available AI models and warm up embeddings in the background AFTER binding to the port
    // This prevents cloud hosts from killing the container for starting too slowly.
    Promise.all([
      getSTTModel().catch(() => 'discovery-failed'),
      getLLMModel().catch(() => 'discovery-failed'),
      initEmbeddings().catch((e) => logger.warn({ err: e }, 'Embeddings warm-up failed')),
    ]).then(([sttModel, llmModel]) => {
      logger.info(`🤖 STT Model: ${sttModel}`);
      logger.info(`🧠 LLM Model: ${llmModel}`);
    });
  });
}

start().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});

export { app };
