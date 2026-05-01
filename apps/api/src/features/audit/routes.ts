// ======================================
// Audit Routes
// ======================================
import { Router } from 'express';
import { z } from 'zod';
import { validate, asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as auditService from './service.js';

const router = Router();

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  action: z.string().optional(),
  entityType: z.string().optional(),
  since: z.string().datetime().optional(),
});

// GET /audit
router.get(
  '/',
  requireAuth,
  validate(querySchema, 'query'),
  asyncHandler(async (req, res) => {
    const logs = await auditService.getAuditLogs(req.auth!.orgId, req.query as any);
    res.json({ success: true, data: logs });
  }),
);

export { router as auditRoutes };
