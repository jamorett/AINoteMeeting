// ======================================
// Folder Service
// ======================================
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { folders, meetings } from '../../db/schema/meetings.js';
import { NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

export async function createFolder(orgId: string, name: string, description?: string) {
  const [folder] = await db
    .insert(folders)
    .values({
      orgId,
      name,
      description,
    })
    .returning();

  logger.info({ folderId: folder.id, orgId }, 'Folder created');
  return folder;
}

export async function listFolders(orgId: string) {
  logger.info({ orgId }, 'Listing folders');
  return db
    .select()
    .from(folders)
    .where(eq(folders.orgId, orgId))
    .orderBy(desc(folders.createdAt));
}

export async function getFolder(folderId: string, orgId: string) {
  const [folder] = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.orgId, orgId)))
    .limit(1);

  if (!folder) {
    throw new NotFoundError('Folder', folderId);
  }

  return folder;
}

export async function deleteFolder(folderId: string, orgId: string) {
  await getFolder(folderId, orgId);

  // set meetings folderId to null (handled by onDelete: set null in schema technically, but good practice)
  await db
    .update(meetings)
    .set({ folderId: null } as any)
    .where(and(eq(meetings.folderId, folderId), eq(meetings.orgId, orgId)));

  await db
    .delete(folders)
    .where(and(eq(folders.id, folderId), eq(folders.orgId, orgId)));

  logger.info({ folderId, orgId }, 'Folder deleted');
}
