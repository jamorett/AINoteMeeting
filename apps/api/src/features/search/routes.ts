// ======================================
// Search Routes
// ======================================
import { Router } from 'express';
import { z } from 'zod';
import { validate, asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as searchService from './service.js';

const router = Router();

const searchSchema = z.object({
  query: z.string().min(1).max(500),
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  channel: z.enum(['in_person', 'virtual', 'hybrid']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

// POST /search
router.post(
  '/',
  requireAuth,
  validate(searchSchema),
  asyncHandler(async (req, res) => {
    const result = await searchService.searchMeetings({
      ...req.body,
      orgId: req.auth!.orgId,
    });
    res.json({ success: true, ...result });
  }),
);

export { router as searchRoutes };
