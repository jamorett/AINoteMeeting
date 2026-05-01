// ======================================
// Folder Routes
// ======================================
import { Router } from 'express';
import { z } from 'zod';
import { validate, asyncHandler } from '../../core/middleware.js';
import { requireAuth } from '../auth/middleware.js';
import * as FolderService from './service.js';

const router = Router();

const createFolderSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
});

// POST /folders
router.post(
  '/',
  requireAuth,
  validate(createFolderSchema),
  asyncHandler(async (req, res) => {
    const { name, description } = req.body;
    const folder = await FolderService.createFolder(req.auth!.orgId, name, description);
    res.status(201).json({ success: true, data: folder });
  }),
);

// GET /folders
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const folders = await FolderService.listFolders(req.auth!.orgId);
    res.json({ success: true, data: folders });
  }),
);

// DELETE /folders/:id
router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await FolderService.deleteFolder(String(req.params.id), req.auth!.orgId);
    res.status(204).send();
  }),
);

export { router as folderRoutes };
