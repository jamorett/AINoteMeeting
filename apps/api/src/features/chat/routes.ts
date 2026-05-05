// ======================================
// Chat Routes
// ======================================
import { Router } from 'express';
import { z } from 'zod';
import { validate, asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as chatService from './service.js';
import { db } from '../../db/connection.js';
import { organizations } from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';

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
    /* 
    const [org] = await db.select({ planTier: organizations.planTier })
      .from(organizations)
      .where(eq(organizations.id, req.auth!.orgId))
      .limit(1);

    if (org?.planTier === 'free') {
      res.status(402).json({ error: 'Payment Required. Upgrade to Pro to unlock Organizational Brain (Org-Wide Chat).' });
      return;
    }
    */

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

// GET /chat-examples — Get dynamic example questions
router.get(
  '/chat-examples',
  requireAuth,
  asyncHandler(async (req, res) => {
    const examples = await chatService.getDynamicExamples(req.auth!.orgId);
    res.json({ success: true, data: examples });
  }),
);

export { router as chatRoutes };
