// ======================================
// Transcription Routes
// ======================================
import { Router } from 'express';
import { asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as transcriptionService from './service.js';

const router = Router();

// POST /meetings/:meetingId/transcribe
router.post(
  '/:meetingId/transcribe',
  requireAuth,
  asyncHandler(async (req, res) => {
    // Fire and forget
    transcriptionService.transcribeMeeting(
      String(req.params.meetingId),
      req.auth!.orgId,
    ).catch(err => console.error('Background transcription failed:', err));
    
    res.status(202).json({ success: true, status: 'processing' });
  }),
);

export { router as transcriptionRoutes };
