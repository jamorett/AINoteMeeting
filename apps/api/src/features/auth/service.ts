// ======================================
// Auth Service
// ======================================
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { db } from '../../db/connection.js';
import { users, organizations, orgMemberships } from '../../db/schema/index.js';
import { config } from '../../config/env.js';
import { UnauthorizedError, ConflictError, NotFoundError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

export interface TokenPayload {
  userId: string;
  orgId: string;
  email: string;
  role: string;
}

function generateAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, config.JWT_SECRET, { expiresIn: config.JWT_EXPIRES_IN as any });
}

function generateRefreshToken(payload: TokenPayload): string {
  return jwt.sign(payload, config.JWT_REFRESH_SECRET, { expiresIn: config.JWT_REFRESH_EXPIRES_IN as any });
}

export function verifyAccessToken(token: string): TokenPayload {
  try {
    return jwt.verify(token, config.JWT_SECRET) as TokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }
}

export function verifyRefreshToken(token: string): TokenPayload {
  try {
    return jwt.verify(token, config.JWT_REFRESH_SECRET) as TokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function register(data: {
  email: string;
  password: string;
  fullName: string;
  orgName: string;
}) {
  // Check if email exists
  const existing = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
  if (existing.length > 0) {
    throw new ConflictError('Email already registered');
  }

  const passwordHash = await bcrypt.hash(data.password, 12);
  const slug = slugify(data.orgName) + '-' + Date.now().toString(36);

  // Create org
  const [org] = await db
    .insert(organizations)
    .values({
      name: data.orgName,
      slug,
    })
    .returning();

  // Create user
  const [user] = await db
    .insert(users)
    .values({
      orgId: org.id,
      fullName: data.fullName,
      email: data.email,
      passwordHash,
      role: 'owner',
    })
    .returning();

  // Create membership
  await db.insert(orgMemberships).values({
    orgId: org.id,
    userId: user.id,
    orgRole: 'owner',
  });

  const payload: TokenPayload = {
    userId: user.id,
    orgId: org.id,
    email: user.email,
    role: user.role,
  };

  logger.info({ userId: user.id, orgId: org.id }, 'User registered');

  return {
    user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
    organization: { id: org.id, name: org.name, slug: org.slug },
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
  };
}

export async function login(email: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || !user.passwordHash) {
    throw new UnauthorizedError('Invalid credentials');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid credentials');
  }

  const payload: TokenPayload = {
    userId: user.id,
    orgId: user.orgId,
    email: user.email,
    role: user.role,
  };

  logger.info({ userId: user.id }, 'User logged in');

  return {
    user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
  };
}

export async function refreshTokens(refreshToken: string) {
  const decoded = verifyRefreshToken(refreshToken);

  const [user] = await db.select().from(users).where(eq(users.id, decoded.userId)).limit(1);
  if (!user) {
    throw new NotFoundError('User');
  }

  const payload: TokenPayload = {
    userId: user.id,
    orgId: user.orgId,
    email: user.email,
    role: user.role,
  };

  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
  };
}
