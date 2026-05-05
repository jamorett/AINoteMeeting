// ======================================
// Billing Routes (RevenueCat Webhooks)
// ======================================
import { Router } from 'express';
import { db } from '../../db/connection.js';
import { organizations } from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';
import { logger } from '../../core/logger.js';
import { asyncHandler } from '../../core/middleware.js';

const router = Router();

// POST /billing/webhook
router.post(
  '/webhook',
  asyncHandler(async (req, res) => {
    // Basic verification: in production, you should verify the RevenueCat Authorization header
    const event = req.body?.event;
    if (!event) {
      res.status(400).json({ error: 'Missing event payload' });
      return;
    }

    const { type, app_user_id } = event;

    if (!app_user_id) {
      res.status(400).json({ error: 'Missing app_user_id' });
      return;
    }

    try {
      if (type === 'INITIAL_PURCHASE' || type === 'RENEWAL' || type === 'UNCANCELLATION') {
        // Upgrade to Pro
        await db.update(organizations)
          .set({ planTier: 'pro' })
          .where(eq(organizations.id, app_user_id));
        logger.info({ orgId: app_user_id, type }, 'Organization upgraded to Pro via RevenueCat');
      } else if (type === 'CANCELLATION' || type === 'EXPIRATION') {
        // Downgrade to Free
        await db.update(organizations)
          .set({ planTier: 'free' })
          .where(eq(organizations.id, app_user_id));
        logger.info({ orgId: app_user_id, type }, 'Organization downgraded to Free via RevenueCat');
      }

      res.status(200).json({ success: true });
    } catch (error) {
      logger.error({ error, app_user_id }, 'Failed to process RevenueCat webhook');
      res.status(500).json({ error: 'Internal server error' });
    }
  })
);

export { router as billingRoutes };
