import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

let cachedFallbackSecret: string | null = null;

function getSigningSecret(): string {
  const explicit =
    process.env.SESSION_SECRET?.trim() ||
    process.env.ADVENT_SUPABASE_JWT_SECRET?.trim();
  if (explicit) return explicit;

  if (cachedFallbackSecret) return cachedFallbackSecret;

  const serviceSeed =
    process.env.ADVENT_SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.ADVENT_SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (serviceSeed) {
    cachedFallbackSecret = crypto
      .createHmac('sha256', serviceSeed)
      .update('24-little-moments-session-signing-key-v1')
      .digest('hex');
    return cachedFallbackSecret;
  }

  const secretDir = process.env.LITTLE_MOMENTS_DATA_DIR
    ? path.resolve(process.env.LITTLE_MOMENTS_DATA_DIR)
    : process.env.VERCEL
      ? path.join('/tmp', 'little-moments-data')
      : path.resolve(process.cwd(), '.data');
  const secretFile = path.join(secretDir, '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const saved = fs.readFileSync(secretFile, 'utf8').trim();
      if (saved.length >= 32) {
        cachedFallbackSecret = saved;
        return cachedFallbackSecret;
      }
    }
    if (!fs.existsSync(secretDir)) fs.mkdirSync(secretDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedFallbackSecret = generated;
    return cachedFallbackSecret;
  } catch {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return cachedFallbackSecret;
  }
}

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export interface TokenPayload {
  sub: string;
  role: 'admin' | 'parent' | 'editor' | 'family_member' | 'family';
  email?: string;
  fullName?: string;
  calendarId?: string;
  memoryWallId?: string;
  invitationId?: string;
  memberId?: string;
  exp: number;
}

export function signToken(payload: Omit<TokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 24 * 7): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function signMediaUrl(
  dayId: string,
  variant: 'full' | 'thumb',
  storagePath: string,
  scope: 'public' | 'admin',
  ttlSeconds = 900
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const message = `${dayId}:${variant}:${storagePath}:${scope}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  return `/api/media/${encodeURIComponent(dayId)}/${variant}?exp=${exp}&scope=${scope}&sig=${sig}`;
}

export function verifyMediaSignature(
  dayId: string,
  variant: 'full' | 'thumb',
  storagePath: string,
  scope: 'public' | 'admin',
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const message = `${dayId}:${variant}:${storagePath}:${scope}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

export function signMediaVariantUrl(
  dayId: string,
  tier: string,
  format: 'avif' | 'webp' | 'fallback',
  storagePath: string,
  scope: 'public' | 'admin',
  ttlSeconds = 900
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const message = `mv:${dayId}:${tier}:${format}:${storagePath}:${scope}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  return `/api/media-variant/${encodeURIComponent(dayId)}/${encodeURIComponent(tier)}/${format}?exp=${exp}&scope=${scope}&sig=${sig}`;
}

export function verifyMediaVariantSignature(
  dayId: string,
  tier: string,
  format: 'avif' | 'webp' | 'fallback',
  storagePath: string,
  scope: 'public' | 'admin',
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const message = `mv:${dayId}:${tier}:${format}:${storagePath}:${scope}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

export type BackgroundMediaVariant =
  | 'desktop-webp'
  | 'desktop-fallback'
  | 'desktop-mobile'
  | 'mobile-webp'
  | 'mobile-fallback';

export function signBackgroundMediaUrl(
  calendarId: string,
  variant: BackgroundMediaVariant,
  storagePath: string,
  scope: 'public' | 'admin',
  ttlSeconds = 900
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const message = `bg:${calendarId}:${variant}:${storagePath}:${scope}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  return `/api/bg-media/${encodeURIComponent(calendarId)}/${variant}?exp=${exp}&scope=${scope}&sig=${sig}`;
}

export function verifyBackgroundMediaSignature(
  calendarId: string,
  variant: BackgroundMediaVariant,
  storagePath: string,
  scope: 'public' | 'admin',
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const message = `bg:${calendarId}:${variant}:${storagePath}:${scope}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

export function signMemoryWallEntryMediaUrl(
  wallId: string,
  entryId: string,
  variant: 'full' | 'thumb',
  storagePath: string,
  scope: 'public' | 'admin',
  ttlSeconds = 900
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const message = `mw:${wallId}:${entryId}:${variant}:${storagePath}:${scope}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  return `/api/media/memory-wall/${encodeURIComponent(wallId)}/${encodeURIComponent(entryId)}/${variant}?exp=${exp}&scope=${scope}&sig=${sig}`;
}

export function verifyMemoryWallEntryMediaSignature(
  wallId: string,
  entryId: string,
  variant: 'full' | 'thumb',
  storagePath: string,
  scope: 'public' | 'admin',
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const message = `mw:${wallId}:${entryId}:${variant}:${storagePath}:${scope}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

export function signMemoryWallBgMediaUrl(
  wallId: string,
  variant: BackgroundMediaVariant,
  storagePath: string,
  scope: 'public' | 'admin',
  ttlSeconds = 900
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const message = `mwbg:${wallId}:${variant}:${storagePath}:${scope}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  return `/api/media/memory-wall-bg/${encodeURIComponent(wallId)}/${variant}?exp=${exp}&scope=${scope}&sig=${sig}`;
}

export function verifyMemoryWallBgMediaSignature(
  wallId: string,
  variant: BackgroundMediaVariant,
  storagePath: string,
  scope: 'public' | 'admin',
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const message = `mwbg:${wallId}:${variant}:${storagePath}:${scope}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

// Sliding-window in-memory rate limiter for auth & invitation verification endpoints
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);

  if (existing.length >= maxRequests) {
    const oldest = existing[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, existing);
    return { allowed: false, retryAfterSeconds };
  }

  existing.push(now);
  rateBuckets.set(key, existing);

  // Prevent unbounded growth on long-running servers
  if (rateBuckets.size > 5000) {
    for (const [bucketKey, timestamps] of rateBuckets.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        rateBuckets.delete(bucketKey);
      }
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
