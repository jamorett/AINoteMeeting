// ======================================
// Database Connection (Drizzle + PostgreSQL)
// ======================================
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { config } from '../config/env.js';
import { logger } from '../core/logger.js';
import * as schema from './schema/index.js';

const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ssl: config.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
});

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected database pool error');
});

export const db = drizzle(pool, { schema });

export async function testConnection() {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    logger.info('✅ Database connected');
    return true;
  } catch (err: any) {
    logger.error(
      {
        message: err?.message,
        code: err?.code,
        host: config.DATABASE_URL?.replace(/\/\/.*:.*@/, '//***:***@'),  // redact creds
        errno: err?.errno,
        syscall: err?.syscall,
      },
      '❌ Database connection failed',
    );
    return false;
  }
}

export { pool };
