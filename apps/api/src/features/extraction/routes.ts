// ======================================
// Extraction Routes
// ======================================
import { Router } from 'express';
import { asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as extractionService from './service.js';

const router = Router();

// POST /meetings/:meetingId/extract
router.post(
  '/:meetingId/extract',
  requireAuth,
  asyncHandler(async (req, res) => {
    // Fire and forget
    extractionService.extractNotes(
      String(req.params.meetingId), 
      req.auth!.orgId
    ).catch(err => console.error('Background extraction failed:', err));
    
    res.status(202).json({ success: true, status: 'processing' });
  }),
);

export { router as extractionRoutes };
