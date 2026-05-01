// ======================================
// Export Routes
// ======================================
import { Router } from 'express';
import { asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as exportService from './service.js';

const router = Router();

// POST /meetings/:meetingId/export/coda
router.post(
  '/:meetingId/export/coda',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await exportService.exportToCoda(String(req.params.meetingId), req.auth!.orgId);
    res.json({ success: true, data: result });
  }),
);

export { router as exportRoutes };
