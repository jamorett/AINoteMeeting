// ======================================
// Audio Upload Service (Supabase Storage)
// ======================================
import { createClient } from '@supabase/supabase-js';
import { eq, and } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { audioAssets } from '../../db/schema/meetings.js';
import { meetings } from '../../db/schema/meetings.js';
import { config } from '../../config/env.js';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);

export async function uploadAudio(
  meetingId: string,
  orgId: string,
  file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
) {
  // Verify meeting exists and belongs to org
  const [meeting] = await db
    .select()
    .from(meetings)
    .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
    .limit(1);

  if (!meeting) {
    throw new NotFoundError('Meeting', meetingId);
  }

  // Validate file size
  const maxBytes = config.MAX_AUDIO_FILE_SIZE_MB * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new ValidationError(`File size exceeds maximum of ${config.MAX_AUDIO_FILE_SIZE_MB}MB`);
  }

  // Determine file extension
  const ext = file.originalname.split('.').pop() || 'm4a';
  const storagePath = `${orgId}/${meetingId}/${Date.now()}.${ext}`;

  // Upload to Supabase Storage
  const { error: uploadError } = await supabase.storage
    .from(config.AUDIO_STORAGE_BUCKET)
    .upload(storagePath, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    });

  if (uploadError) {
    logger.error({ err: uploadError, meetingId }, 'Audio upload failed');
    throw new ValidationError(`Upload failed: ${uploadError.message}`);
  }

  // Create audio asset record
  const [asset] = await db
    .insert(audioAssets)
    .values({
      meetingId,
      storageUri: storagePath,
      fileType: ext,
      channels: 1,
    })
    .returning();

  logger.info({ meetingId, assetId: asset.id, size: file.size }, 'Audio uploaded');
  return asset;
}

export async function getAudioUrl(assetId: string, orgId: string) {
  const [asset] = await db.select().from(audioAssets).where(eq(audioAssets.id, assetId)).limit(1);

  if (!asset) {
    throw new NotFoundError('AudioAsset', assetId);
  }

  // Generate signed URL (valid for 1 hour)
  const { data, error } = await supabase.storage
    .from(config.AUDIO_STORAGE_BUCKET)
    .createSignedUrl(asset.storageUri, 3600);

  if (error) {
    throw new ValidationError(`Failed to generate download URL: ${error.message}`);
  }

  return { url: data.signedUrl, asset };
}
