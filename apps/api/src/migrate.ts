import { db } from './db/connection.js';
import { sql } from 'drizzle-orm';

async function run() {
  console.log('Running manual migration...');
  
  try {
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector;`);
    console.log('Extension created.');

    try {
      await db.execute(sql`ALTER TABLE knowledge_chunks DROP COLUMN IF EXISTS embedding_id;`);
    } catch (e) {}

    try {
      await db.execute(sql`ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding vector(384);`);
      console.log('Column added.');
    } catch (e) {}

    try {
      await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_embedding ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);`);
      console.log('Index created.');
    } catch (e) {}

    console.log('Migration successful.');
    process.exit(0);
  } catch (error) {
    console.error('Migration failed', error);
    process.exit(1);
  }
}

run();
