import dotenv from 'dotenv';

dotenv.config({ path: ['.env.development.local', '.env'] });

import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {
  AccessMode,
  CalendarThemeConfig,
  DayStatus,
  GlobalAppearanceConfig,
  GlobalThemeId,
  MemoryWallLayout,
  PublicCalendarDay,
  PublicCalendarResponse,
  ResourceType,
  ThemeId,
  UserProfile,
} from '../src/types/calendar.ts';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  ALLOWED_UPLOAD_MIME_SET,
  getContentTypeFromPath,
} from './images.ts';
import { ensureSupabaseSchemaMigrated } from './migrate.ts';
import {
  checkRateLimit,
  signToken,
  verifyBackgroundMediaSignature,
  verifyMediaSignature,
  verifyMediaVariantSignature,
  verifyMemoryWallBgMediaSignature,
  verifyMemoryWallEntryMediaSignature,
  verifyToken,
  type BackgroundMediaVariant,
  type TokenPayload,
} from './security.ts';
import { isSupabaseBackendConfigured, repository, resolveSafeUploadPath } from './store.ts';
import { getTodayInTimezone, isDateUnlocked, isTodayInTimezone } from './timezone.ts';
import { buildDefaultThemeConfig } from '../src/lib/themes.ts';

interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isAllowedMime = ALLOWED_UPLOAD_MIME_SET.has(mime);
    const isOctetWithAllowedExt =
      (!mime || mime === 'application/octet-stream') && ALLOWED_UPLOAD_EXTENSIONS.has(ext);
    if (!isAllowedMime && !isOctetWithAllowedExt) {
      cb(
        new Error(
          'Unsupported file format. Supported formats: JPG, PNG, WEBP, HEIC, HEIF, AVIF, GIF, BMP, TIFF.'
        )
      );
      return;
    }
    cb(null, true);
  },
});

function handleUploadError(uploadErr: unknown, res: Response): void {
  if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'File size exceeds the 20 MB maximum upload limit.' });
    return;
  }
  const msg = uploadErr instanceof Error ? uploadErr.message : 'Invalid file upload.';
  res.status(400).json({ error: msg });
}

const AUTH_COOKIE_NAME = 'lm_admin_session';
const FAMILY_COOKIE_NAME = 'lm_family_session';

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = req.headers['x-forwarded-proto'];
  const protoStr = Array.isArray(xfProto) ? xfProto[0] : xfProto;
  if (req.secure || (protoStr && protoStr.split(',')[0].trim().toLowerCase() === 'https')) {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('https://')) {
    return true;
  }
  if ((process.env.APP_URL || '').startsWith('https://')) {
    return true;
  }
  return false;
}

function cookieOptions(req: Request, maxAgeMs: number) {
  const isHttps = isHttpsRequest(req);
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    partitioned: isHttps,
    maxAge: maxAgeMs,
    path: '/',
  };
}

function clearCookieHelper(req: Request, res: Response, name: string): void {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(name, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
  });
}

function extractAuthTokenCandidates(req: Request): {
  tokens: string[];
  hasAuthCookie: boolean;
} {
  const tokens: string[] = [];
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) tokens.push(bearer);
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  const cookieToken = cookies?.[AUTH_COOKIE_NAME]?.trim() || '';
  if (cookieToken && !tokens.includes(cookieToken)) {
    tokens.push(cookieToken);
  }
  return { tokens, hasAuthCookie: Boolean(cookieToken) };
}

function extractFamilyToken(req: Request): string | null {
  const headerToken = req.headers['x-family-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies && cookies[FAMILY_COOKIE_NAME]) {
    return cookies[FAMILY_COOKIE_NAME];
  }
  return null;
}

function getRequestedCalendarId(req: Request): string | undefined {
  const fromQuery = typeof req.query.calendarId === 'string' ? req.query.calendarId.trim() : '';
  if (fromQuery) return fromQuery;
  const fromHeader = req.headers['x-calendar-id'];
  if (typeof fromHeader === 'string' && fromHeader.trim()) return fromHeader.trim();
  const bodyCalId =
    req.body && typeof (req.body as { calendarId?: unknown }).calendarId === 'string'
      ? ((req.body as { calendarId?: string }).calendarId || '').trim()
      : '';
  return bodyCalId || undefined;
}

function getRequestedMemoryWallId(req: Request): string | undefined {
  const fromQuery =
    typeof req.query.memoryWallId === 'string' ? req.query.memoryWallId.trim() : '';
  if (fromQuery) return fromQuery;
  const fromHeader = req.headers['x-memory-wall-id'];
  if (typeof fromHeader === 'string' && fromHeader.trim()) return fromHeader.trim();
  const bodyWallId =
    req.body && typeof (req.body as { memoryWallId?: unknown }).memoryWallId === 'string'
      ? ((req.body as { memoryWallId?: string }).memoryWallId || '').trim()
      : '';
  return bodyWallId || undefined;
}

async function resolveAuthenticatedUser(req: Request): Promise<UserProfile | null> {
  const { tokens } = extractAuthTokenCandidates(req);
  if (tokens.length === 0) return null;

  let lastDbError: Error | null = null;

  for (const token of tokens) {
    const localPayload = verifyToken(token);
    if (
      localPayload &&
      ['admin', 'parent', 'editor', 'family_member'].includes(localPayload.role)
    ) {
      try {
        const profile = await repository.getUserProfile(localPayload.sub);
        if (profile) return profile;
      } catch (err) {
        lastDbError = err as Error;
      }
      continue;
    }

    if (isSupabaseBackendConfigured()) {
      try {
        const sbUser = await repository.verifySupabaseUserToken(token);
        if (sbUser) return sbUser;
      } catch (err) {
        lastDbError = err as Error;
      }
    }
  }

  if (lastDbError) {
    throw lastDbError;
  }

  return null;
}

async function resolveValidFamilySession(
  req: Request,
  res: Response,
  resourceId: string,
  resourceType: ResourceType = 'calendar'
): Promise<{ valid: boolean; reason?: string; payload?: TokenPayload }> {
  const rawToken = extractFamilyToken(req);
  if (!rawToken) return { valid: false };

  const payload = verifyToken(rawToken);
  if (!payload || (payload.role !== 'family' && payload.role !== 'family_member')) {
    clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
    return { valid: false, reason: 'invalid' };
  }

  // Enforce strict per-resource scope: an invitation or passphrase token only unlocks its own resource
  if (resourceType === 'memory_wall') {
    if (!payload.memoryWallId || payload.memoryWallId !== resourceId) {
      return { valid: false, reason: 'invalid_resource' };
    }
  } else {
    if (payload.memoryWallId && !payload.calendarId) {
      return { valid: false, reason: 'invalid_calendar' };
    }
    if (!payload.calendarId || payload.calendarId !== resourceId) {
      return { valid: false, reason: 'invalid_calendar' };
    }
    if (payload.sub === 'family-passphrase') {
      try {
        const calSettings = await repository.getCalendarSettings(resourceId);
        if (calSettings.access_mode !== 'password') {
          clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
          return { valid: false, reason: 'revoked' };
        }
      } catch {
        clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
        return { valid: false, reason: 'invalid_calendar' };
      }
    }
  }

  // Verify live revocation & expiration in DB on every request
  if (payload.invitationId || payload.memberId) {
    const stillActive = await repository.verifyActiveInviteSession(
      resourceId,
      payload.invitationId,
      payload.memberId,
      resourceType
    );
    if (!stillActive) {
      clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
      return { valid: false, reason: 'revoked' };
    }
  }

  return { valid: true, payload };
}

async function requireAuthenticated(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

async function requireStudioRead(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  let user: UserProfile | null = null;
  try {
    user = await resolveAuthenticatedUser(req);
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Unauthorized. Please sign in.' });
    return;
  }

  try {
    const calendarId = getRequestedCalendarId(req);
    if (calendarId) {
      const canAccess = await repository.canEditCalendarContent(calendarId, user);
      if (!canAccess) {
        res.status(403).json({ error: 'Forbidden: you do not have edit access to this calendar studio.' });
        return;
      }
    }
    req.authUser = user;
    next();
  } catch (err) {
    const msg = (err as Error).message || '';
    if (msg === 'Calendar not found.') {
      res.status(404).json({ error: msg });
      return;
    }
    res.status(500).json({ error: 'Unable to verify calendar workspace access.' });
  }
}

async function requireAdminOnly(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  let user: UserProfile | null = null;
  try {
    user = await resolveAuthenticatedUser(req);
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Unauthorized. Please sign in.' });
    return;
  }

  try {
    const memoryWallId = getRequestedMemoryWallId(req);
    if (memoryWallId && req.path.includes('/invitations')) {
      const isWallOwner = await repository.isMemoryWallOwner(memoryWallId, user);
      if (!isWallOwner) {
        res.status(403).json({
          error: 'Forbidden: only Memory Wall owners or administrators can manage invitations.',
        });
        return;
      }
      req.authUser = user;
      next();
      return;
    }

    const requestedCalId = getRequestedCalendarId(req);
    const calId = await repository.resolveAccessibleCalendarIdForUser(user, requestedCalId);
    if (!calId) {
      res.status(404).json({ error: 'Calendar not found.' });
      return;
    }

    const isOwner = await repository.isCalendarOwner(calId, user);
    if (!isOwner) {
      res.status(403).json({
        error: 'Forbidden: only calendar owners or administrators can perform this action.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    const msg = (err as Error).message || '';
    if (msg === 'Calendar not found.' || msg === 'Memory Wall not found.') {
      res.status(404).json({ error: msg });
      return;
    }
    res.status(500).json({ error: 'Unable to verify ownership permissions.' });
  }
}

async function requireContentEditor(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  let user: UserProfile | null = null;
  try {
    user = await resolveAuthenticatedUser(req);
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Unauthorized. Please sign in.' });
    return;
  }

  try {
    const calId = await repository.resolveAccessibleCalendarIdForUser(
      user,
      getRequestedCalendarId(req)
    );
    if (!calId) {
      res.status(404).json({ error: 'Calendar not found.' });
      return;
    }
    const settings = await repository.getCalendarSettings(calId);
    const allowed = await repository.canEditCalendarContent(settings.id, user);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: you do not have edit access to this calendar.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    const msg = (err as Error).message || '';
    if (msg === 'Calendar not found.') {
      res.status(404).json({ error: msg });
      return;
    }
    res.status(500).json({ error: 'Unable to verify calendar edit access.' });
  }
}

async function requireThemeCustomizer(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  let user: UserProfile | null = null;
  try {
    user = await resolveAuthenticatedUser(req);
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Unauthorized. Please sign in.' });
    return;
  }

  try {
    const calId = await repository.resolveAccessibleCalendarIdForUser(
      user,
      getRequestedCalendarId(req)
    );
    if (!calId) {
      res.status(404).json({ error: 'Calendar not found.' });
      return;
    }
    const settings = await repository.getCalendarSettings(calId);
    const allowed = await repository.canCustomizeCalendar(settings.id, user);
    if (!allowed) {
      res.status(403).json({
        error: 'Forbidden: you do not have permission to customize this calendar theme.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    const msg = (err as Error).message || '';
    if (msg === 'Calendar not found.') {
      res.status(404).json({ error: msg });
      return;
    }
    res.status(500).json({ error: 'Unable to verify theme customization access.' });
  }
}

async function requirePlatformAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    if (user.role !== 'admin') {
      res.status(403).json({
        error: 'Forbidden: only authorized platform administrators can manage Global Appearance & Brand Studio.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

let migrationOncePromise: Promise<void> | null = null;
function runMigrationOnce(): Promise<void> {
  if (!migrationOncePromise) {
    migrationOncePromise = ensureSupabaseSchemaMigrated().catch((err) => {
      migrationOncePromise = null;
      throw err;
    });
  }
  return migrationOncePromise;
}

export async function createApiApp(): Promise<Express> {
  // Start schema check/migration in background so port binding & health checks never block
  void runMigrationOnce().catch((err) => {
    console.warn('Background schema migration skipped:', (err as Error).message);
  });

  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // CSRF defense on mutating API routes
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
      const rawOrigin = req.headers.origin;
      const rawHost = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
      const expectedHost = rawHost.split(',')[0].trim().toLowerCase();
      let originMatchesHost = false;
      if (typeof rawOrigin === 'string' && expectedHost) {
        try {
          originMatchesHost = new URL(rawOrigin).host.toLowerCase() === expectedHost;
        } catch {
          originMatchesHost = false;
        }
      }
      if (!hasCustomHeader && !originMatchesHost) {
        res.status(403).json({ error: 'Forbidden: missing request verification header.' });
        return;
      }
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // Health Check & Runtime Public Supabase Config (Instant response)
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: isSupabaseBackendConfigured() ? 'supabase' : 'local',
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/config/public', (_req, res) => {
    const projectRef = (process.env.ADVENT_SUPABASE_PROJECT_REF || '').trim();
    const supabaseUrl = (
      process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL ||
      process.env.ADVENT_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      (projectRef ? `https://${projectRef}.supabase.co` : '')
    ).trim();
    const supabaseAnonKey = (
      process.env.NEXT_PUBLIC_ADVENT_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_ADVENT_SUPABASE_PUBLISHABLE_KEY ||
      process.env.ADVENT_SUPABASE_PUBLISHABLE_KEY ||
      process.env.ADVENT_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();
    res.json({ supabaseUrl, supabaseAnonKey });
  });

  // Enforce strict no-cache privacy headers and wait for migration check if still in progress
  app.use('/api', (req, res, next) => {
    if (req.path !== '/health' && req.path !== '/config/public') {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Vary', 'Cookie, Authorization');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    runMigrationOnce()
      .then(() => next())
      .catch(() => next());
  });

  // ---------------------------------------------------------------------------
  // Authentication & Registration Routes
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', async (req, res) => {
    try {
      const { hasAuthCookie } = extractAuthTokenCandidates(req);
      let authError: string | undefined;
      let user: UserProfile | null = null;

      const state = await repository.getAdminAuthState();

      try {
        user = await resolveAuthenticatedUser(req);
      } catch (err) {
        authError = (err as Error).message || 'Failed to verify session against user profiles.';
      }

      const requestedCalId = getRequestedCalendarId(req);
      let hasFamilyAccess = false;
      if (user) {
        if (user.role === 'admin' || user.role === 'parent') {
          hasFamilyAccess = true;
        } else if (requestedCalId) {
          try {
            hasFamilyAccess =
              (await repository.canEditCalendarContent(requestedCalId, user)) ||
              (await repository.hasActiveMemberAccess(requestedCalId, user.id));
          } catch {
            hasFamilyAccess = false;
          }
        } else {
          const userCals = await repository.listUserCalendars(user);
          hasFamilyAccess = userCals.length > 0;
        }
      }
      if (!hasFamilyAccess) {
        const rawFamToken = extractFamilyToken(req);
        const parsedFam = rawFamToken ? verifyToken(rawFamToken) : null;
        const scopedCalId = requestedCalId || parsedFam?.calendarId;
        if (scopedCalId) {
          const fam = await resolveValidFamilySession(req, res, scopedCalId);
          hasFamilyAccess = fam.valid;
        }
      }

      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.json({
        authenticated: Boolean(user),
        hasAuthCookie,
        hasFamilyAccess,
        needsSetup: state.needsSetup,
        supabaseConfigured: state.supabaseConfigured,
        user,
        ...(authError ? { authError } : {}),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/session', async (req, res) => {
    try {
      const { accessToken, rememberMe } = (req.body || {}) as {
        accessToken?: string;
        rememberMe?: boolean;
      };
      const bearerHeader = req.headers.authorization;
      const bearerToken =
        bearerHeader && bearerHeader.startsWith('Bearer ')
          ? bearerHeader.slice(7).trim()
          : '';
      const candidateToken = (accessToken || bearerToken || '').trim();

      if (!candidateToken) {
        res.status(400).json({ error: 'Access token is required to establish session.' });
        return;
      }

      let user: UserProfile | null = null;
      const localPayload = verifyToken(candidateToken);
      if (
        localPayload &&
        ['admin', 'parent', 'editor', 'family_member'].includes(localPayload.role)
      ) {
        user = await repository.getUserProfile(localPayload.sub);
      } else if (isSupabaseBackendConfigured()) {
        user = await repository.verifySupabaseUserToken(candidateToken);
      }

      if (!user) {
        res.status(401).json({ error: 'Session token could not be verified. Please sign in again.' });
        return;
      }

      const ttlSeconds = rememberMe === false ? 60 * 60 * 24 * 7 : 60 * 60 * 24 * 30;
      const sessionToken = signToken(
        {
          sub: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
        ttlSeconds
      );
      res.cookie(AUTH_COOKIE_NAME, sessionToken, cookieOptions(req, ttlSeconds * 1000));
      res.json({ token: sessionToken, user });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    const limit = checkRateLimit(`setup:${getClientIp(req)}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
      return;
    }
    try {
      const { email, password, fullName } = req.body as {
        email?: string;
        password?: string;
        fullName?: string;
      };
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      const admin = await repository.claimInitialAdmin(email, password, fullName);
      const token = signToken({
        sub: admin.id,
        email: admin.email,
        fullName: admin.full_name,
        role: 'admin',
      });
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, 1000 * 60 * 60 * 24 * 7));
      res.status(201).json({ token, user: admin });
    } catch (err) {
      res.status(403).json({ error: (err as Error).message });
    }
  });

  // Public Registration: strictly creates 'family_member' role, never 'admin'
  app.post('/api/auth/signup', async (req, res) => {
    const limit = checkRateLimit(`signup:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-up attempts. Please try again later.' });
      return;
    }

    try {
      const { fullName, email, password, acceptedTerms, inviteToken, deferInviteAccept } =
        req.body as {
          fullName?: string;
          email?: string;
          password?: string;
          acceptedTerms?: boolean;
          inviteToken?: string;
          deferInviteAccept?: boolean;
        };

      if (!fullName || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Please enter your full name.' });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      if (!acceptedTerms) {
        res.status(400).json({ error: 'Please accept the terms and privacy policy to continue.' });
        return;
      }

      const result = await repository.registerFamilyAccount({
        fullName,
        email,
        password,
        inviteToken,
        deferInviteAccept: Boolean(deferInviteAccept),
      });

      if (result.requiresEmailVerification) {
        res.status(201).json({
          user: result.user,
          requiresEmailVerification: true,
          linkedToCalendar: result.linkedToCalendar,
          token: null,
        });
        return;
      }

      const token = signToken({
        sub: result.user.id,
        email: result.user.email,
        fullName: result.user.full_name,
        role: 'family_member',
      });
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, 1000 * 60 * 60 * 24 * 7));
      res.status(201).json({
        token,
        user: result.user,
        requiresEmailVerification: false,
        linkedToCalendar: result.linkedToCalendar,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const limit = checkRateLimit(`login:${getClientIp(req)}`, 20, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }

    try {
      const { email, password, rememberMe } = req.body as {
        email?: string;
        password?: string;
        rememberMe?: boolean;
      };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const user = await repository.verifyUserLogin(email, password);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const ttlSeconds = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24 * 7;
      const token = signToken(
        {
          sub: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
        ttlSeconds
      );
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, ttlSeconds * 1000));
      res.json({ token, user });
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearCookieHelper(req, res, AUTH_COOKIE_NAME);
    res.json({ ok: true });
  });

  app.post('/api/auth/reset-password', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (!currentPassword || !newPassword || newPassword.length < 8) {
        res.status(400).json({ error: 'Provide current password and a new password (min 8 chars).' });
        return;
      }
      await repository.updateUserPassword(req.authUser!.id, currentPassword, newPassword);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Account Settings Routes (Any authenticated user)
  // ---------------------------------------------------------------------------
  app.get('/api/account', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const requestedCalId = getRequestedCalendarId(req);
      const accessibleCalId = await repository.resolveAccessibleCalendarIdForUser(
        req.authUser!,
        requestedCalId
      );
      let settings: CalendarSettings | null = null;
      let hasMemberAccess = false;
      if (accessibleCalId) {
        settings = await repository.getCalendarSettings(accessibleCalId);
        hasMemberAccess =
          req.authUser!.role === 'admin' ||
          req.authUser!.role === 'parent' ||
          (await repository.canEditCalendarContent(settings.id, req.authUser!)) ||
          (await repository.hasActiveMemberAccess(settings.id, req.authUser!.id));
      }
      res.json({
        user: req.authUser,
        hasCalendarAccess: hasMemberAccess,
        calendarTitle: settings ? settings.calendar_title : '24 Little Moments',
        sessionInfo: {
          cookieProtected: true,
          csrfProtected: true,
          timezone: settings ? settings.timezone : 'UTC',
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/account', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { full_name, email } = req.body as { full_name?: string; email?: string };
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      const updated = await repository.updateUserProfile(req.authUser!.id, {
        full_name,
        email,
      });
      const token = signToken({
        sub: updated.id,
        email: updated.email,
        fullName: updated.full_name,
        role: updated.role,
      });
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, 1000 * 60 * 60 * 24 * 7));
      res.json({ user: updated, token });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Private Family Invitation & Access Gate Routes (Rate-limited)
  // ---------------------------------------------------------------------------
  app.get('/api/invite/:token', async (req, res) => {
    const limit = checkRateLimit(`invite-preview:${getClientIp(req)}`, 30, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many invitation checks. Please wait a moment.' });
      return;
    }

    try {
      const preview = await repository.previewInvitation(req.params.token || '');
      res.setHeader('Cache-Control', 'no-store');
      res.json(preview);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/invite/:token/accept', async (req, res) => {
    const limit = checkRateLimit(`invite-accept:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many invitation attempts. Please wait a moment.' });
      return;
    }

    try {
      const authUser = await resolveAuthenticatedUser(req);
      if (!authUser) {
        res.status(401).json({
          error: 'Please sign in or create a family account to accept this invitation.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }

      const body = (req.body || {}) as { displayName?: unknown };
      const displayName =
        typeof body.displayName === 'string' ? body.displayName : '';

      const accepted = await repository.acceptInvitation(
        req.params.token || '',
        authUser,
        displayName
      );
      const familyToken = signToken(
        {
          sub: accepted.memberId,
          role: 'family_member',
          fullName: accepted.invitedName,
          calendarId: accepted.calendarId ?? undefined,
          memoryWallId: accepted.memoryWallId ?? undefined,
          invitationId: accepted.invitationId,
          memberId: accepted.memberId,
        },
        60 * 60 * 24 * 14
      );
      res.cookie(FAMILY_COOKIE_NAME, familyToken, cookieOptions(req, 1000 * 60 * 60 * 24 * 14));
      res.json({
        ok: true,
        token: familyToken,
        resourceType: accepted.resourceType,
        calendarId: accepted.calendarId,
        memoryWallId: accepted.memoryWallId,
        invitedName: accepted.invitedName,
        invitedRole: accepted.invitedRole,
      });
    } catch (err) {
      const msg = (err as Error).message || 'Unable to accept invitation.';
      const lower = msg.toLowerCase();
      const status = lower.includes('revoked')
        ? 403
        : lower.includes('expired')
        ? 410
        : lower.includes('maximum number of uses')
        ? 409
        : lower.includes('invalid')
        ? 404
        : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/family/verify-invite', async (req, res) => {
    const limit = checkRateLimit(`invite-accept:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many invitation attempts. Please wait a moment.' });
      return;
    }

    try {
      const { inviteToken, displayName } = (req.body || {}) as {
        inviteToken?: string;
        displayName?: unknown;
      };
      if (!inviteToken) {
        res.status(400).json({ error: 'Invitation token is missing.' });
        return;
      }
      const authUser = await resolveAuthenticatedUser(req);
      if (!authUser) {
        res.status(401).json({
          error: 'Please sign in or create a family account to accept this invitation.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }
      const cleanDisplayName = typeof displayName === 'string' ? displayName : '';
      const accepted = await repository.acceptInvitation(
        inviteToken,
        authUser,
        cleanDisplayName
      );
      const familyToken = signToken(
        {
          sub: accepted.memberId,
          role: 'family_member',
          fullName: accepted.invitedName,
          calendarId: accepted.calendarId ?? undefined,
          memoryWallId: accepted.memoryWallId ?? undefined,
          invitationId: accepted.invitationId,
          memberId: accepted.memberId,
        },
        60 * 60 * 24 * 14
      );
      res.cookie(FAMILY_COOKIE_NAME, familyToken, cookieOptions(req, 1000 * 60 * 60 * 24 * 14));
      res.json({
        token: familyToken,
        resourceType: accepted.resourceType,
        calendarId: accepted.calendarId,
        memoryWallId: accepted.memoryWallId,
        invitedName: accepted.invitedName,
        invitedRole: accepted.invitedRole,
      });
    } catch (err) {
      const msg = (err as Error).message || 'Unable to accept invitation.';
      const lower = msg.toLowerCase();
      const status = lower.includes('revoked')
        ? 403
        : lower.includes('expired')
        ? 410
        : lower.includes('maximum number of uses')
        ? 409
        : lower.includes('invalid')
        ? 404
        : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/family/unlock', async (req, res) => {
    const limit = checkRateLimit(`family-unlock:${getClientIp(req)}`, 20, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many passphrase attempts. Please wait a moment.' });
      return;
    }

    try {
      const { password, calendarId } = req.body as { password?: string; calendarId?: string };
      if (!password) {
        res.status(400).json({ error: 'Please enter the family passphrase.' });
        return;
      }
      if (!calendarId || !calendarId.trim()) {
        res.status(400).json({ error: 'Calendar identifier is required to unlock.' });
        return;
      }
      const result = await repository.verifyFamilyPassword(password, calendarId.trim());
      if (!result.valid) {
        res.status(401).json({ error: 'Incorrect family passphrase.' });
        return;
      }
      const familyToken = signToken(
        { sub: 'family-passphrase', role: 'family', calendarId: result.calendarId },
        60 * 60 * 24 * 14
      );
      res.cookie(FAMILY_COOKIE_NAME, familyToken, cookieOptions(req, 1000 * 60 * 60 * 24 * 14));
      res.json({ token: familyToken, calendarId: result.calendarId });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Calendar not found.' ? 404 : 500).json({ error: msg });
    }
  });

  app.post('/api/family/leave', (req, res) => {
    clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Personal Workspace, Multi-Calendar Lifecycle & Ownership Transfer Routes
  // ---------------------------------------------------------------------------
  app.get('/api/workspace', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const overview = await repository.getWorkspaceOverview(req.authUser!);
      res.setHeader('Cache-Control', 'no-store');
      res.json(overview);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/calendars', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const calendars = await repository.listUserCalendars(req.authUser!);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ calendars });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/calendars', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        calendar_title?: string;
        baby_name?: string;
        description?: string;
        calendar_year?: number;
        start_date?: string;
        end_date?: string;
        timezone?: string;
        total_days?: number;
        hero_title?: string;
        hero_subtitle?: string;
        theme_id?: ThemeId;
      };
      if (!body.calendar_title || body.calendar_title.trim().length < 2) {
        res.status(400).json({ error: 'Calendar title must be at least 2 characters.' });
        return;
      }
      const result = await repository.createCalendar(
        {
          calendar_title: body.calendar_title.trim(),
          baby_name: body.baby_name?.trim(),
          description: body.description?.trim(),
          calendar_year: body.calendar_year,
          start_date: body.start_date,
          end_date: body.end_date,
          timezone: body.timezone,
          total_days: body.total_days,
          hero_title: body.hero_title?.trim(),
          hero_subtitle: body.hero_subtitle?.trim(),
          theme_id: body.theme_id,
        },
        req.authUser!
      );
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/calendars/:id', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = req.params.id;
      const isOwner = await repository.isCalendarOwner(calId, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the calendar owner can modify lifecycle settings.' });
        return;
      }
      const body = req.body as {
        calendar_title?: string;
        description?: string;
        is_archived?: boolean;
      };
      if (body.calendar_title !== undefined && body.calendar_title.trim().length < 2) {
        res.status(400).json({ error: 'Calendar title must be at least 2 characters.' });
        return;
      }
      const calendar = await repository.updateCalendarLifecycle(calId, body, req.authUser!.id);
      res.json({ calendar });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'Calendar not found.' ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/calendars/:id', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = req.params.id;
      const isOwner = await repository.isCalendarOwner(calId, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the calendar owner can delete this calendar.' });
        return;
      }
      await repository.deleteCalendar(calId, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'Calendar not found.' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/calendars/:id/transfer-ownership', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = req.params.id;
      const isOwner = await repository.isCalendarOwner(calId, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the calendar owner can transfer ownership.' });
        return;
      }
      const { targetIdentifier } = (req.body || {}) as { targetIdentifier?: string };
      if (!targetIdentifier || !targetIdentifier.trim()) {
        res.status(400).json({ error: 'Recipient email address or user ID is required.' });
        return;
      }
      const calendar = await repository.transferCalendarOwnership(
        calId,
        targetIdentifier,
        req.authUser!
      );
      res.json({ calendar });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Standalone Multi-Tenant Memory Walls API & Media Routes
  // ---------------------------------------------------------------------------
  app.get('/api/memory-walls', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await repository.listUserMemoryWalls(req.authUser!);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/memory-walls', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        title?: string;
        description?: string;
        theme_id?: ThemeId;
        layout_style?: MemoryWallLayout;
        access_mode?: AccessMode;
      };
      if (!body.title || body.title.trim().length < 2) {
        res.status(400).json({ error: 'Memory Wall title must be at least 2 characters.' });
        return;
      }
      if (body.layout_style && !['grid', 'masonry', 'timeline'].includes(body.layout_style)) {
        res.status(400).json({ error: 'Invalid layout style.' });
        return;
      }
      if (body.access_mode && !['public', 'password', 'invite'].includes(body.access_mode)) {
        res.status(400).json({ error: 'Invalid access mode.' });
        return;
      }
      const memoryWall = await repository.createMemoryWall(
        {
          title: body.title.trim(),
          description: body.description?.trim(),
          theme_id: body.theme_id,
          layout_style: body.layout_style,
          access_mode: body.access_mode,
        },
        req.authUser!
      );
      res.status(201).json({ memoryWall });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/memory-walls/:id', async (req, res) => {
    try {
      const wallId = req.params.id;
      const authUser = await resolveAuthenticatedUser(req);
      let hasInviteSession = false;
      if (authUser) {
        hasInviteSession = await repository.hasActiveMemoryWallMemberAccess(wallId, authUser.id);
      }
      if (!hasInviteSession) {
        const famCheck = await resolveValidFamilySession(req, res, wallId, 'memory_wall');
        hasInviteSession = famCheck.valid;
      }
      const detail = await repository.getMemoryWallDetail(wallId, authUser, hasInviteSession);
      res.setHeader('Cache-Control', 'no-store');
      res.json(detail);
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Memory Wall not found.' ? 404 : 500).json({ error: msg });
    }
  });

  app.patch('/api/memory-walls/:id', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const wallId = req.params.id;
      const perms = await repository.getMemoryWallPermissions(wallId, req.authUser!);
      if (!perms.role || perms.role === 'viewer') {
        res.status(403).json({ error: 'Forbidden: you do not have edit access to this Memory Wall.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const touchesSettings = ['title', 'description', 'access_mode', 'public_wall_enabled', 'is_archived']
        .some((k) => body[k] !== undefined);
      if (touchesSettings && perms.role !== 'owner') {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can change settings or archive status.' });
        return;
      }
      const touchesTheme = [
        'theme_id',
        'layout_style',
        'background_type',
        'background_preset_id',
        'background_color',
        'gradient_settings',
        'background_position',
        'background_overlay',
        'background_effects',
        'typography_settings',
        'tile_settings',
        'custom_design_settings',
        'use_same_background_on_mobile',
      ].some((k) => body[k] !== undefined);
      if (touchesTheme && !perms.canCustomizeTheme) {
        res.status(403).json({ error: 'Forbidden: you do not have permission to customize this Memory Wall theme.' });
        return;
      }
      if (typeof body.title === 'string' && body.title.trim().length < 2) {
        res.status(400).json({ error: 'Memory Wall title must be at least 2 characters.' });
        return;
      }

      const memoryWall = await repository.updateMemoryWall(wallId, body, req.authUser!.id);
      res.json({ memoryWall });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Memory Wall not found.' ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/memory-walls/:id', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const wallId = req.params.id;
      const isOwner = await repository.isMemoryWallOwner(wallId, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can delete this wall.' });
        return;
      }
      await repository.deleteMemoryWall(wallId);
      res.json({ ok: true });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Memory Wall not found.' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/memory-walls/:id/transfer-ownership', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const wallId = req.params.id;
      const isOwner = await repository.isMemoryWallOwner(wallId, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can transfer ownership.' });
        return;
      }
      const { targetIdentifier } = (req.body || {}) as { targetIdentifier?: string };
      if (!targetIdentifier || !targetIdentifier.trim()) {
        res.status(400).json({ error: 'Recipient email or user ID is required.' });
        return;
      }
      const memoryWall = await repository.transferMemoryWallOwnership(
        wallId,
        targetIdentifier,
        req.authUser!
      );
      res.json({ memoryWall });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/memory-walls/:id/entries', requireAuthenticated, (req: AuthenticatedRequest, res) => {
    upload.single('photo')(req, res, async (uploadErr) => {
      if (uploadErr) {
        handleUploadError(uploadErr, res);
        return;
      }
      try {
        const wallId = req.params.id;
        const perms = await repository.getMemoryWallPermissions(wallId, req.authUser!);
        if (!perms.canEditContent) {
          res.status(403).json({ error: 'Forbidden: you do not have permission to add entries to this Memory Wall.' });
          return;
        }
        const body = (req.body || {}) as {
          title?: string;
          caption?: string;
          description?: string;
          entry_date?: string;
        };
        const hasPhoto = Boolean(req.file && req.file.buffer);
        const hasText = Boolean(
          body.title?.trim() || body.caption?.trim() || body.description?.trim()
        );
        if (!hasPhoto && !hasText) {
          res.status(400).json({ error: 'Please provide a photo or write a memory note.' });
          return;
        }
        const entry = await repository.createMemoryWallEntry(
          wallId,
          req.file?.buffer || null,
          {
            title: body.title,
            caption: body.caption,
            description: body.description,
            entry_date: body.entry_date || null,
          },
          req.authUser!
        );
        res.status(201).json({ entry });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.patch('/api/memory-walls/:id/entries/:entryId', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { id, entryId } = req.params;
      const perms = await repository.getMemoryWallPermissions(id, req.authUser!);
      if (!perms.canEditContent) {
        res.status(403).json({ error: 'Forbidden: you do not have permission to edit entries on this Memory Wall.' });
        return;
      }
      const body = (req.body || {}) as {
        title?: string;
        caption?: string;
        description?: string;
        entry_date?: string | null;
      };
      const entry = await repository.updateMemoryWallEntry(id, entryId, body, req.authUser!.id);
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/memory-walls/:id/entries/:entryId', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { id, entryId } = req.params;
      const perms = await repository.getMemoryWallPermissions(id, req.authUser!);
      if (!perms.canEditContent) {
        res.status(403).json({ error: 'Forbidden: you do not have permission to delete entries from this Memory Wall.' });
        return;
      }
      await repository.deleteMemoryWallEntry(id, entryId, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/memory-walls/:id/background', requireAuthenticated, (req: AuthenticatedRequest, res) => {
    upload.single('image')(req, res, async (uploadErr) => {
      if (uploadErr) {
        handleUploadError(uploadErr, res);
        return;
      }
      try {
        const wallId = req.params.id;
        const perms = await repository.getMemoryWallPermissions(wallId, req.authUser!);
        if (!perms.canCustomizeTheme) {
          res.status(403).json({ error: 'Forbidden: you do not have permission to customize this Memory Wall background.' });
          return;
        }
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'No background image file provided' });
          return;
        }
        const deviceRaw =
          typeof req.query.device === 'string'
            ? req.query.device
            : typeof (req.body as { device?: string })?.device === 'string'
              ? (req.body as { device?: string }).device
              : 'desktop';
        const device = deviceRaw === 'mobile' ? 'mobile' : 'desktop';
        const memoryWall = await repository.uploadMemoryWallBackground(
          wallId,
          device,
          req.file.buffer,
          req.authUser!.id
        );
        res.status(201).json({ memoryWall });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.delete('/api/memory-walls/:id/background', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const wallId = req.params.id;
      const perms = await repository.getMemoryWallPermissions(wallId, req.authUser!);
      if (!perms.canCustomizeTheme) {
        res.status(403).json({ error: 'Forbidden: you do not have permission to customize this Memory Wall background.' });
        return;
      }
      const device = req.query.device === 'mobile' ? 'mobile' : 'desktop';
      const memoryWall = await repository.deleteMemoryWallBackground(wallId, device);
      res.json({ memoryWall });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/memory-walls/:id/members', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const wallId = req.params.id;
      const isOwner = await repository.isMemoryWallOwner(wallId, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can view collaborators.' });
        return;
      }
      const members = await repository.listMemoryWallMembers(wallId);
      res.json({ members });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/memory-walls/:id/members/:memberId/permissions', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { id, memberId } = req.params;
      const isOwner = await repository.isMemoryWallOwner(id, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can change collaborator permissions.' });
        return;
      }
      const body = (req.body || {}) as {
        resource_role?: 'editor' | 'viewer';
        can_upload_photos?: boolean;
        can_customize_theme?: boolean;
      };
      if (body.resource_role !== undefined && !['editor', 'viewer'].includes(body.resource_role)) {
        res.status(400).json({ error: 'Invalid collaborator role' });
        return;
      }
      await repository.updateMemoryWallMemberPermissions(id, memberId, body, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/memory-walls/:id/members/:memberId/revoke', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { id, memberId } = req.params;
      const isOwner = await repository.isMemoryWallOwner(id, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can revoke access.' });
        return;
      }
      await repository.revokeMemoryWallMemberAccess(id, memberId, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/memory-walls/:id/members/:memberId', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { id, memberId } = req.params;
      const isOwner = await repository.isMemoryWallOwner(id, req.authUser!);
      if (!isOwner) {
        res.status(403).json({ error: 'Forbidden: only the Memory Wall owner can remove collaborators.' });
        return;
      }
      await repository.removeMemoryWallMember(id, memberId, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/memory-wall/:wallId/:entryId/:variant', async (req, res) => {
    try {
      const { wallId, entryId, variant } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');
      if (variant !== 'full' && variant !== 'thumb') {
        res.status(400).send('Invalid media variant');
        return;
      }
      if (scope !== 'public' && scope !== 'admin') {
        res.status(403).send('Forbidden');
        return;
      }
      const entry = await repository.getMemoryWallEntryById(wallId, entryId);
      if (!entry) {
        res.status(404).send('Not found');
        return;
      }
      const relPath = variant === 'thumb' ? entry.thumbnail_path : entry.storage_path;
      if (!relPath) {
        res.status(404).send('Image not found');
        return;
      }
      if (!verifyMemoryWallEntryMediaSignature(wallId, entryId, variant, relPath, scope, exp, sig)) {
        res.status(403).send('Expired or invalid media signature');
        return;
      }
      const absPath = resolveSafeUploadPath(relPath);
      if (!fs.existsSync(absPath)) {
        res.status(404).send('File missing on disk');
        return;
      }
      res.setHeader('Content-Type', getContentTypeFromPath(relPath));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  app.get('/api/media/memory-wall-bg/:wallId/:variant', async (req, res) => {
    try {
      const { wallId, variant } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');
      const validVariants: BackgroundMediaVariant[] = [
        'desktop-webp',
        'desktop-fallback',
        'desktop-mobile',
        'mobile-webp',
        'mobile-fallback',
      ];
      if (!validVariants.includes(variant as BackgroundMediaVariant)) {
        res.status(400).send('Invalid background variant');
        return;
      }
      if (scope !== 'public' && scope !== 'admin') {
        res.status(403).send('Forbidden');
        return;
      }
      const relPath = await repository.getMemoryWallBgFilePath(wallId, variant as BackgroundMediaVariant);
      if (!relPath) {
        res.status(404).send('Background image not found');
        return;
      }
      if (!verifyMemoryWallBgMediaSignature(wallId, variant as BackgroundMediaVariant, relPath, scope, exp, sig)) {
        res.status(403).send('Expired or invalid signature');
        return;
      }
      const absPath = resolveSafeUploadPath(relPath);
      if (!fs.existsSync(absPath)) {
        res.status(404).send('File missing on disk');
        return;
      }
      res.setHeader('Content-Type', relPath.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  // ---------------------------------------------------------------------------
  // Private Calendar Data API (Strictly Authorized + Date-Enforced + Per-Calendar Themes)
  // ---------------------------------------------------------------------------
  const buildNeutralLockedCalendarPayload = (
    opts: {
      accessMode?: AccessMode;
      publicEnabled?: boolean;
      accessReason?: string;
      calendarId?: string;
    } = {}
  ): PublicCalendarResponse => {
    const mode: AccessMode = opts.accessMode === 'password' ? 'password' : 'invite';
    return {
      requires_access: true,
      access_mode: mode,
      public_calendar_enabled: opts.publicEnabled ?? true,
      server_today: getTodayInTimezone('UTC'),
      timezone: 'UTC',
      access_reason: opts.accessReason,
      calendar: {
        id: opts.calendarId || '',
        baby_name: '',
        calendar_title: '24 Little Moments',
        calendar_year: new Date().getFullYear(),
        start_date: '',
        end_date: '',
        timezone: 'UTC',
        total_days: 24,
        hero_title: 'Create Your Little Christmas Memories',
        hero_subtitle:
          mode === 'password'
            ? 'Enter the family passphrase to open this private Advent Calendar.'
            : 'Make every December moment special with your own personalized Advent Calendar and Memory Wall.',
        countdown_visible: false,
        music_enabled: true,
        snow_enabled: true,
      },
      theme: buildDefaultThemeConfig('elegant-christmas'),
      days: [],
    };
  };

  const handleCalendarRequest = async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Vary', 'Cookie, Authorization');
      const requestedCalendarId =
        typeof req.query.calendarId === 'string' ? req.query.calendarId.trim() : '';

      const rawFamToken = extractFamilyToken(req);
      const parsedFam = rawFamToken ? verifyToken(rawFamToken) : null;
      const authUser = await resolveAuthenticatedUser(req);

      let targetCalendarId: string | undefined =
        requestedCalendarId || (parsedFam?.calendarId ? parsedFam.calendarId : undefined);

      // NEVER fall back to the first calendar in the DB for anonymous visitors or users without an explicit/owned calendar
      if (!targetCalendarId) {
        if (authUser) {
          const userList = await repository.listUserCalendars(authUser);
          const ownOrShared = userList.find(
            (c) =>
              !c.is_archived &&
              (c.owner_user_id === authUser.id ||
                c.owner_id === authUser.id ||
                (!c.owner_user_id && !c.owner_id) ||
                authUser.role !== 'admin')
          );
          targetCalendarId = ownOrShared?.id;
        }
      }

      if (!targetCalendarId) {
        const neutralPayload = buildNeutralLockedCalendarPayload({
          accessMode: 'invite',
          publicEnabled: true,
          accessReason: authUser ? 'no_calendar' : 'platform_landing',
        });
        if (req.path === '/api/calendar') {
          res.status(401).json({
            ...neutralPayload,
            error: 'Private calendar access required. Please open your invitation link or sign in.',
          });
          return;
        }
        res.json(neutralPayload);
        return;
      }

      let settings;
      try {
        settings = await repository.getCalendarSettings(targetCalendarId);
      } catch (err) {
        const msg = (err as Error).message || '';
        if (msg === 'Calendar not found.') {
          res.status(404).json({ error: msg });
          return;
        }
        throw err;
      }

      const serverToday = getTodayInTimezone(settings.timezone);
      let hasAccess = false;
      let accessReason: string | undefined;

      if (authUser) {
        const isEditorOrOwner = await repository.canEditCalendarContent(settings.id, authUser);
        if (isEditorOrOwner) {
          hasAccess = true;
        } else {
          hasAccess = await repository.hasActiveMemberAccess(settings.id, authUser.id);
        }
      }

      if (!hasAccess) {
        const famCheck = await resolveValidFamilySession(req, res, settings.id);
        hasAccess = famCheck.valid;
        if (!famCheck.valid && famCheck.reason) {
          accessReason = famCheck.reason;
        }
      }

      const canBypassDisabled =
        authUser !== null && (await repository.canEditCalendarContent(settings.id, authUser));
      const requiresAccess = !settings.public_calendar_enabled
        ? !canBypassDisabled
        : !hasAccess;

      const effectiveAccessMode: AccessMode =
        settings.access_mode === 'password' ? 'password' : 'invite';

      if (requiresAccess) {
        const lockedPayload = buildNeutralLockedCalendarPayload({
          accessMode: effectiveAccessMode,
          publicEnabled: settings.public_calendar_enabled,
          accessReason: accessReason || (authUser ? 'unauthorized' : 'invite_required'),
          calendarId: effectiveAccessMode === 'password' ? settings.id : '',
        });
        if (req.path === '/api/calendar') {
          res.status(401).json({
            ...lockedPayload,
            error: 'Private calendar access required. Please open your invitation link or sign in.',
          });
          return;
        }
        res.json(lockedPayload);
        return;
      }

      const baseCalendar = {
        id: settings.id,
        baby_name: settings.baby_name,
        calendar_title: settings.calendar_title,
        calendar_year: settings.calendar_year,
        start_date: settings.start_date,
        end_date: settings.end_date,
        timezone: settings.timezone,
        total_days: settings.total_days,
        hero_title: settings.hero_title,
        hero_subtitle: settings.hero_subtitle,
        countdown_visible: settings.countdown_visible,
        music_enabled: settings.music_enabled,
        snow_enabled: settings.snow_enabled,
      };

      const fullTheme = await repository.getCalendarTheme(settings.id, 'public');

      const allDays = await repository.getPublicDaysWithSignedUrls(settings);

      const sanitizedDays: PublicCalendarDay[] = allDays.map((day) => {
        const unlocked = isDateUnlocked(day.scheduled_date, settings.timezone);
        const isToday = isTodayInTimezone(day.scheduled_date, settings.timezone);
        const isPublished = day.status === 'published' || (day.status === 'scheduled' && unlocked);
        const isAvailable = unlocked && isPublished;

        if (!isAvailable) {
          return {
            day_number: day.day_number,
            scheduled_date: day.scheduled_date,
            is_unlocked: unlocked,
            is_today: isToday,
            is_available: false,
            photo_url: null,
            thumbnail_url: null,
            variants: null,
            photo_title: null,
            message: null,
            caption: null,
            published_at: null,
          };
        }

        return {
          day_number: day.day_number,
          scheduled_date: day.scheduled_date,
          is_unlocked: true,
          is_today: isToday,
          is_available: true,
          photo_url: day.photo_url,
          thumbnail_url: day.thumbnail_url,
          variants: day.variants ?? null,
          photo_title: day.photo_title,
          message: day.message,
          caption: day.caption,
          published_at: day.published_at,
        };
      });

      const response: PublicCalendarResponse = {
        requires_access: false,
        access_mode: settings.access_mode,
        public_calendar_enabled: settings.public_calendar_enabled,
        server_today: serverToday,
        timezone: settings.timezone,
        calendar: baseCalendar,
        theme: fullTheme,
        days: sanitizedDays,
      };

      res.json(response);
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Calendar not found.' ? 404 : 500).json({ error: msg });
    }
  };

  app.get('/api/public/calendar', handleCalendarRequest);
  app.get('/api/calendar', handleCalendarRequest);

  // ---------------------------------------------------------------------------
  // Signed Private Media Delivery Routes (Local Persistent Mode)
  // ---------------------------------------------------------------------------
  app.get('/api/media/:dayId/:variant', async (req, res) => {
    try {
      const { dayId, variant } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');

      if (variant !== 'full' && variant !== 'thumb') {
        res.status(400).send('Invalid media variant');
        return;
      }
      if (scope !== 'public' && scope !== 'admin') {
        res.status(403).send('Forbidden');
        return;
      }

      const day = await repository.getAdminDayById(dayId);
      if (!day) {
        res.status(404).send('Not found');
        return;
      }

      const relPath = variant === 'thumb' ? day.thumbnail_path : day.storage_path;
      if (!relPath) {
        res.status(404).send('Image not found');
        return;
      }

      if (!verifyMediaSignature(day.id, variant, relPath, scope, exp, sig)) {
        res.status(403).send('Expired or invalid media signature');
        return;
      }

      if (scope === 'public') {
        const settings = await repository.getCalendarSettings(day.calendar_id);
        const unlocked = isDateUnlocked(day.scheduled_date, settings.timezone);
        const published = day.status === 'published' || (day.status === 'scheduled' && unlocked);
        if (!unlocked || !published) {
          res.status(403).send('This memory is not yet unlocked.');
          return;
        }
      }

      const absPath = resolveSafeUploadPath(relPath);
      if (!fs.existsSync(absPath)) {
        res.status(404).send('File missing on disk');
        return;
      }

      res.setHeader('Content-Type', getContentTypeFromPath(relPath));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  app.get('/api/media-variant/:dayId/:tier/:format', async (req, res) => {
    try {
      const { dayId, tier, format } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');

      if (!['avif', 'webp', 'fallback'].includes(format)) {
        res.status(400).send('Invalid media format');
        return;
      }
      if (scope !== 'public' && scope !== 'admin') {
        res.status(403).send('Forbidden');
        return;
      }

      const day = await repository.getAdminDayById(dayId);
      if (!day) {
        res.status(404).send('Not found');
        return;
      }

      const relPath = repository.getDayVariantFilePath(day, tier, format as 'avif' | 'webp' | 'fallback');
      if (!relPath) {
        res.status(404).send('Image variant not found');
        return;
      }

      if (!verifyMediaVariantSignature(day.id, tier, format as 'avif' | 'webp' | 'fallback', relPath, scope, exp, sig)) {
        res.status(403).send('Expired or invalid media signature');
        return;
      }

      if (scope === 'public') {
        const settings = await repository.getCalendarSettings(day.calendar_id);
        const unlocked = isDateUnlocked(day.scheduled_date, settings.timezone);
        const published = day.status === 'published' || (day.status === 'scheduled' && unlocked);
        if (!unlocked || !published) {
          res.status(403).send('This memory is not yet unlocked.');
          return;
        }
      }

      const absPath = resolveSafeUploadPath(relPath);
      if (!fs.existsSync(absPath)) {
        res.status(404).send('File missing on disk');
        return;
      }

      res.setHeader('Content-Type', getContentTypeFromPath(relPath));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  app.get('/api/bg-media/:calendarId/:variant', async (req, res) => {
    try {
      const { calendarId, variant } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');

      const validVariants: BackgroundMediaVariant[] = [
        'desktop-webp',
        'desktop-fallback',
        'desktop-mobile',
        'mobile-webp',
        'mobile-fallback',
      ];
      if (!validVariants.includes(variant as BackgroundMediaVariant)) {
        res.status(400).send('Invalid background variant');
        return;
      }
      if (scope !== 'public' && scope !== 'admin') {
        res.status(403).send('Forbidden');
        return;
      }

      const relPath = await repository.getBackgroundMediaFilePath(
        calendarId,
        variant as BackgroundMediaVariant
      );
      if (!relPath) {
        res.status(404).send('Background image not found');
        return;
      }

      if (
        !verifyBackgroundMediaSignature(
          calendarId,
          variant as BackgroundMediaVariant,
          relPath,
          scope,
          exp,
          sig
        )
      ) {
        res.status(403).send('Expired or invalid signature');
        return;
      }

      const absPath = resolveSafeUploadPath(relPath);
      if (!fs.existsSync(absPath)) {
        res.status(404).send('File missing on disk');
        return;
      }

      res.setHeader(
        'Content-Type',
        relPath.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
      );
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Dashboard, Themes & Management API Routes (Strict RBAC + Per-Calendar Auth)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireStudioRead, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = await repository.resolveAccessibleCalendarIdForUser(
        req.authUser!,
        getRequestedCalendarId(req)
      );
      if (!calId) {
        res.json({
          noCalendar: true,
          stats: null,
          settings: null,
          days: [],
          recentActivity: [],
          theme: null,
          canCustomizeTheme: false,
          serverToday: getTodayInTimezone('UTC'),
        });
        return;
      }
      const [stats, settings, days, recentActivity, theme] = await Promise.all([
        repository.getDashboardStats(calId),
        repository.getCalendarSettings(calId),
        repository.getAdminDays(calId),
        repository.listRecentActivity(10, calId),
        repository.getCalendarTheme(calId, 'admin'),
      ]);
      const canCustomizeTheme = await repository.canCustomizeCalendar(settings.id, req.authUser!);
      res.json({
        noCalendar: false,
        stats,
        settings,
        days,
        recentActivity,
        theme,
        canCustomizeTheme,
        serverToday: getTodayInTimezone(settings.timezone),
      });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Calendar not found.' ? 404 : 500).json({ error: msg });
    }
  });

  app.get('/api/admin/days', requireStudioRead, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = await repository.resolveAccessibleCalendarIdForUser(
        req.authUser!,
        getRequestedCalendarId(req)
      );
      if (!calId) {
        res.json({ days: [] });
        return;
      }
      const days = await repository.getAdminDays(calId);
      res.json({ days });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Calendar not found.' ? 404 : 500).json({ error: msg });
    }
  });

  app.put('/api/admin/days/:dayNumber', requireContentEditor, async (req: AuthenticatedRequest, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const { photo_title, message, caption, scheduled_date, status } = req.body as {
        photo_title?: string;
        message?: string;
        caption?: string;
        scheduled_date?: string;
        status?: DayStatus;
      };
      if (status && !['empty', 'draft', 'scheduled', 'published'].includes(status)) {
        res.status(400).json({ error: 'Invalid publication status' });
        return;
      }
      if (scheduled_date && !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date)) {
        res.status(400).json({ error: 'Invalid scheduled date format (expected YYYY-MM-DD)' });
        return;
      }
      const updated = await repository.updateDayContent(
        dayNumber,
        { photo_title, message, caption, scheduled_date, status },
        req.authUser!.id,
        getRequestedCalendarId(req)
      );
      res.json({ day: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/days/:dayNumber/photo', requireContentEditor, (req: AuthenticatedRequest, res) => {
    const dayNumber = Number(req.params.dayNumber);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
      res.status(400).json({ error: 'Invalid day number' });
      return;
    }
    upload.single('photo')(req, res, async (uploadErr) => {
      if (uploadErr) {
        handleUploadError(uploadErr, res);
        return;
      }
      try {
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'No image file provided' });
          return;
        }
        const body = req.body as {
          photo_title?: string;
          message?: string;
          caption?: string;
          status?: DayStatus;
          allowDuplicate?: string;
        };
        const result = await repository.uploadDayPhoto(
          dayNumber,
          req.file.buffer,
          {
            photo_title: body.photo_title,
            message: body.message,
            caption: body.caption,
            status: body.status,
            allowDuplicate: body.allowDuplicate === 'true',
          },
          req.authUser!.id,
          getRequestedCalendarId(req)
        );
        res.status(201).json(result);
      } catch (err) {
        const msg = (err as Error).message;
        if (msg.startsWith('DUPLICATE_PHOTO:')) {
          res.status(409).json({ error: msg.replace('DUPLICATE_PHOTO:', ''), code: 'DUPLICATE_PHOTO' });
          return;
        }
        res.status(400).json({ error: msg });
      }
    });
  });

  app.delete('/api/admin/days/:dayNumber/photo', requireContentEditor, async (req: AuthenticatedRequest, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const day = await repository.deleteDayPhoto(
        dayNumber,
        req.authUser!.id,
        getRequestedCalendarId(req)
      );
      res.json({ day });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/days/:dayNumber', requireContentEditor, async (req: AuthenticatedRequest, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const day = await repository.resetDayContent(
        dayNumber,
        req.authUser!.id,
        getRequestedCalendarId(req)
      );
      res.json({ day });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/settings', requireStudioRead, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = await repository.resolveAccessibleCalendarIdForUser(
        req.authUser!,
        getRequestedCalendarId(req)
      );
      if (!calId) {
        res.status(404).json({ error: 'Calendar not found.' });
        return;
      }
      const settings = await repository.getCalendarSettings(calId);
      res.json({ settings });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Calendar not found.' ? 404 : 500).json({ error: msg });
    }
  });

  app.put('/api/admin/settings', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = await repository.resolveAccessibleCalendarIdForUser(
        req.authUser!,
        getRequestedCalendarId(req)
      );
      if (!calId) {
        res.status(404).json({ error: 'Calendar not found.' });
        return;
      }
      const body = req.body as {
        baby_name?: string;
        calendar_title?: string;
        calendar_year?: number;
        start_date?: string;
        end_date?: string;
        timezone?: string;
        total_days?: number;
        hero_title?: string;
        hero_subtitle?: string;
        countdown_visible?: boolean;
        music_enabled?: boolean;
        snow_enabled?: boolean;
        public_calendar_enabled?: boolean;
        access_mode?: AccessMode;
        new_family_password?: string;
      };
      if (body.access_mode && !['public', 'password', 'invite'].includes(body.access_mode)) {
        res.status(400).json({ error: 'Invalid access mode' });
        return;
      }
      const settings = await repository.updateSettings(
        body,
        req.authUser!.id,
        calId
      );
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Theme & Custom Background Builder Routes
  // ---------------------------------------------------------------------------
  app.get('/api/admin/theme', requireStudioRead, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = await repository.resolveAccessibleCalendarIdForUser(
        req.authUser!,
        getRequestedCalendarId(req)
      );
      if (!calId) {
        res.status(404).json({ error: 'Calendar not found.' });
        return;
      }
      const theme = await repository.getCalendarTheme(calId, 'admin');
      const canCustomize = await repository.canCustomizeCalendar(theme.calendar_id, req.authUser!);
      res.json({ theme, canCustomize });
    } catch (err) {
      const msg = (err as Error).message || '';
      res.status(msg === 'Calendar not found.' ? 404 : 500).json({ error: msg });
    }
  });

  app.put('/api/admin/theme', requireThemeCustomizer, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = getRequestedCalendarId(req);
      const body = (req.body || {}) as Partial<CalendarThemeConfig>;
      const theme = await repository.updateCalendarTheme(calId, body, req.authUser!.id);
      res.json({ theme });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/theme/reset', requireThemeCustomizer, async (req: AuthenticatedRequest, res) => {
    try {
      const calId = getRequestedCalendarId(req);
      const { theme_id } = (req.body || {}) as { theme_id?: ThemeId };
      const theme = await repository.resetCalendarTheme(calId, theme_id, req.authUser!.id);
      res.json({ theme });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/theme/background', requireThemeCustomizer, (req: AuthenticatedRequest, res) => {
    upload.single('image')(req, res, async (uploadErr) => {
      if (uploadErr) {
        handleUploadError(uploadErr, res);
        return;
      }
      try {
        const deviceRaw =
          typeof req.query.device === 'string'
            ? req.query.device
            : typeof (req.body as { device?: string })?.device === 'string'
              ? (req.body as { device?: string }).device
              : 'desktop';
        const device = deviceRaw === 'mobile' ? 'mobile' : 'desktop';
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'No background image file provided' });
          return;
        }
        const theme = await repository.uploadCalendarBackground(
          getRequestedCalendarId(req),
          device,
          req.file.buffer,
          req.authUser!.id
        );
        res.status(201).json({ theme });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.delete('/api/admin/theme/background', requireThemeCustomizer, async (req: AuthenticatedRequest, res) => {
    try {
      const device = req.query.device === 'mobile' ? 'mobile' : 'desktop';
      const theme = await repository.deleteCalendarBackground(
        getRequestedCalendarId(req),
        device,
        req.authUser!.id
      );
      res.json({ theme });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Global Appearance & Brand Studio Routes (Platform Admin Only)
  // ---------------------------------------------------------------------------
  app.get('/api/global-appearance', async (_req, res) => {
    try {
      const data = await repository.getGlobalAppearance();
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/global-appearance', requirePlatformAdmin, async (_req, res) => {
    try {
      const data = await repository.getAdminGlobalAppearance();
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/admin/global-appearance', requirePlatformAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as Partial<GlobalAppearanceConfig>;
      const updated = await repository.updateGlobalAppearance(body, req.authUser!);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/global-appearance/apply-theme', requirePlatformAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { theme_id } = (req.body || {}) as { theme_id?: GlobalThemeId };
      if (!theme_id || !['ruby-christmas', 'nordic-festive', 'candy-christmas'].includes(theme_id)) {
        res.status(400).json({ error: 'Please select one of the valid global themes.' });
        return;
      }
      const updated = await repository.applyGlobalTheme(theme_id, req.authUser!);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/global-appearance/restore-previous', requirePlatformAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const updated = await repository.restorePreviousGlobalAppearance(req.authUser!);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/global-appearance/reset', requirePlatformAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { scope, theme_id } = (req.body || {}) as {
        scope?: 'theme' | 'all';
        theme_id?: GlobalThemeId;
      };
      const updated = await repository.resetGlobalAppearance(
        scope === 'theme' ? 'theme' : 'all',
        theme_id,
        req.authUser!
      );
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Invitations & Family Members Routes (Calendars & Memory Walls)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/invitations', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const memoryWallId = getRequestedMemoryWallId(req);
      const calId = memoryWallId
        ? undefined
        : (await repository.resolveAccessibleCalendarIdForUser(
            req.authUser!,
            getRequestedCalendarId(req)
          )) || undefined;
      const invitations = await repository.listFamilyInvitations(calId, memoryWallId);
      res.json({ invitations });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invitations', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        invited_name?: string;
        invited_email?: string;
        expires_in_days?: number | null;
        max_uses?: number | null | 'unlimited';
        resource_type?: ResourceType;
        invited_role?: 'viewer' | 'editor';
        memoryWallId?: string;
      };
      if (
        body.invited_email &&
        body.invited_email.trim() &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.invited_email.trim())
      ) {
        res.status(400).json({ error: 'Please provide a valid recipient email address.' });
        return;
      }

      let normalizedMaxUses: number | null | undefined;
      if (body.max_uses === null || body.max_uses === 'unlimited') {
        normalizedMaxUses = null;
      } else if (body.max_uses === undefined) {
        normalizedMaxUses = undefined;
      } else {
        const parsed = Number(body.max_uses);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000) {
          res.status(400).json({
            error: 'Max uses must be a whole number of at least 1, or Unlimited.',
          });
          return;
        }
        normalizedMaxUses = parsed;
      }

      const memoryWallId = getRequestedMemoryWallId(req);
      const calId = memoryWallId
        ? undefined
        : (await repository.resolveAccessibleCalendarIdForUser(
            req.authUser!,
            getRequestedCalendarId(req)
          )) || undefined;

      const result = await repository.createFamilyInvitation({
        calendar_id: calId,
        memory_wall_id: memoryWallId,
        resource_type: memoryWallId ? 'memory_wall' : body.resource_type || 'calendar',
        invited_role: body.invited_role === 'editor' ? 'editor' : 'viewer',
        invited_name: body.invited_name,
        invited_email: body.invited_email,
        expires_in_days: body.expires_in_days,
        max_uses: normalizedMaxUses,
        created_by: req.authUser!.id,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invitations/:id/resend', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const memoryWallId = getRequestedMemoryWallId(req);
      const calId = memoryWallId
        ? undefined
        : (await repository.resolveAccessibleCalendarIdForUser(
            req.authUser!,
            getRequestedCalendarId(req)
          )) || undefined;
      const result = await repository.resendFamilyInvitation(
        req.params.id,
        req.authUser!.id,
        calId,
        memoryWallId
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invitations/:id/revoke', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const memoryWallId = getRequestedMemoryWallId(req);
      const calId = memoryWallId
        ? undefined
        : (await repository.resolveAccessibleCalendarIdForUser(
            req.authUser!,
            getRequestedCalendarId(req)
          )) || undefined;
      await repository.revokeFamilyInvitation(
        req.params.id,
        req.authUser!.id,
        calId,
        memoryWallId
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/invitations/:id', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const memoryWallId = getRequestedMemoryWallId(req);
      const calId = memoryWallId
        ? undefined
        : (await repository.resolveAccessibleCalendarIdForUser(
            req.authUser!,
            getRequestedCalendarId(req)
          )) || undefined;
      await repository.revokeFamilyInvitation(
        req.params.id,
        req.authUser!.id,
        calId,
        memoryWallId
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Backward-compatible legacy alias routes
  app.get('/api/admin/invites', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      const invites = await repository.listFamilyInvitations(calId);
      res.json({ invites });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invites', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const { label } = req.body as { label?: string };
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      const result = await repository.createFamilyInvitation({
        calendar_id: calId,
        invited_name: label || 'Family Invitation',
        created_by: req.authUser!.id,
      });
      res.status(201).json({ invite: result.invitation, rawToken: result.rawToken });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/invites/:id', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      await repository.revokeFamilyInvitation(req.params.id, req.authUser!.id, calId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Family Members routes
  app.get('/api/admin/members', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      const members = await repository.listCalendarMembers(calId);
      res.json({ members });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/members/:id/revoke', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      await repository.revokeMemberAccess(req.params.id, req.authUser!.id, calId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/admin/members/:id/role', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const { role } = req.body as { role?: 'parent' | 'editor' | 'family_member' };
      if (role !== 'parent' && role !== 'editor' && role !== 'family_member') {
        res.status(400).json({ error: 'Role must be parent, editor, or family_member' });
        return;
      }
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      await repository.updateMemberRole(req.params.id, role, req.authUser!.id, calId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/admin/members/:id/permissions', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const { role, resource_role, can_customize_theme, can_edit_content } = req.body as {
        role?: 'parent' | 'editor' | 'family_member';
        resource_role?: 'editor' | 'viewer';
        can_customize_theme?: boolean;
        can_edit_content?: boolean;
      };
      if (role !== undefined && !['parent', 'editor', 'family_member'].includes(role)) {
        res.status(400).json({ error: 'Invalid member role' });
        return;
      }
      if (resource_role !== undefined && !['editor', 'viewer'].includes(resource_role)) {
        res.status(400).json({ error: 'Invalid resource role' });
        return;
      }
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      await repository.updateMemberPermissions(
        req.params.id,
        { role, resource_role, can_customize_theme, can_edit_content },
        req.authUser!.id,
        calId
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/members/:id', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const calId =
        (await repository.resolveAccessibleCalendarIdForUser(
          req.authUser!,
          getRequestedCalendarId(req)
        )) || undefined;
      await repository.removeMember(req.params.id, req.authUser!.id, calId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}
