// ======================================
// Chat Routes
// ======================================
import { Router } from 'express';
import { z } from 'zod';
import { validate, asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as chatService from './service.js';

const router = Router();

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  threadId: z.string().uuid().optional(),
});

// POST /meetings/:meetingId/chat — Chat scoped to a meeting
router.post(
  '/meetings/:meetingId/chat',
  requireAuth,
  validate(chatSchema),
  asyncHandler(async (req, res) => {
    const result = await chatService.chat({
      orgId: req.auth!.orgId,
      userId: req.auth!.userId,
      meetingId: String(req.params.meetingId),
      message: req.body.message,
      threadId: req.body.threadId,
    });
    res.json({ success: true, data: result });
  }),
);

// GET /meetings/:meetingId/chat — Get chat threads for a meeting
router.get(
  '/meetings/:meetingId/chat',
  requireAuth,
  asyncHandler(async (req, res) => {
    const threads = await chatService.listThreads(req.auth!.orgId, String(req.params.meetingId));
    res.json({ success: true, data: threads });
  }),
);

// POST /chat — Org-wide chat across all meetings
router.post(
  '/chat',
  requireAuth,
  validate(chatSchema),
  asyncHandler(async (req, res) => {
    const result = await chatService.chat({
      orgId: req.auth!.orgId,
      userId: req.auth!.userId,
      message: req.body.message,
      threadId: req.body.threadId,
    });
    res.json({ success: true, data: result });
  }),
);

// GET /chat — Get all org-wide chat threads
router.get(
  '/chat',
  requireAuth,
  asyncHandler(async (req, res) => {
    const threads = await chatService.listThreads(req.auth!.orgId);
    res.json({ success: true, data: threads });
  }),
);

// GET /chat/:threadId — Get a chat thread
router.get(
  '/chat/:threadId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await chatService.getThread(String(req.params.threadId), req.auth!.orgId);
    res.json({ success: true, data: result });
  }),
);

export { router as chatRoutes };
