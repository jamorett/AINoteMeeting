// ======================================
// Audio Upload Routes
// ======================================
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as audioService from './service.js';
import * as meetingService from '../meetings/service.js';
import { db } from '../../db/connection.js';
import { organizations, meetings } from '../../db/schema/index.js';
import { eq, count } from 'drizzle-orm';
import { config } from '../../config/env.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.MAX_AUDIO_FILE_SIZE_MB * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/m4a', 'audio/x-m4a', 'audio/webm', 'audio/ogg'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported audio format: ${file.mimetype}`));
    }
  },
});

// POST /meetings/:meetingId/audio
router.post(
  '/:meetingId/audio',
  requireAuth,
  upload.single('audio'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ success: false, error: 'No audio file provided' });
      return;
    }

    const asset = await audioService.uploadAudio(
      String(req.params.meetingId),
      req.auth!.orgId,
      {
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
      },
    );

    res.status(201).json({ success: true, data: asset });
  }),
);

// POST /meetings/upload (One-step meeting creation & audio upload for past meetings)
router.post(
  '/upload',
  requireAuth,
  upload.single('audio'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ success: false, error: 'No audio file provided' });
      return;
    }

    const orgId = req.auth!.orgId;

    /* 
    const [org] = await db.select({ planTier: organizations.planTier })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);

    if (org?.planTier === 'free') {
      const [{ count: meetingCount }] = await db.select({ count: count() })
        .from(meetings)
        .where(eq(meetings.orgId, orgId));

      if (meetingCount >= 2) {
        res.status(402).json({ error: 'Payment Required. Upgrade to Pro to upload unlimited meetings.' });
        return;
      }
    }
    */

    // Create the meeting
    const title = req.body.title || req.file.originalname || 'Uploaded Meeting';
    const meeting = await meetingService.createMeeting({
      title,
      orgId,
      createdByUserId: req.auth!.userId,
      channel: 'virtual',
    });

    // Upload the audio
    const asset = await audioService.uploadAudio(
      meeting.id,
      orgId,
      {
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
      },
    );

    res.status(201).json({ success: true, data: { meeting, asset } });
  }),
);

export { router as audioRoutes };
