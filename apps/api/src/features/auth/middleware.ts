// ======================================
// Auth Middleware (JWT verification)
// ======================================
import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, TokenPayload } from './service.js';
import { UnauthorizedError } from '../../core/errors.js';

// Extend Express Request with auth data
declare global {
  namespace Express {
    interface Request {
      auth?: TokenPayload;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid Authorization header');
  }

  const token = header.slice(7);
  req.auth = verifyAccessToken(token);
  next();
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    try {
      const token = header.slice(7);
      req.auth = verifyAccessToken(token);
    } catch {
      // Ignore invalid tokens for optional auth
    }
  }
  next();
}
