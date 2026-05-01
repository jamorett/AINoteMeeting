// ======================================
// Audio Upload Routes
// ======================================
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as audioService from './service.js';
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

export { router as audioRoutes };
