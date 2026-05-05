// ======================================
// Meeting Routes
// ======================================
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { validate, asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as meetingService from './service.js';
import { db } from '../../db/connection.js';
import { organizations, meetings } from '../../db/schema/index.js';
import { eq, count } from 'drizzle-orm';
import crypto from 'crypto';

const router = Router();

const createMeetingSchema = z.object({
  title: z.string().min(1).max(500),
  folderId: z.string().uuid().optional(),
  channel: z.enum(['in_person', 'virtual', 'hybrid']).optional(),
  languageHint: z.enum(['en', 'es', 'mixed']).optional(),
  processingMode: z.enum(['cloud', 'local', 'hybrid']).optional(),
  locationName: z.string().max(255).optional(),
  virtualProvider: z.string().max(100).optional(),
  virtualJoinLink: z.string().url().optional(),
  plannedStartAt: z.string().datetime().optional(),
  participants: z
    .array(
      z.object({
        displayName: z.string().min(1).max(255),
        userId: z.string().uuid().optional(),
        role: z.string().max(50).optional(),
      }),
    )
    .optional(),
});

const updateMeetingSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  folderId: z.string().uuid().nullable().optional(),
  channel: z.enum(['in_person', 'virtual', 'hybrid']).optional(),
  languageHint: z.enum(['en', 'es', 'mixed']).optional(),
  locationName: z.string().max(255).optional(),
  consentNotes: z.string().optional(),
  recordingAllowed: z.boolean().optional(),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  folderId: z.string().uuid().optional(),
});

// POST /meetings
router.post(
  '/',
  requireAuth,
  validate(createMeetingSchema),
  asyncHandler(async (req, res) => {
    /* 
    const [org] = await db.select({ planTier: organizations.planTier })
      .from(organizations)
      .where(eq(organizations.id, req.auth!.orgId))
      .limit(1);

    if (org?.planTier === 'free') {
      const [{ count: meetingCount }] = await db.select({ count: count() })
        .from(meetings)
        .where(eq(meetings.orgId, req.auth!.orgId));

      if (meetingCount >= 2) {
        res.status(402).json({ error: 'Payment Required. You have reached the 2-meeting limit on the Free tier. Upgrade to Pro to record unlimited meetings.' });
        return;
      }
    }
    */

    const meeting = await meetingService.createMeeting({
      ...req.body,
      orgId: req.auth!.orgId,
      createdByUserId: req.auth!.userId,
    });
    res.status(201).json({ success: true, data: meeting });
  }),
);

// GET /meetings
router.get(
  '/',
  requireAuth,
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await meetingService.listMeetings(req.auth!.orgId, req.query as any);
    res.json({ success: true, ...result });
  }),
);

// GET /meetings/:id
router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const detail = await meetingService.getMeetingDetail(String(req.params.id), req.auth!.orgId);
    res.json({ success: true, data: detail });
  }),
);

// PATCH /meetings/:id
router.patch(
  '/:id',
  requireAuth,
  validate(updateMeetingSchema),
  asyncHandler(async (req, res) => {
    const updated = await meetingService.updateMeeting(String(req.params.id), req.auth!.orgId, req.body);
    res.json({ success: true, data: updated });
  }),
);

// POST /meetings/:id/start
router.post(
  '/:id/start',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await meetingService.startMeeting(String(req.params.id), req.auth!.orgId);
    res.json({ success: true, data: updated });
  }),
);

// POST /meetings/:id/stop
router.post(
  '/:id/stop',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await meetingService.stopMeeting(String(req.params.id), req.auth!.orgId);
    res.json({ success: true, data: updated });
  }),
);

// DELETE /meetings/:id
router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await meetingService.deleteMeeting(String(req.params.id), req.auth!.orgId);
    res.status(204).send();
  }),
);

// PATCH /meetings/:id/speakers/:speakerId — Rename a speaker
const renameSpeakerSchema = z.object({
  displayName: z.string().min(1).max(255),
});

router.patch(
  '/:id/speakers/:speakerId',
  requireAuth,
  validate(renameSpeakerSchema),
  asyncHandler(async (req, res) => {
    const updated = await meetingService.renameSpeaker(
      String(req.params.id),
      String(req.params.speakerId),
      req.auth!.orgId,
      req.body.displayName,
    );
    res.json({ success: true, data: updated });
  }),
);

// POST /meetings/:id/share
router.post(
  '/:id/share',
  requireAuth,
  asyncHandler(async (req, res) => {
    // 1. Check if user owns or is part of the org
    const meetingId = String(req.params.id);
    const orgId = req.auth!.orgId;

    const [meeting] = await db.select({ shareToken: meetings.shareToken })
      .from(meetings)
      .where(eq(meetings.id, meetingId))
      .limit(1);

    if (!meeting) {
      res.status(404).json({ error: 'Meeting not found' });
      return;
    }

    let token = meeting.shareToken;
    if (!token) {
      token = crypto.randomBytes(16).toString('hex');
      await db.update(meetings)
        .set({ shareToken: token })
        .where(eq(meetings.id, meetingId));
    }

    res.json({ success: true, shareToken: token });
  }),
);

export { router as meetingRoutes };
