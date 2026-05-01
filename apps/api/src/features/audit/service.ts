// ======================================
// Audit Service
// ======================================
import { eq, and, desc, gte } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { auditLogs } from '../../db/schema/operations.js';
import { logger } from '../../core/logger.js';

export async function logAuditEvent(data: {
  orgId: string;
  userId?: string;
  action: 'create' | 'update' | 'delete' | 'view' | 'export' | 'download' | 'login' | 'logout';
  entityType: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}) {
  const [entry] = await db
    .insert(auditLogs)
    .values({
      orgId: data.orgId,
      userId: data.userId || undefined,
      action: data.action,
      entityType: data.entityType,
      entityId: data.entityId || undefined,
      metadataJson: data.metadata,
    })
    .returning();

  return entry;
}

export async function getAuditLogs(
  orgId: string,
  options: {
    limit?: number;
    offset?: number;
    action?: string;
    entityType?: string;
    since?: string;
  } = {},
) {
  const limit = Math.min(options.limit || 50, 200);
  const offset = options.offset || 0;

  const conditions: any[] = [eq(auditLogs.orgId, orgId)];

  if (options.action) {
    conditions.push(eq(auditLogs.action, options.action as any));
  }
  if (options.entityType) {
    conditions.push(eq(auditLogs.entityType, options.entityType));
  }
  if (options.since) {
    conditions.push(gte(auditLogs.createdAt, new Date(options.since)));
  }

  return db
    .select()
    .from(auditLogs)
    .where(and(...conditions))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit)
    .offset(offset);
}
