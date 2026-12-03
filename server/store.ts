import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AccessMode,
  ActivityLogRecord,
  CalendarDayAdmin,
  CalendarMemberRecord,
  CalendarSettings,
  CalendarSummary,
  CalendarThemeConfig,
  DashboardStats,
  DayStatus,
  FamilyInvitationRecord,
  GlobalAppearanceConfig,
  GlobalAppearanceHistoryRecord,
  GlobalColorTokens,
  GlobalThemeId,
  InvitationPreviewResponse,
  InvitationStatus,
  ThemeId,
  UserProfile,
  UserRole,
} from '../src/types/calendar.ts';
import {
  buildDefaultThemeConfig,
  getThemePreset,
  mergeThemeConfig,
} from '../src/lib/themes.ts';
import {
  DEFAULT_GLOBAL_THEME_ID,
  buildDefaultGlobalAppearance,
  getGlobalThemeDefinition,
  isValidHexColor,
  mergeGlobalAppearance,
} from '../src/lib/globalThemes.ts';
import {
  hashSecret,
  sha256Hex,
  signBackgroundMediaUrl,
  signMediaUrl,
  verifySecret,
  type BackgroundMediaVariant,
} from './security.ts';
import { computeScheduledDate, isDateUnlocked, normalizeTimezone } from './timezone.ts';

interface InternalUserRecord extends UserProfile {
  password_hash: string;
  created_at: string;
}

interface InternalCalendarRecord extends CalendarSettings {
  owner_id?: string | null;
  family_password_hash: string | null;
  created_at: string;
}

interface InternalThemeRecord extends Omit<
  CalendarThemeConfig,
  | 'background_image_url'
  | 'background_fallback_url'
  | 'background_mobile_variant_url'
  | 'mobile_background_image_url'
  | 'mobile_background_fallback_url'
  | 'has_desktop_image'
  | 'has_mobile_image'
> {
  background_image_path: string | null;
  background_image_fallback_path: string | null;
  background_image_mobile_variant_path: string | null;
  mobile_background_image_path: string | null;
  mobile_background_image_fallback_path: string | null;
  updated_at: string;
}

interface InternalInvitationRecord extends FamilyInvitationRecord {
  calendar_id: string;
  token_hash: string;
  created_by: string | null;
}

interface LocalDatabase {
  admin: InternalUserRecord | null;
  users?: InternalUserRecord[];
  calendar: InternalCalendarRecord;
  calendars?: InternalCalendarRecord[];
  calendarSettings?: Record<string, InternalThemeRecord>;
  days: CalendarDayAdmin[];
  invites: Array<{
    id: string;
    calendar_id: string;
    label: string;
    token_hash: string;
    token_prefix: string;
    revoked: boolean;
    created_at: string;
    last_used_at: string | null;
  }>;
  familyInvitations?: InternalInvitationRecord[];
  members?: CalendarMemberRecord[];
  activityLogs?: ActivityLogRecord[];
  globalAppearance?: GlobalAppearanceConfig;
  globalAppearanceHistory?: GlobalAppearanceHistoryRecord[];
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'little-moments-data')
  : path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function ensureLocalDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const projectRef = (process.env.ADVENT_SUPABASE_PROJECT_REF || '').trim();
  const url = (
    process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL ||
    process.env.ADVENT_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    (projectRef ? `https://${projectRef}.supabase.co` : '')
  ).trim();
  const serviceKey = (
    process.env.ADVENT_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.ADVENT_SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function ensurePrivateStorageBucket(sb: SupabaseClient, bucket: string): Promise<void> {
  const bucketOptions = {
    public: false,
    fileSizeLimit: 20971520, // 20 MB
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
  };
  const { data } = await sb.storage.getBucket(bucket);
  if (!data) {
    await sb.storage.createBucket(bucket, bucketOptions);
  } else if ((data.file_size_limit || 0) < 20971520) {
    await sb.storage.updateBucket(bucket, bucketOptions).catch(() => {});
  }
}

export function isSupabaseBackendConfigured(): boolean {
  return getSupabaseAdminClient() !== null;
}

function getStorageBucketName(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'advent-photos').trim();
}

function normalizeUserRole(rawRole: string | null | undefined): UserRole {
  if (
    rawRole === 'admin' ||
    rawRole === 'parent' ||
    rawRole === 'editor' ||
    rawRole === 'family_member'
  ) {
    return rawRole;
  }
  return 'family_member';
}

function isMissingColumnError(err: { message?: string; code?: string } | null | undefined, col: string): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return err.code === '42703' || err.code === 'PGRST204' || msg.includes(col.toLowerCase());
}

function isMissingRelationError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

async function fetchProfileRowById(
  sb: SupabaseClient,
  userId: string,
  fallbackFullName = ''
): Promise<UserProfile | null> {
  const res1 = await sb
    .from('profiles')
    .select('id, full_name, email, role, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (!res1.error) {
    if (!res1.data) return null;
    return {
      id: res1.data.id,
      full_name: res1.data.full_name || fallbackFullName || '',
      email: res1.data.email,
      role: normalizeUserRole(res1.data.role),
      created_at: res1.data.created_at,
    };
  }

  if (isMissingColumnError(res1.error, 'full_name')) {
    const res2 = await sb
      .from('profiles')
      .select('id, email, role, created_at')
      .eq('id', userId)
      .maybeSingle();
    if (res2.error) {
      throw new Error(`Failed to read profile record: ${res2.error.message}`);
    }
    if (!res2.data) return null;
    return {
      id: res2.data.id,
      full_name: fallbackFullName || '',
      email: res2.data.email,
      role: normalizeUserRole(res2.data.role),
      created_at: res2.data.created_at,
    };
  }

  throw new Error(`Failed to read profile record: ${res1.error.message}`);
}

async function upsertProfileSafely(
  sb: SupabaseClient,
  row: { id: string; full_name: string; email: string; role: UserRole },
  mode: 'insert' | 'upsert' = 'upsert'
): Promise<void> {
  const exec = (payload: Record<string, unknown>) =>
    mode === 'insert'
      ? sb.from('profiles').insert(payload)
      : sb.from('profiles').upsert(payload);

  const attempt1 = await exec(row);
  if (!attempt1.error) return;

  let payload: Record<string, unknown> = { ...row };
  if (isMissingColumnError(attempt1.error, 'full_name')) {
    payload = { id: row.id, email: row.email, role: row.role };
  }
  if (
    attempt1.error.message?.toLowerCase().includes('role') &&
    row.role === 'family_member'
  ) {
    payload = { ...payload, role: 'visitor' };
  }

  const attempt2 = await exec(payload);
  if (attempt2.error) {
    if (
      attempt2.error.message?.toLowerCase().includes('role') &&
      payload.role === 'family_member'
    ) {
      const attempt3 = await exec({ ...payload, role: 'visitor' });
      if (!attempt3.error) return;
      throw new Error(attempt3.error.message);
    }
    throw new Error(attempt2.error.message);
  }
}

function computeEffectiveInvitationStatus(inv: {
  status: string;
  revoked_at: string | null;
  expires_at: string | null;
  use_count: number;
  max_uses: number | null;
}): InvitationStatus {
  if (inv.revoked_at || inv.status === 'revoked') return 'revoked';
  if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return 'expired';
  if (inv.status === 'accepted' || inv.use_count > 0) return 'accepted';
  return 'pending';
}

let localInviteQueue: Promise<void> = Promise.resolve();
function withLocalInviteLock<T>(task: () => Promise<T> | T): Promise<T> {
  const run = localInviteQueue.then(() => task());
  localInviteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function buildInternalThemeFromDefaults(
  calendarId: string,
  themeId: ThemeId = 'elegant-christmas',
  ownerId: string | null = null
): InternalThemeRecord {
  const base = buildDefaultThemeConfig(themeId, calendarId, ownerId);
  return {
    id: crypto.randomUUID(),
    calendar_id: calendarId,
    owner_id: ownerId,
    theme_id: base.theme_id,
    background_type: base.background_type,
    background_preset_id: base.background_preset_id,
    use_same_background_on_mobile: base.use_same_background_on_mobile,
    background_color: base.background_color,
    gradient_settings: base.gradient_settings,
    background_position: base.background_position,
    background_overlay: base.background_overlay,
    background_effects: base.background_effects,
    typography_settings: base.typography_settings,
    tile_settings: base.tile_settings,
    custom_design_settings: base.custom_design_settings,
    background_image_path: null,
    background_image_fallback_path: null,
    background_image_mobile_variant_path: null,
    mobile_background_image_path: null,
    mobile_background_image_fallback_path: null,
    updated_at: new Date().toISOString(),
  };
}

function createInitialCalendarAndDays(overrides?: {
  calendar_title?: string;
  baby_name?: string;
  calendar_year?: number;
  start_date?: string;
  end_date?: string;
  timezone?: string;
  total_days?: number;
  hero_title?: string;
  hero_subtitle?: string;
  owner_id?: string | null;
  theme_id?: ThemeId;
}): {
  calendar: InternalCalendarRecord;
  days: CalendarDayAdmin[];
  theme: InternalThemeRecord;
} {
  const now = new Date().toISOString();
  const calendarId = crypto.randomUUID();
  const startDate = overrides?.start_date || '2026-12-01';
  const totalDays = Math.min(31, Math.max(1, overrides?.total_days ?? 24));
  const themeId: ThemeId = overrides?.theme_id || 'elegant-christmas';
  const preset = getThemePreset(themeId);
  const calendar: InternalCalendarRecord = {
    id: calendarId,
    owner_id: overrides?.owner_id ?? null,
    baby_name: overrides?.baby_name ?? '',
    calendar_title: overrides?.calendar_title || '24 Little Moments',
    calendar_year: overrides?.calendar_year || 2026,
    start_date: startDate,
    end_date: overrides?.end_date || computeScheduledDate(startDate, totalDays),
    timezone: overrides?.timezone ? normalizeTimezone(overrides.timezone) : 'Europe/Bucharest',
    total_days: totalDays,
    hero_title: overrides?.hero_title || 'A Little Surprise Every Day',
    hero_subtitle:
      overrides?.hero_subtitle || '24 days. 24 little memories. One beautiful story.',
    countdown_visible: true,
    music_enabled: true,
    snow_enabled: preset.defaults.background_effects.snow,
    public_calendar_enabled: true,
    access_mode: 'invite',
    family_password_hash: null,
    is_active: true,
    created_at: now,
    updated_at: now,
  };

  const days: CalendarDayAdmin[] = Array.from({ length: totalDays }, (_, idx) => {
    const dayNumber = idx + 1;
    return {
      id: crypto.randomUUID(),
      calendar_id: calendarId,
      day_number: dayNumber,
      scheduled_date: computeScheduledDate(startDate, dayNumber),
      storage_path: null,
      thumbnail_path: null,
      file_hash: null,
      photo_url: null,
      thumbnail_url: null,
      photo_title: '',
      message: '',
      caption: '',
      status: 'empty',
      published_at: null,
      created_at: now,
      updated_at: now,
    };
  });

  const theme = buildInternalThemeFromDefaults(
    calendarId,
    themeId,
    overrides?.owner_id ?? null
  );

  return { calendar, days, theme };
}

function readLocalDb(): LocalDatabase {
  ensureLocalDirs();
  if (!fs.existsSync(DB_FILE)) {
    const { calendar, days, theme } = createInitialCalendarAndDays();
    const initial: LocalDatabase = {
      admin: null,
      users: [],
      calendar,
      calendars: [calendar],
      calendarSettings: { [calendar.id]: theme },
      days,
      invites: [],
      familyInvitations: [],
      members: [],
      activityLogs: [],
    };
    writeLocalDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as LocalDatabase;
  if (!parsed.users) parsed.users = parsed.admin ? [parsed.admin] : [];
  if (!parsed.calendars || parsed.calendars.length === 0) {
    parsed.calendars = parsed.calendar ? [parsed.calendar] : [createInitialCalendarAndDays().calendar];
  }
  if (!parsed.calendar && parsed.calendars[0]) {
    parsed.calendar = parsed.calendars[0];
  }
  if (!parsed.calendarSettings) {
    parsed.calendarSettings = {};
  }
  for (const cal of parsed.calendars) {
    if (!parsed.calendarSettings[cal.id]) {
      parsed.calendarSettings[cal.id] = buildInternalThemeFromDefaults(
        cal.id,
        'elegant-christmas',
        cal.owner_id ?? null
      );
    }
  }
  if (!parsed.familyInvitations) parsed.familyInvitations = [];
  if (!parsed.members) parsed.members = [];
  if (!parsed.activityLogs) parsed.activityLogs = [];
  return parsed;
}

function writeLocalDb(db: LocalDatabase): void {
  ensureLocalDirs();
  if (db.calendars && db.calendars.length > 0) {
    db.calendar = db.calendars[0];
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function resolveSafeUploadPath(storagePath: string): string {
  ensureLocalDirs();
  const cleanRel = storagePath.replace(/^\/+/, '');
  const resolved = path.resolve(UPLOADS_DIR, cleanRel);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

async function processImageBuffers(rawBuffer: Buffer): Promise<{
  fullBuffer: Buffer;
  thumbBuffer: Buffer;
  fileHash: string;
}> {
  const fileHash = sha256Hex(rawBuffer);
  const fullBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();

  const thumbBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: 520, height: 520, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();

  return { fullBuffer, thumbBuffer, fileHash };
}

async function processBackgroundImageBuffers(
  rawBuffer: Buffer,
  device: 'desktop' | 'mobile'
): Promise<{
  webpBuffer: Buffer;
  fallbackBuffer: Buffer;
  mobileVariantBuffer: Buffer | null;
}> {
  const maxWidth = device === 'desktop' ? 1920 : 960;
  const maxHeight = device === 'desktop' ? 1280 : 1440;

  const webpBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  const fallbackBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();

  let mobileVariantBuffer: Buffer | null = null;
  if (device === 'desktop') {
    mobileVariantBuffer = await sharp(rawBuffer)
      .rotate()
      .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  }

  return { webpBuffer, fallbackBuffer, mobileVariantBuffer };
}

export class CalendarRepository {
  // ---------------------------------------------------------------------------
  // Authentication & Profile Management (RBAC: admin | parent | family_member)
  // ---------------------------------------------------------------------------
  async getAdminAuthState(): Promise<{
    needsSetup: boolean;
    supabaseConfigured: boolean;
    envAdminConfigured: boolean;
  }> {
    const supabaseConfigured = isSupabaseBackendConfigured();
    const envEmail = process.env.ADMIN_EMAIL?.trim();
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    const envAdminConfigured = Boolean(envEmail && envPassword);

    const sb = getSupabaseAdminClient();
    if (sb) {
      if (envAdminConfigured) {
        return { needsSetup: false, supabaseConfigured: true, envAdminConfigured: true };
      }
      const { count, error } = await sb
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');
      const needsSetup = !error && (count ?? 0) === 0;
      return { needsSetup, supabaseConfigured: true, envAdminConfigured: false };
    }

    const db = readLocalDb();
    const hasAdmin =
      Boolean(db.admin) || Boolean(db.users?.some((u) => u.role === 'admin'));
    const needsSetup = !envAdminConfigured && !hasAdmin;
    return { needsSetup, supabaseConfigured: false, envAdminConfigured };
  }

  async claimInitialAdmin(
    email: string,
    password: string,
    fullName = 'Calendar Administrator'
  ): Promise<UserProfile> {
    const envEmail = process.env.ADMIN_EMAIL?.trim();
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    if (envEmail && envPassword) {
      throw new Error('Admin credentials are already configured via environment variables');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim() || 'Calendar Administrator';
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { count } = await sb
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');
      if ((count ?? 0) > 0) {
        throw new Error('Initial administrator account has already been claimed');
      }
      const { data: created, error: createErr } = await sb.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: cleanName },
      });
      if (createErr || !created.user) {
        throw new Error(createErr?.message || 'Failed to create Supabase admin user');
      }
      await upsertProfileSafely(sb, {
        id: created.user.id,
        full_name: cleanName,
        email: normalizedEmail,
        role: 'admin',
      });
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      await this.logActivity(cal.id, created.user.id, 'admin_claimed', {
        email: normalizedEmail,
      });
      return {
        id: created.user.id,
        full_name: cleanName,
        email: normalizedEmail,
        role: 'admin',
      };
    }

    const db = readLocalDb();
    if (db.admin !== null || db.users?.some((u) => u.role === 'admin')) {
      throw new Error('Initial administrator account has already been claimed');
    }
    const admin: InternalUserRecord = {
      id: crypto.randomUUID(),
      full_name: cleanName,
      email: normalizedEmail,
      password_hash: hashSecret(password),
      role: 'admin',
      created_at: new Date().toISOString(),
    };
    db.admin = admin;
    db.users = [...(db.users || []), admin];
    writeLocalDb(db);
    return {
      id: admin.id,
      full_name: admin.full_name,
      email: admin.email,
      role: 'admin',
    };
  }

  /**
   * Public user registration (/signup):
   * SECURITY INVARIANT: Never creates 'admin' accounts. Always assigns 'family_member'.
   */
  async registerFamilyAccount(input: {
    fullName: string;
    email: string;
    password: string;
    inviteToken?: string;
    deferInviteAccept?: boolean;
  }): Promise<{
    user: UserProfile;
    requiresEmailVerification: boolean;
    linkedToCalendar: boolean;
  }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const cleanName = input.fullName.trim();
    const sb = getSupabaseAdminClient();

    if (sb) {
      // Check if an account already exists with this email
      const { data: existingProfile } = await sb
        .from('profiles')
        .select('id')
        .eq('email', normalizedEmail)
        .maybeSingle();
      if (existingProfile) {
        throw new Error('An account with this email address already exists.');
      }

      // Use Supabase Auth signUp when anon client settings support email confirmation,
      // falling back cleanly if signUp returns a user
      const url = (
        process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL ||
        process.env.ADVENT_SUPABASE_URL ||
        process.env.SUPABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        ''
      ).trim();
      const anonKey = (
        process.env.NEXT_PUBLIC_ADVENT_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_ADVENT_SUPABASE_PUBLISHABLE_KEY ||
        process.env.ADVENT_SUPABASE_PUBLISHABLE_KEY ||
        process.env.ADVENT_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_ANON_KEY ||
        ''
      ).trim();

      let userId = '';
      let requiresEmailVerification = false;

      if (url && anonKey) {
        const publicClient = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: signUpData, error: signUpErr } = await publicClient.auth.signUp({
          email: normalizedEmail,
          password: input.password,
          options: {
            data: { full_name: cleanName },
          },
        });
        if (signUpErr) {
          throw new Error(signUpErr.message);
        }
        if (!signUpData.user) {
          throw new Error('Registration could not be completed. Please try again.');
        }
        userId = signUpData.user.id;
        // If identities array is empty in Supabase, email already exists
        if (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0) {
          throw new Error('An account with this email address already exists.');
        }
        requiresEmailVerification = !signUpData.session;
      } else {
        const { data: created, error: createErr } = await sb.auth.admin.createUser({
          email: normalizedEmail,
          password: input.password,
          email_confirm: true,
          user_metadata: { full_name: cleanName },
        });
        if (createErr || !created.user) {
          throw new Error(createErr?.message || 'Failed to register family account');
        }
        userId = created.user.id;
      }

      // Ensure profiles row exists with strict 'family_member' role (never admin)
      await upsertProfileSafely(sb, {
        id: userId,
        full_name: cleanName,
        email: normalizedEmail,
        role: 'family_member',
      });

      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      let linkedToCalendar = false;

      // When deferInviteAccept is true (came via /invite/:token), preserve the invitation
      // so the user returns to /invite/:token to enter their optional display name and accept once.
      if (!input.deferInviteAccept) {
        if (input.inviteToken) {
          try {
            await this.acceptInvitation(input.inviteToken, {
              id: userId,
              full_name: cleanName,
              email: normalizedEmail,
              role: 'family_member',
            });
            linkedToCalendar = true;
          } catch {
            // ignore invalid optional invite token during signup
          }
        } else {
          const { data: invitedByEmail } = await sb
            .from('family_invitations')
            .select('id, status, expires_at, revoked_at, max_uses, use_count')
            .eq('calendar_id', cal.id)
            .ilike('invited_email', normalizedEmail)
            .is('revoked_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          const withinLimit =
            invitedByEmail &&
            (invitedByEmail.max_uses === null ||
              invitedByEmail.max_uses === undefined ||
              (invitedByEmail.use_count || 0) < invitedByEmail.max_uses);

          if (
            invitedByEmail &&
            withinLimit &&
            (!invitedByEmail.expires_at ||
              new Date(invitedByEmail.expires_at).getTime() > Date.now())
          ) {
            await sb.from('calendar_members').insert({
              calendar_id: cal.id,
              user_id: userId,
              invitation_id: invitedByEmail.id,
              member_name: cleanName || 'Family Member',
              member_email: normalizedEmail,
              role: 'family_member',
              access_status: 'active',
              last_access_at: new Date().toISOString(),
            });
            await sb
              .from('family_invitations')
              .update({
                status: 'accepted',
                accepted_at: new Date().toISOString(),
                last_used_at: new Date().toISOString(),
                use_count: (invitedByEmail.use_count || 0) + 1,
              })
              .eq('id', invitedByEmail.id);
            linkedToCalendar = true;
          }
        }
      }

      await this.logActivity(cal.id, userId, 'family_account_registered', {
        email: normalizedEmail,
        linkedToCalendar,
      });

      return {
        user: {
          id: userId,
          full_name: cleanName,
          email: normalizedEmail,
          role: 'family_member',
        },
        requiresEmailVerification,
        linkedToCalendar,
      };
    }

    // Local fallback mode
    const db = readLocalDb();
    if (db.users?.some((u) => u.email === normalizedEmail)) {
      throw new Error('An account with this email address already exists.');
    }
    const newUser: InternalUserRecord = {
      id: crypto.randomUUID(),
      full_name: cleanName,
      email: normalizedEmail,
      password_hash: hashSecret(input.password),
      role: 'family_member',
      created_at: new Date().toISOString(),
    };
    db.users = [...(db.users || []), newUser];
    writeLocalDb(db);

    let linkedToCalendar = false;
    if (input.inviteToken && !input.deferInviteAccept) {
      try {
        await this.acceptInvitation(input.inviteToken, {
          id: newUser.id,
          full_name: newUser.full_name,
          email: newUser.email,
          role: 'family_member',
        });
        linkedToCalendar = true;
      } catch {
        // ignore invalid optional invite token
      }
    }

    return {
      user: {
        id: newUser.id,
        full_name: newUser.full_name,
        email: newUser.email,
        role: 'family_member',
      },
      requiresEmailVerification: false,
      linkedToCalendar,
    };
  }

  async verifyUserLogin(email: string, password: string): Promise<UserProfile | null> {
    const normalizedEmail = email.trim().toLowerCase();

    const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD;
    if (envEmail && envPassword && normalizedEmail === envEmail) {
      if (password === envPassword) {
        return {
          id: 'env-admin',
          full_name: 'Calendar Administrator',
          email: envEmail,
          role: 'admin',
        };
      }
      return null;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data, error } = await sb.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error || !data.user) {
        if (error?.message?.toLowerCase().includes('email not confirmed')) {
          throw new Error('Please confirm your email address before signing in.');
        }
        return null;
      }
      const fallbackName =
        typeof data.user.user_metadata?.full_name === 'string'
          ? data.user.user_metadata.full_name
          : '';
      const profile = await fetchProfileRowById(sb, data.user.id, fallbackName);

      if (!profile) {
        await upsertProfileSafely(
          sb,
          {
            id: data.user.id,
            full_name: fallbackName,
            email: normalizedEmail,
            role: 'family_member',
          },
          'insert'
        );
        return {
          id: data.user.id,
          full_name: fallbackName,
          email: normalizedEmail,
          role: 'family_member',
        };
      }

      return profile;
    }

    const db = readLocalDb();
    const candidates = db.users || (db.admin ? [db.admin] : []);
    const matched = candidates.find((u) => u.email === normalizedEmail);
    if (!matched) return null;
    if (!verifySecret(password, matched.password_hash)) return null;
    return {
      id: matched.id,
      full_name: matched.full_name || '',
      email: matched.email,
      role: normalizeUserRole(matched.role),
      created_at: matched.created_at,
    };
  }

  async verifySupabaseUserToken(jwt: string): Promise<UserProfile | null> {
    const sb = getSupabaseAdminClient();
    if (!sb) return null;
    const { data: userData, error } = await sb.auth.getUser(jwt);
    if (error || !userData.user) return null;

    const fallbackName =
      typeof userData.user.user_metadata?.full_name === 'string'
        ? userData.user.user_metadata.full_name
        : '';
    const profile = await fetchProfileRowById(sb, userData.user.id, fallbackName);
    if (!profile) {
      const email = (userData.user.email || '').trim().toLowerCase();
      if (email) {
        await upsertProfileSafely(
          sb,
          {
            id: userData.user.id,
            full_name: fallbackName,
            email,
            role: 'family_member',
          },
          'insert'
        ).catch(() => {});
      }
      return {
        id: userData.user.id,
        full_name: fallbackName,
        email,
        role: 'family_member',
      };
    }
    return profile;
  }

  async getUserProfile(userId: string): Promise<UserProfile | null> {
    if (userId === 'env-admin' && process.env.ADMIN_EMAIL) {
      return {
        id: 'env-admin',
        full_name: 'Calendar Administrator',
        email: process.env.ADMIN_EMAIL.trim(),
        role: 'admin',
      };
    }
    const sb = getSupabaseAdminClient();
    if (sb) {
      return fetchProfileRowById(sb, userId);
    }
    const db = readLocalDb();
    const user = (db.users || []).find((u) => u.id === userId) || (db.admin?.id === userId ? db.admin : null);
    if (!user) return null;
    return {
      id: user.id,
      full_name: user.full_name || '',
      email: user.email,
      role: normalizeUserRole(user.role),
      created_at: user.created_at,
    };
  }

  async updateUserProfile(
    userId: string,
    updates: { full_name?: string; email?: string }
  ): Promise<UserProfile> {
    if (userId === 'env-admin') {
      throw new Error('Environment-configured administrator profile cannot be edited in UI.');
    }
    const cleanName = updates.full_name !== undefined ? updates.full_name.trim() : undefined;
    const cleanEmail = updates.email !== undefined ? updates.email.trim().toLowerCase() : undefined;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const patch: Record<string, string> = {};
      if (cleanName !== undefined) patch.full_name = cleanName;
      if (cleanEmail !== undefined) {
        const { error: authErr } = await sb.auth.admin.updateUserById(userId, {
          email: cleanEmail,
          email_confirm: true,
        });
        if (authErr) throw new Error(authErr.message);
        patch.email = cleanEmail;
      }
      if (cleanName !== undefined) {
        await sb.auth.admin.updateUserById(userId, {
          user_metadata: { full_name: cleanName },
        });
      }
      if (Object.keys(patch).length > 0) {
        const res1 = await sb
          .from('profiles')
          .update(patch)
          .eq('id', userId)
          .select('id, full_name, email, role, created_at')
          .single();
        if (!res1.error && res1.data) {
          return {
            id: res1.data.id,
            full_name: res1.data.full_name || cleanName || '',
            email: res1.data.email,
            role: normalizeUserRole(res1.data.role),
            created_at: res1.data.created_at,
          };
        }
        if (res1.error && isMissingColumnError(res1.error, 'full_name')) {
          const fallbackPatch = { ...patch };
          delete fallbackPatch.full_name;
          if (Object.keys(fallbackPatch).length > 0) {
            const res2 = await sb.from('profiles').update(fallbackPatch).eq('id', userId);
            if (res2.error) throw new Error(res2.error.message);
          }
        } else if (res1.error) {
          throw new Error(res1.error.message);
        }
      }
      const latest = await fetchProfileRowById(sb, userId, cleanName || '');
      if (!latest) throw new Error('Account profile not found');
      return latest;
    }

    const db = readLocalDb();
    const user = (db.users || []).find((u) => u.id === userId);
    if (!user) throw new Error('Account not found');
    if (cleanName !== undefined) user.full_name = cleanName;
    if (cleanEmail !== undefined) {
      if ((db.users || []).some((u) => u.email === cleanEmail && u.id !== userId)) {
        throw new Error('Email address is already in use');
      }
      user.email = cleanEmail;
    }
    if (db.admin?.id === userId) {
      db.admin.full_name = user.full_name;
      db.admin.email = user.email;
    }
    writeLocalDb(db);
    return {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: normalizeUserRole(user.role),
      created_at: user.created_at,
    };
  }

  async updateUserPassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (userId === 'env-admin') {
      throw new Error('Admin password is managed by environment secrets');
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: profile } = await sb
        .from('profiles')
        .select('id, email')
        .eq('id', userId)
        .single();
      if (!profile) throw new Error('Account not found');
      const { error: verifyErr } = await sb.auth.signInWithPassword({
        email: profile.email,
        password: currentPassword,
      });
      if (verifyErr) throw new Error('Current password is incorrect');
      const { error: updErr } = await sb.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (updErr) throw new Error(updErr.message);
      return;
    }

    const db = readLocalDb();
    const user = (db.users || []).find((u) => u.id === userId) || (db.admin?.id === userId ? db.admin : null);
    if (!user) throw new Error('Account not found');
    if (!verifySecret(currentPassword, user.password_hash)) {
      throw new Error('Current password is incorrect');
    }
    user.password_hash = hashSecret(newPassword);
    if (db.admin?.id === userId) db.admin.password_hash = user.password_hash;
    writeLocalDb(db);
  }

  async hasActiveMemberAccess(calendarId: string, userId: string): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, access_status, revoked_at, invitation_id')
        .eq('calendar_id', calendarId)
        .eq('user_id', userId)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();
      if (!member) return false;
      if (member.invitation_id) {
        const { data: inv } = await sb
          .from('family_invitations')
          .select('revoked_at, status, expires_at')
          .eq('id', member.invitation_id)
          .maybeSingle();
        if (inv && (inv.revoked_at || inv.status === 'revoked')) return false;
        if (inv?.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
      }
      return true;
    }

    const db = readLocalDb();
    return Boolean(
      db.members?.some(
        (m) =>
          m.calendar_id === calendarId &&
          m.user_id === userId &&
          m.access_status === 'active' &&
          !m.revoked_at
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Calendar Seed, Resolution, Multi-Calendar Management & Permissions
  // ---------------------------------------------------------------------------
  private async ensureSupabaseCalendarSeeded(
    sb: SupabaseClient,
    calendarId?: string
  ): Promise<InternalCalendarRecord> {
    if (calendarId) {
      const { data: specific, error } = await sb
        .from('calendars')
        .select('*')
        .eq('id', calendarId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!specific) throw new Error('Calendar not found.');
      return specific as InternalCalendarRecord;
    }

    const { data: existing } = await sb
      .from('calendars')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existing) {
      return existing as InternalCalendarRecord;
    }

    const { calendar, days } = createInitialCalendarAndDays();
    const { data: inserted, error } = await sb
      .from('calendars')
      .insert({
        baby_name: calendar.baby_name,
        calendar_title: calendar.calendar_title,
        calendar_year: calendar.calendar_year,
        start_date: calendar.start_date,
        end_date: calendar.end_date,
        timezone: calendar.timezone,
        total_days: calendar.total_days,
        hero_title: calendar.hero_title,
        hero_subtitle: calendar.hero_subtitle,
        countdown_visible: calendar.countdown_visible,
        music_enabled: calendar.music_enabled,
        snow_enabled: calendar.snow_enabled,
        public_calendar_enabled: calendar.public_calendar_enabled,
        access_mode: calendar.access_mode,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      const msg = error?.message || 'Failed to initialize calendar in Supabase';
      if (msg.includes('schema cache') || msg.includes('does not exist')) {
        throw new Error(
          'Supabase database tables are not created yet. Run migrations 004, 005, and 006 in your Supabase SQL Editor.'
        );
      }
      throw new Error(msg);
    }

    const dayRows = days.map((d) => ({
      calendar_id: inserted.id,
      day_number: d.day_number,
      scheduled_date: d.scheduled_date,
      status: 'empty',
    }));
    await sb.from('calendar_days').insert(dayRows);
    return inserted as InternalCalendarRecord;
  }

  private resolveLocalCalendar(db: LocalDatabase, calendarId?: string): InternalCalendarRecord {
    const list = db.calendars && db.calendars.length > 0 ? db.calendars : [db.calendar];
    if (calendarId) {
      const found = list.find((c) => c.id === calendarId);
      if (!found) throw new Error('Calendar not found.');
      return found;
    }
    return list.find((c) => c.is_active) || list[0];
  }

  async getCalendarSettings(calendarId?: string): Promise<CalendarSettings> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { family_password_hash, ...rest } = cal;
      return { ...rest, has_family_password: Boolean(family_password_hash) };
    }
    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const { family_password_hash, ...rest } = cal;
    return { ...rest, has_family_password: Boolean(family_password_hash) };
  }

  async verifyFamilyPassword(
    password: string,
    calendarId?: string
  ): Promise<{ valid: boolean; calendarId: string }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      if (!cal.family_password_hash) return { valid: false, calendarId: cal.id };
      return { valid: verifySecret(password, cal.family_password_hash), calendarId: cal.id };
    }
    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    if (!cal.family_password_hash) return { valid: false, calendarId: cal.id };
    return {
      valid: verifySecret(password, cal.family_password_hash),
      calendarId: cal.id,
    };
  }

  async canCustomizeCalendar(calendarId: string, user: UserProfile): Promise<boolean> {
    if (user.id === 'env-admin') return true;
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      if (cal.owner_id && cal.owner_id === user.id) return true;
      if (!cal.owner_id && user.role === 'admin') return true;
      if (user.role === 'admin' && !cal.owner_id) return true;

      // Check explicit membership permission for editors/parents/admins on another user's calendar
      const res1 = await sb
        .from('calendar_members')
        .select('role, can_customize_theme, access_status, revoked_at')
        .eq('calendar_id', cal.id)
        .eq('user_id', user.id)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();

      if (!res1.error && res1.data) {
        if (
          ['admin', 'parent', 'editor'].includes(res1.data.role) &&
          res1.data.can_customize_theme === true
        ) {
          return true;
        }
        return false;
      }

      // If migration 006 column can_customize_theme not yet present, only admin/owner/parent on unowned can edit
      if (res1.error && isMissingColumnError(res1.error, 'can_customize_theme')) {
        return user.role === 'admin' || (!cal.owner_id && user.role === 'parent');
      }

      // System super-admin can manage legacy calendars without explicit member denial
      if (user.role === 'admin' && !cal.owner_id) return true;
      return false;
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    if (cal.owner_id && cal.owner_id === user.id) return true;
    if (!cal.owner_id && (user.role === 'admin' || user.role === 'parent')) return true;

    const member = (db.members || []).find(
      (m) =>
        m.calendar_id === cal.id &&
        m.user_id === user.id &&
        m.access_status === 'active' &&
        !m.revoked_at
    );
    if (
      member &&
      ['admin', 'parent', 'editor'].includes(member.role) &&
      member.can_customize_theme === true
    ) {
      return true;
    }

    return user.role === 'admin' && !cal.owner_id;
  }

  async canEditCalendarContent(calendarId: string, user: UserProfile): Promise<boolean> {
    if (user.id === 'env-admin') return true;
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      if (cal.owner_id && cal.owner_id === user.id) return true;
      if (!cal.owner_id && (user.role === 'admin' || user.role === 'parent')) return true;
      if (user.role === 'admin') return true;

      const { data: mem } = await sb
        .from('calendar_members')
        .select('role, access_status, revoked_at')
        .eq('calendar_id', cal.id)
        .eq('user_id', user.id)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();

      return Boolean(mem && ['admin', 'parent', 'editor'].includes(mem.role));
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    if (cal.owner_id && cal.owner_id === user.id) return true;
    if (!cal.owner_id && (user.role === 'admin' || user.role === 'parent')) return true;
    if (user.role === 'admin') return true;

    const mem = (db.members || []).find(
      (m) =>
        m.calendar_id === cal.id &&
        m.user_id === user.id &&
        m.access_status === 'active' &&
        !m.revoked_at
    );
    return Boolean(mem && ['admin', 'parent', 'editor'].includes(mem.role));
  }

  async listUserCalendars(user: UserProfile): Promise<CalendarSummary[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      await this.ensureSupabaseCalendarSeeded(sb);
      const { data: allCals, error } = await sb
        .from('calendars')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);

      const { data: memberships } =
        user.id === 'env-admin'
          ? { data: [] as CalendarMemberRecord[] }
          : await sb
              .from('calendar_members')
              .select('*')
              .eq('user_id', user.id)
              .eq('access_status', 'active')
              .is('revoked_at', null);

      const memberByCal = new Map(
        ((memberships || []) as CalendarMemberRecord[]).map((m) => [m.calendar_id, m])
      );

      let themeByCal = new Map<string, ThemeId>();
      const themeRes = await sb.from('calendar_settings').select('calendar_id, theme_id');
      if (!themeRes.error && themeRes.data) {
        for (const row of themeRes.data as Array<{ calendar_id: string; theme_id: string }>) {
          themeByCal.set(row.calendar_id, getThemePreset(row.theme_id).id);
        }
      }

      const summaries: CalendarSummary[] = [];
      for (const cal of (allCals || []) as InternalCalendarRecord[]) {
        const mem = memberByCal.get(cal.id);
        const isOwner = user.id === 'env-admin' || (Boolean(cal.owner_id) && cal.owner_id === user.id);
        const isUnownedParentOrAdmin =
          !cal.owner_id && (user.role === 'admin' || user.role === 'parent');
        const hasEditorRole = Boolean(mem && ['admin', 'parent', 'editor'].includes(mem.role));
        const hasMemberViewer = Boolean(mem);

        if (user.role !== 'admin' && !isOwner && !isUnownedParentOrAdmin && !hasEditorRole && !hasMemberViewer) {
          continue;
        }

        const canEditContent =
          user.role === 'admin' || isOwner || isUnownedParentOrAdmin || hasEditorRole;
        const canCustomizeTheme =
          isOwner ||
          (user.role === 'admin' && !cal.owner_id) ||
          user.id === 'env-admin' ||
          Boolean(hasEditorRole && mem?.can_customize_theme === true) ||
          isUnownedParentOrAdmin;

        summaries.push({
          id: cal.id,
          owner_id: cal.owner_id ?? null,
          calendar_title: cal.calendar_title,
          baby_name: cal.baby_name,
          calendar_year: cal.calendar_year,
          theme_id: themeByCal.get(cal.id) || 'elegant-christmas',
          can_customize_theme: canCustomizeTheme,
          can_edit_content: canEditContent,
          is_owner: isOwner || isUnownedParentOrAdmin,
          updated_at: cal.updated_at,
        });
      }
      return summaries;
    }

    const db = readLocalDb();
    const list = db.calendars && db.calendars.length > 0 ? db.calendars : [db.calendar];
    const summaries: CalendarSummary[] = [];

    for (const cal of list) {
      const mem = (db.members || []).find(
        (m) =>
          m.calendar_id === cal.id &&
          m.user_id === user.id &&
          m.access_status === 'active' &&
          !m.revoked_at
      );
      const isOwner = user.id === 'env-admin' || (Boolean(cal.owner_id) && cal.owner_id === user.id);
      const isUnownedParentOrAdmin =
        !cal.owner_id && (user.role === 'admin' || user.role === 'parent');
      const hasEditorRole = Boolean(mem && ['admin', 'parent', 'editor'].includes(mem.role));
      const hasMemberViewer = Boolean(mem);

      if (user.role !== 'admin' && !isOwner && !isUnownedParentOrAdmin && !hasEditorRole && !hasMemberViewer) {
        continue;
      }

      const canEditContent =
        user.role === 'admin' || isOwner || isUnownedParentOrAdmin || hasEditorRole;
      const canCustomizeTheme =
        isOwner ||
        user.id === 'env-admin' ||
        isUnownedParentOrAdmin ||
        Boolean(hasEditorRole && mem?.can_customize_theme === true);

      const theme = db.calendarSettings?.[cal.id];
      summaries.push({
        id: cal.id,
        owner_id: cal.owner_id ?? null,
        calendar_title: cal.calendar_title,
        baby_name: cal.baby_name,
        calendar_year: cal.calendar_year,
        theme_id: getThemePreset(theme?.theme_id).id,
        can_customize_theme: canCustomizeTheme,
        can_edit_content: canEditContent,
        is_owner: isOwner || isUnownedParentOrAdmin,
        updated_at: cal.updated_at,
      });
    }
    return summaries;
  }

  async createCalendar(
    input: {
      calendar_title: string;
      baby_name?: string;
      calendar_year?: number;
      start_date?: string;
      end_date?: string;
      timezone?: string;
      total_days?: number;
      hero_title?: string;
      hero_subtitle?: string;
      theme_id?: ThemeId;
    },
    owner: UserProfile
  ): Promise<{ calendar: CalendarSettings; theme: CalendarThemeConfig }> {
    const ownerUuid = owner.id !== 'env-admin' ? owner.id : null;
    const themeId = getThemePreset(input.theme_id).id;
    const generated = createInitialCalendarAndDays({
      ...input,
      owner_id: ownerUuid,
      theme_id: themeId,
    });

    const sb = getSupabaseAdminClient();
    if (sb) {
      const insertPayload: Record<string, unknown> = {
        owner_id: ownerUuid,
        baby_name: generated.calendar.baby_name,
        calendar_title: generated.calendar.calendar_title,
        calendar_year: generated.calendar.calendar_year,
        start_date: generated.calendar.start_date,
        end_date: generated.calendar.end_date,
        timezone: generated.calendar.timezone,
        total_days: generated.calendar.total_days,
        hero_title: generated.calendar.hero_title,
        hero_subtitle: generated.calendar.hero_subtitle,
        countdown_visible: generated.calendar.countdown_visible,
        music_enabled: generated.calendar.music_enabled,
        snow_enabled: generated.calendar.snow_enabled,
        public_calendar_enabled: true,
        access_mode: 'invite',
        is_active: true,
      };

      let ins = await sb.from('calendars').insert(insertPayload).select('*').single();
      if (ins.error && isMissingColumnError(ins.error, 'owner_id')) {
        delete insertPayload.owner_id;
        ins = await sb.from('calendars').insert(insertPayload).select('*').single();
      }
      if (ins.error || !ins.data) {
        throw new Error(ins.error?.message || 'Failed to create calendar');
      }

      const createdCal = ins.data as InternalCalendarRecord;
      const dayRows = generated.days.map((d) => ({
        calendar_id: createdCal.id,
        day_number: d.day_number,
        scheduled_date: d.scheduled_date,
        status: 'empty',
      }));
      await sb.from('calendar_days').insert(dayRows);

      const theme = await this.updateCalendarTheme(
        createdCal.id,
        buildDefaultThemeConfig(themeId, createdCal.id, ownerUuid),
        ownerUuid || undefined
      );

      await this.logActivity(createdCal.id, ownerUuid, 'calendar_created', {
        title: createdCal.calendar_title,
        themeId,
      });

      const { family_password_hash, ...rest } = createdCal;
      return {
        calendar: { ...rest, has_family_password: Boolean(family_password_hash) },
        theme,
      };
    }

    const db = readLocalDb();
    db.calendars = [...(db.calendars || [db.calendar]), generated.calendar];
    db.calendarSettings = {
      ...(db.calendarSettings || {}),
      [generated.calendar.id]: generated.theme,
    };
    db.days = [...db.days, ...generated.days];
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: ownerUuid,
        calendar_id: generated.calendar.id,
        action: 'calendar_created',
        details: { title: generated.calendar.calendar_title, themeId },
        created_at: new Date().toISOString(),
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);

    const { family_password_hash, ...rest } = generated.calendar;
    const theme = await this.getCalendarTheme(generated.calendar.id, 'admin');
    return {
      calendar: { ...rest, has_family_password: Boolean(family_password_hash) },
      theme,
    };
  }

  // ---------------------------------------------------------------------------
  // Theme & Custom Background Configuration (Per-Calendar, Private Signed URLs)
  // ---------------------------------------------------------------------------
  private async signThemeRecord(
    record: InternalThemeRecord,
    scope: 'public' | 'admin'
  ): Promise<CalendarThemeConfig> {
    let background_image_url: string | null = null;
    let background_fallback_url: string | null = null;
    let background_mobile_variant_url: string | null = null;
    let mobile_background_image_url: string | null = null;
    let mobile_background_fallback_url: string | null = null;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      const sign = async (p: string | null | undefined) => {
        if (!p) return null;
        const { data } = await sb.storage.from(bucket).createSignedUrl(p, 900);
        return data?.signedUrl || null;
      };
      [
        background_image_url,
        background_fallback_url,
        background_mobile_variant_url,
        mobile_background_image_url,
        mobile_background_fallback_url,
      ] = await Promise.all([
        sign(record.background_image_path),
        sign(record.background_image_fallback_path),
        sign(record.background_image_mobile_variant_path),
        sign(record.mobile_background_image_path),
        sign(record.mobile_background_image_fallback_path),
      ]);
    } else {
      const cid = record.calendar_id;
      if (record.background_image_path) {
        background_image_url = signBackgroundMediaUrl(
          cid,
          'desktop-webp',
          record.background_image_path,
          scope
        );
      }
      if (record.background_image_fallback_path) {
        background_fallback_url = signBackgroundMediaUrl(
          cid,
          'desktop-fallback',
          record.background_image_fallback_path,
          scope
        );
      }
      if (record.background_image_mobile_variant_path) {
        background_mobile_variant_url = signBackgroundMediaUrl(
          cid,
          'desktop-mobile',
          record.background_image_mobile_variant_path,
          scope
        );
      }
      if (record.mobile_background_image_path) {
        mobile_background_image_url = signBackgroundMediaUrl(
          cid,
          'mobile-webp',
          record.mobile_background_image_path,
          scope
        );
      }
      if (record.mobile_background_image_fallback_path) {
        mobile_background_fallback_url = signBackgroundMediaUrl(
          cid,
          'mobile-fallback',
          record.mobile_background_image_fallback_path,
          scope
        );
      }
    }

    const {
      background_image_path,
      background_image_fallback_path,
      background_image_mobile_variant_path: _mv,
      mobile_background_image_path,
      mobile_background_image_fallback_path: _mf,
      ...safeFields
    } = record;

    return mergeThemeConfig(
      {
        ...safeFields,
        background_image_url,
        background_fallback_url: background_fallback_url || background_image_url,
        background_mobile_variant_url:
          background_mobile_variant_url || background_image_url,
        mobile_background_image_url,
        mobile_background_fallback_url:
          mobile_background_fallback_url || mobile_background_image_url,
        has_desktop_image: Boolean(background_image_path),
        has_mobile_image: Boolean(mobile_background_image_path),
      },
      record.calendar_id
    );
  }

  private async getInternalThemeRecord(
    calendarId?: string
  ): Promise<{ cal: InternalCalendarRecord; record: InternalThemeRecord }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const res = await sb
        .from('calendar_settings')
        .select('*')
        .eq('calendar_id', cal.id)
        .maybeSingle();

      if (!res.error && res.data) {
        return { cal, record: res.data as InternalThemeRecord };
      }

      if (res.error && isMissingRelationError(res.error)) {
        const fallback = await sb
          .from('settings')
          .select('setting_value')
          .eq('calendar_id', cal.id)
          .eq('setting_key', 'theme_config')
          .maybeSingle();
        if (!fallback.error && fallback.data?.setting_value) {
          const val = fallback.data.setting_value as Partial<InternalThemeRecord>;
          const def = buildInternalThemeFromDefaults(
            cal.id,
            getThemePreset(val.theme_id).id,
            cal.owner_id ?? null
          );
          return { cal, record: { ...def, ...val, calendar_id: cal.id } };
        }
        return {
          cal,
          record: buildInternalThemeFromDefaults(
            cal.id,
            'elegant-christmas',
            cal.owner_id ?? null
          ),
        };
      }

      if (res.error) throw new Error(res.error.message);

      // Seed initial calendar_settings row on first read
      const initial = buildInternalThemeFromDefaults(
        cal.id,
        'elegant-christmas',
        cal.owner_id ?? null
      );
      const { data: inserted } = await sb
        .from('calendar_settings')
        .insert({
          calendar_id: cal.id,
          owner_id: cal.owner_id ?? null,
          theme_id: initial.theme_id,
          background_type: initial.background_type,
          background_preset_id: initial.background_preset_id,
          use_same_background_on_mobile: initial.use_same_background_on_mobile,
          background_color: initial.background_color,
          gradient_settings: initial.gradient_settings,
          background_position: initial.background_position,
          background_overlay: initial.background_overlay,
          background_effects: initial.background_effects,
          typography_settings: initial.typography_settings,
          tile_settings: initial.tile_settings,
          custom_design_settings: initial.custom_design_settings,
        })
        .select('*')
        .maybeSingle();

      return { cal, record: (inserted as InternalThemeRecord) || initial };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const existing = db.calendarSettings?.[cal.id];
    if (existing) {
      return { cal, record: existing };
    }
    const created = buildInternalThemeFromDefaults(
      cal.id,
      'elegant-christmas',
      cal.owner_id ?? null
    );
    db.calendarSettings = { ...(db.calendarSettings || {}), [cal.id]: created };
    writeLocalDb(db);
    return { cal, record: created };
  }

  async getCalendarTheme(
    calendarId?: string,
    scope: 'public' | 'admin' = 'admin'
  ): Promise<CalendarThemeConfig> {
    const { record } = await this.getInternalThemeRecord(calendarId);
    return this.signThemeRecord(record, scope);
  }

  async updateCalendarTheme(
    calendarId: string | undefined,
    updates: Partial<CalendarThemeConfig>,
    actorUserId?: string
  ): Promise<CalendarThemeConfig> {
    const { cal, record } = await this.getInternalThemeRecord(calendarId);
    const mergedSafe = mergeThemeConfig(
      {
        ...record,
        ...updates,
        calendar_id: cal.id,
        theme_id: getThemePreset(updates.theme_id ?? record.theme_id).id,
        gradient_settings: {
          ...record.gradient_settings,
          ...(updates.gradient_settings || {}),
        },
        background_position: {
          ...record.background_position,
          ...(updates.background_position || {}),
        },
        background_overlay: {
          ...record.background_overlay,
          ...(updates.background_overlay || {}),
        },
        background_effects: {
          ...record.background_effects,
          ...(updates.background_effects || {}),
        },
        typography_settings: {
          ...record.typography_settings,
          ...(updates.typography_settings || {}),
        },
        tile_settings: {
          ...record.tile_settings,
          ...(updates.tile_settings || {}),
        },
        custom_design_settings: {
          ...record.custom_design_settings,
          ...(updates.custom_design_settings || {}),
        },
      },
      cal.id
    );

    const nextRecord: InternalThemeRecord = {
      ...record,
      theme_id: mergedSafe.theme_id,
      background_type: mergedSafe.background_type,
      background_preset_id: mergedSafe.background_preset_id,
      use_same_background_on_mobile: mergedSafe.use_same_background_on_mobile,
      background_color: mergedSafe.background_color,
      gradient_settings: mergedSafe.gradient_settings,
      background_position: mergedSafe.background_position,
      background_overlay: mergedSafe.background_overlay,
      background_effects: mergedSafe.background_effects,
      typography_settings: mergedSafe.typography_settings,
      tile_settings: mergedSafe.tile_settings,
      custom_design_settings: mergedSafe.custom_design_settings,
      updated_at: new Date().toISOString(),
    };

    const sb = getSupabaseAdminClient();
    if (sb) {
      const dbPayload = {
        calendar_id: cal.id,
        owner_id: cal.owner_id ?? null,
        theme_id: nextRecord.theme_id,
        background_type: nextRecord.background_type,
        background_preset_id: nextRecord.background_preset_id,
        use_same_background_on_mobile: nextRecord.use_same_background_on_mobile,
        background_color: nextRecord.background_color,
        gradient_settings: nextRecord.gradient_settings,
        background_position: nextRecord.background_position,
        background_overlay: nextRecord.background_overlay,
        background_effects: nextRecord.background_effects,
        typography_settings: nextRecord.typography_settings,
        tile_settings: nextRecord.tile_settings,
        custom_design_settings: nextRecord.custom_design_settings,
      };

      const res = await sb
        .from('calendar_settings')
        .upsert(dbPayload, { onConflict: 'calendar_id' })
        .select('*')
        .single();

      if (res.error && isMissingRelationError(res.error)) {
        await sb.from('settings').upsert(
          {
            calendar_id: cal.id,
            setting_key: 'theme_config',
            setting_value: nextRecord,
          },
          { onConflict: 'calendar_id,setting_key' }
        );
      } else if (res.error) {
        throw new Error(res.error.message);
      } else if (res.data) {
        Object.assign(nextRecord, res.data);
      }

      if (updates.background_effects?.snow !== undefined) {
        await sb
          .from('calendars')
          .update({ snow_enabled: Boolean(nextRecord.background_effects.snow && nextRecord.background_effects.enabled) })
          .eq('id', cal.id);
      }

      await this.logActivity(cal.id, actorUserId || null, 'theme_updated', {
        themeId: nextRecord.theme_id,
        backgroundType: nextRecord.background_type,
      });

      return this.signThemeRecord(nextRecord, 'admin');
    }

    const db = readLocalDb();
    db.calendarSettings = { ...(db.calendarSettings || {}), [cal.id]: nextRecord };
    const localCal = this.resolveLocalCalendar(db, cal.id);
    if (updates.background_effects?.snow !== undefined) {
      localCal.snow_enabled = Boolean(
        nextRecord.background_effects.snow && nextRecord.background_effects.enabled
      );
    }
    localCal.updated_at = nextRecord.updated_at;
    writeLocalDb(db);
    await this.logActivity(cal.id, actorUserId || null, 'theme_updated', {
      themeId: nextRecord.theme_id,
      backgroundType: nextRecord.background_type,
    });
    return this.signThemeRecord(nextRecord, 'admin');
  }

  async resetCalendarTheme(
    calendarId: string | undefined,
    themeId?: ThemeId,
    actorUserId?: string
  ): Promise<CalendarThemeConfig> {
    const { cal, record } = await this.getInternalThemeRecord(calendarId);
    const targetTheme = getThemePreset(themeId || record.theme_id).id;
    const defaults = buildDefaultThemeConfig(targetTheme, cal.id, cal.owner_id ?? null);
    return this.updateCalendarTheme(
      cal.id,
      {
        ...defaults,
        use_same_background_on_mobile: true,
      },
      actorUserId
    );
  }

  async uploadCalendarBackground(
    calendarId: string | undefined,
    device: 'desktop' | 'mobile',
    rawBuffer: Buffer,
    actorUserId?: string
  ): Promise<CalendarThemeConfig> {
    const { cal, record } = await this.getInternalThemeRecord(calendarId);
    const { webpBuffer, fallbackBuffer, mobileVariantBuffer } =
      await processBackgroundImageBuffers(rawBuffer, device);

    const ownerSeg = cal.owner_id || (actorUserId && actorUserId !== 'env-admin' ? actorUserId : 'shared');
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const baseDir = `backgrounds/${ownerSeg}/${cal.id}`;

    const webpPath = `${baseDir}/${device}-${uniqueSuffix}.webp`;
    const fallbackPath = `${baseDir}/${device}-${uniqueSuffix}.jpg`;
    const mobileVariantPath =
      device === 'desktop' && mobileVariantBuffer
        ? `${baseDir}/desktop-mobile-${uniqueSuffix}.webp`
        : null;

    const oldPaths =
      device === 'desktop'
        ? [
            record.background_image_path,
            record.background_image_fallback_path,
            record.background_image_mobile_variant_path,
          ].filter(Boolean)
        : [
            record.mobile_background_image_path,
            record.mobile_background_image_fallback_path,
          ].filter(Boolean);

    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      await ensurePrivateStorageBucket(sb, bucket);

      const { error: e1 } = await sb.storage
        .from(bucket)
        .upload(webpPath, webpBuffer, { contentType: 'image/webp', upsert: false });
      if (e1) throw new Error(e1.message);

      const { error: e2 } = await sb.storage
        .from(bucket)
        .upload(fallbackPath, fallbackBuffer, { contentType: 'image/jpeg', upsert: false });
      if (e2) throw new Error(e2.message);

      if (mobileVariantPath && mobileVariantBuffer) {
        await sb.storage
          .from(bucket)
          .upload(mobileVariantPath, mobileVariantBuffer, { contentType: 'image/webp', upsert: false });
      }

      if (oldPaths.length > 0) {
        await sb.storage.from(bucket).remove(oldPaths as string[]).catch(() => {});
      }

      const nextRecord: InternalThemeRecord = {
        ...record,
        background_type: 'image',
        ...(device === 'desktop'
          ? {
              background_image_path: webpPath,
              background_image_fallback_path: fallbackPath,
              background_image_mobile_variant_path: mobileVariantPath,
            }
          : {
              mobile_background_image_path: webpPath,
              mobile_background_image_fallback_path: fallbackPath,
              use_same_background_on_mobile: false,
            }),
        updated_at: new Date().toISOString(),
      };

      const patchFields =
        device === 'desktop'
          ? {
              background_type: 'image',
              background_image_path: webpPath,
              background_image_fallback_path: fallbackPath,
              background_image_mobile_variant_path: mobileVariantPath,
            }
          : {
              background_type: 'image',
              mobile_background_image_path: webpPath,
              mobile_background_image_fallback_path: fallbackPath,
              use_same_background_on_mobile: false,
            };

      const res = await sb
        .from('calendar_settings')
        .upsert({ calendar_id: cal.id, owner_id: cal.owner_id ?? null, ...patchFields }, { onConflict: 'calendar_id' })
        .select('*')
        .single();

      if (res.error && isMissingRelationError(res.error)) {
        await sb.from('settings').upsert(
          {
            calendar_id: cal.id,
            setting_key: 'theme_config',
            setting_value: nextRecord,
          },
          { onConflict: 'calendar_id,setting_key' }
        );
      } else if (res.error) {
        throw new Error(res.error.message);
      } else if (res.data) {
        Object.assign(nextRecord, res.data);
      }

      await this.logActivity(cal.id, actorUserId || null, 'background_uploaded', { device });
      return this.signThemeRecord(nextRecord, 'admin');
    }

    // Local storage write
    const writeFileRel = (rel: string, buf: Buffer) => {
      const abs = resolveSafeUploadPath(rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, buf);
    };

    writeFileRel(webpPath, webpBuffer);
    writeFileRel(fallbackPath, fallbackBuffer);
    if (mobileVariantPath && mobileVariantBuffer) {
      writeFileRel(mobileVariantPath, mobileVariantBuffer);
    }

    for (const oldRel of oldPaths) {
      if (oldRel) {
        try {
          const oldAbs = resolveSafeUploadPath(oldRel);
          if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
        } catch {
          // ignore cleanup failure
        }
      }
    }

    const db = readLocalDb();
    const current = db.calendarSettings?.[cal.id] || record;
    const updatedRecord: InternalThemeRecord = {
      ...current,
      background_type: 'image',
      ...(device === 'desktop'
        ? {
            background_image_path: webpPath,
            background_image_fallback_path: fallbackPath,
            background_image_mobile_variant_path: mobileVariantPath,
          }
        : {
            mobile_background_image_path: webpPath,
            mobile_background_image_fallback_path: fallbackPath,
            use_same_background_on_mobile: false,
          }),
      updated_at: new Date().toISOString(),
    };
    db.calendarSettings = { ...(db.calendarSettings || {}), [cal.id]: updatedRecord };
    writeLocalDb(db);

    await this.logActivity(cal.id, actorUserId || null, 'background_uploaded', { device });
    return this.signThemeRecord(updatedRecord, 'admin');
  }

  async deleteCalendarBackground(
    calendarId: string | undefined,
    device: 'desktop' | 'mobile',
    actorUserId?: string
  ): Promise<CalendarThemeConfig> {
    const { cal, record } = await this.getInternalThemeRecord(calendarId);
    const oldPaths =
      device === 'desktop'
        ? [
            record.background_image_path,
            record.background_image_fallback_path,
            record.background_image_mobile_variant_path,
          ].filter(Boolean)
        : [
            record.mobile_background_image_path,
            record.mobile_background_image_fallback_path,
          ].filter(Boolean);

    const sb = getSupabaseAdminClient();
    if (sb) {
      if (oldPaths.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(oldPaths as string[]).catch(() => {});
      }
      const nextRecord: InternalThemeRecord = {
        ...record,
        ...(device === 'desktop'
          ? {
              background_image_path: null,
              background_image_fallback_path: null,
              background_image_mobile_variant_path: null,
              background_type:
                record.background_type === 'image' ? 'theme' : record.background_type,
            }
          : {
              mobile_background_image_path: null,
              mobile_background_image_fallback_path: null,
              use_same_background_on_mobile: true,
            }),
        updated_at: new Date().toISOString(),
      };

      const patchFields =
        device === 'desktop'
          ? {
              background_image_path: null,
              background_image_fallback_path: null,
              background_image_mobile_variant_path: null,
              background_type: nextRecord.background_type,
            }
          : {
              mobile_background_image_path: null,
              mobile_background_image_fallback_path: null,
              use_same_background_on_mobile: true,
            };

      const res = await sb
        .from('calendar_settings')
        .update(patchFields)
        .eq('calendar_id', cal.id)
        .select('*')
        .maybeSingle();

      if (res.error && isMissingRelationError(res.error)) {
        await sb.from('settings').upsert(
          {
            calendar_id: cal.id,
            setting_key: 'theme_config',
            setting_value: nextRecord,
          },
          { onConflict: 'calendar_id,setting_key' }
        );
      } else if (res.data) {
        Object.assign(nextRecord, res.data);
      }
      return this.signThemeRecord(nextRecord, 'admin');
    }

    for (const oldRel of oldPaths) {
      if (oldRel) {
        try {
          const oldAbs = resolveSafeUploadPath(oldRel);
          if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
        } catch {
          // ignore
        }
      }
    }

    const db = readLocalDb();
    const current = db.calendarSettings?.[cal.id] || record;
    const nextRecord: InternalThemeRecord = {
      ...current,
      ...(device === 'desktop'
        ? {
            background_image_path: null,
            background_image_fallback_path: null,
            background_image_mobile_variant_path: null,
            background_type:
              current.background_type === 'image' ? 'theme' : current.background_type,
          }
        : {
            mobile_background_image_path: null,
            mobile_background_image_fallback_path: null,
            use_same_background_on_mobile: true,
          }),
      updated_at: new Date().toISOString(),
    };
    db.calendarSettings = { ...(db.calendarSettings || {}), [cal.id]: nextRecord };
    writeLocalDb(db);
    await this.logActivity(cal.id, actorUserId || null, 'background_deleted', { device });
    return this.signThemeRecord(nextRecord, 'admin');
  }

  async getBackgroundMediaFilePath(
    calendarId: string,
    variant: BackgroundMediaVariant
  ): Promise<string | null> {
    const { record } = await this.getInternalThemeRecord(calendarId);
    switch (variant) {
      case 'desktop-webp':
        return record.background_image_path;
      case 'desktop-fallback':
        return record.background_image_fallback_path;
      case 'desktop-mobile':
        return record.background_image_mobile_variant_path || record.background_image_path;
      case 'mobile-webp':
        return record.mobile_background_image_path;
      case 'mobile-fallback':
        return record.mobile_background_image_fallback_path;
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Private Family Invitations & Member Access Verification
  // ---------------------------------------------------------------------------
  async previewInvitation(rawToken: string): Promise<InvitationPreviewResponse> {
    const cleanToken = rawToken.trim();
    const tokenHash = sha256Hex(cleanToken);
    const sb = getSupabaseAdminClient();

    if (sb) {
      const { data: inv } = await sb
        .from('family_invitations')
        .select('id, calendar_id, invited_name, status, expires_at, revoked_at, max_uses, use_count')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      const cal = await this.ensureSupabaseCalendarSeeded(sb, inv?.calendar_id);

      if (!inv) {
        return {
          valid: false,
          reason: 'invalid',
          invited_name: '',
          calendar_title: cal.calendar_title,
          baby_name: cal.baby_name,
          calendar_year: cal.calendar_year,
          expires_at: null,
          max_uses: null,
          is_unlimited: false,
        };
      }

      const isUnlimited = inv.max_uses === null || inv.max_uses === undefined;
      let reason: InvitationPreviewResponse['reason'] = 'valid';
      if (inv.revoked_at || inv.status === 'revoked') {
        reason = 'revoked';
      } else if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
        reason = 'expired';
      } else if (!isUnlimited && inv.use_count >= inv.max_uses) {
        reason = 'exhausted';
      }

      return {
        valid: reason === 'valid',
        reason,
        invited_name: inv.invited_name || '',
        calendar_title: cal.calendar_title,
        baby_name: cal.baby_name,
        calendar_year: cal.calendar_year,
        expires_at: inv.expires_at,
        max_uses: isUnlimited ? null : inv.max_uses,
        is_unlimited: isUnlimited,
      };
    }

    const db = readLocalDb();
    const inv = (db.familyInvitations || []).find((i) => i.token_hash === tokenHash);
    const cal = this.resolveLocalCalendar(db, inv?.calendar_id);
    if (!inv) {
      return {
        valid: false,
        reason: 'invalid',
        invited_name: '',
        calendar_title: cal.calendar_title,
        baby_name: cal.baby_name,
        calendar_year: cal.calendar_year,
        expires_at: null,
        max_uses: null,
        is_unlimited: false,
      };
    }

    const maxUsesVal = typeof inv.max_uses === 'number' ? inv.max_uses : null;
    const isUnlimited = maxUsesVal === null;
    let reason: InvitationPreviewResponse['reason'] = 'valid';
    if (inv.revoked_at || inv.status === 'revoked') {
      reason = 'revoked';
    } else if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
      reason = 'expired';
    } else if (maxUsesVal !== null && inv.use_count >= maxUsesVal) {
      reason = 'exhausted';
    }

    return {
      valid: reason === 'valid',
      reason,
      invited_name: inv.invited_name || '',
      calendar_title: cal.calendar_title,
      baby_name: cal.baby_name,
      calendar_year: cal.calendar_year,
      expires_at: inv.expires_at,
      max_uses: maxUsesVal,
      is_unlimited: isUnlimited,
    };
  }

  async acceptInvitation(
    rawToken: string,
    authenticatedUser?: UserProfile | null,
    preferredName?: string | null
  ): Promise<{
    calendarId: string;
    invitationId: string;
    memberId: string;
    invitedName: string;
  }> {
    const cleanToken = rawToken.trim();
    const tokenHash = sha256Hex(cleanToken);
    const now = new Date().toISOString();
    const cleanPreferred = (preferredName || '').trim().slice(0, 120);
    const cleanProfileName = (authenticatedUser?.full_name || '').trim();
    const sb = getSupabaseAdminClient();

    if (sb) {
      const validUserId =
        authenticatedUser?.id && authenticatedUser.id !== 'env-admin'
          ? authenticatedUser.id
          : null;

      // Primary path: Row-locked PostgreSQL transaction via accept_family_invitation_atomic RPC
      const rpcRes = await sb.rpc('accept_family_invitation_atomic', {
        p_token_hash: tokenHash,
        p_user_id: validUserId,
        p_preferred_name: cleanPreferred || null,
        p_profile_name: cleanProfileName || null,
        p_user_email: authenticatedUser?.email || null,
      });

      const rpcMissing =
        rpcRes.error &&
        (rpcRes.error.code === 'PGRST202' ||
          rpcRes.error.code === '42883' ||
          rpcRes.error.message?.toLowerCase().includes('accept_family_invitation_atomic'));

      if (!rpcMissing) {
        if (rpcRes.error) {
          throw new Error(rpcRes.error.message);
        }
        const payload = (rpcRes.data || {}) as {
          ok?: boolean;
          error_code?: string;
          calendar_id?: string;
          invitation_id?: string;
          member_id?: string;
          invited_name?: string;
        };
        if (!payload.ok) {
          if (payload.error_code === 'INVITE_REVOKED') {
            throw new Error('This invitation link has been revoked by the parents.');
          }
          if (payload.error_code === 'INVITE_EXPIRED') {
            throw new Error('This invitation link has expired.');
          }
          if (payload.error_code === 'INVITE_EXHAUSTED') {
            throw new Error('This invitation link has reached its maximum number of uses.');
          }
          throw new Error('This invitation link is invalid.');
        }

        const calId = payload.calendar_id || '';
        const invId = payload.invitation_id || '';
        const memId = payload.member_id || '';
        const finalName = payload.invited_name || 'Family Member';

        await this.logActivity(calId, validUserId, 'invitation_accepted', {
          invitationId: invId,
          invitedName: finalName,
          usedCustomName: Boolean(cleanPreferred),
        });

        return {
          calendarId: calId,
          invitationId: invId,
          memberId: memId,
          invitedName: finalName,
        };
      }

      // Optimistic Compare-And-Swap fallback when migration 008 RPC is pending
      for (let attempt = 0; attempt < 6; attempt++) {
        const { data: inv } = await sb
          .from('family_invitations')
          .select('*')
          .eq('token_hash', tokenHash)
          .maybeSingle();

        if (!inv) {
          throw new Error('This invitation link is invalid.');
        }

        if (inv.revoked_at || inv.status === 'revoked') {
          throw new Error('This invitation link has been revoked by the parents.');
        }
        if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
          await sb.from('family_invitations').update({ status: 'expired' }).eq('id', inv.id);
          throw new Error('This invitation link has expired.');
        }

        const isUnlimited = inv.max_uses === null || inv.max_uses === undefined;
        const currentUses = Number(inv.use_count || 0);
        if (!isUnlimited && currentUses >= inv.max_uses) {
          throw new Error('This invitation link has reached its maximum number of uses.');
        }

        let claimQuery = sb
          .from('family_invitations')
          .update({
            status: 'accepted',
            accepted_at: inv.accepted_at || now,
            last_used_at: now,
            use_count: currentUses + 1,
          })
          .eq('id', inv.id)
          .eq('use_count', currentUses)
          .is('revoked_at', null);

        if (!isUnlimited) {
          claimQuery = claimQuery.lt('use_count', inv.max_uses);
        }

        const { data: claimedRows, error: claimErr } = await claimQuery.select('id');
        if (claimErr) {
          throw new Error(claimErr.message);
        }
        if (!claimedRows || claimedRows.length === 0) {
          continue; // Concurrent update won the race; re-read & validate
        }

        const cal = await this.ensureSupabaseCalendarSeeded(sb, inv.calendar_id);
        const memberEmail = (authenticatedUser?.email || inv.invited_email || '').trim();

        let existingMember: { id: string; member_name: string | null } | null = null;
        if (validUserId) {
          const { data: memRow } = await sb
            .from('calendar_members')
            .select('id, member_name')
            .eq('calendar_id', cal.id)
            .eq('user_id', validUserId)
            .is('revoked_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          existingMember = memRow;
        }

        const existingName = (existingMember?.member_name || '').trim();
        const memberName =
          cleanPreferred || cleanProfileName || existingName || 'Family Member';
        let memberId = '';

        if (existingMember) {
          memberId = existingMember.id;
          await sb
            .from('calendar_members')
            .update({
              invitation_id: inv.id,
              last_access_at: now,
              member_name: memberName,
              ...(memberEmail ? { member_email: memberEmail } : {}),
              access_status: 'active',
            })
            .eq('id', existingMember.id);
        } else {
          const { data: createdMember, error: memErr } = await sb
            .from('calendar_members')
            .insert({
              calendar_id: cal.id,
              user_id: validUserId,
              invitation_id: inv.id,
              member_name: memberName,
              member_email: memberEmail,
              role: 'family_member',
              access_status: 'active',
              last_access_at: now,
            })
            .select('id')
            .single();
          if (memErr || !createdMember) {
            throw new Error(memErr?.message || 'Failed to register family access');
          }
          memberId = createdMember.id;
        }

        await this.logActivity(cal.id, validUserId, 'invitation_accepted', {
          invitationId: inv.id,
          invitedName: memberName,
          usedCustomName: Boolean(cleanPreferred),
        });

        return {
          calendarId: cal.id,
          invitationId: inv.id,
          memberId,
          invitedName: memberName,
        };
      }

      throw new Error('This invitation link has reached its maximum number of uses.');
    }

    // Local mode (mutex-serialized for atomic concurrency safety)
    return withLocalInviteLock(() => {
      const db = readLocalDb();
      const inv = (db.familyInvitations || []).find((i) => i.token_hash === tokenHash);
      if (!inv) {
        throw new Error('This invitation link is invalid.');
      }
      const cal = this.resolveLocalCalendar(db, inv.calendar_id);
      if (inv.revoked_at || inv.status === 'revoked') {
        throw new Error('This invitation link has been revoked by the parents.');
      }
      if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
        inv.status = 'expired';
        writeLocalDb(db);
        throw new Error('This invitation link has expired.');
      }
      const isUnlimited = inv.max_uses === null || inv.max_uses === undefined;
      if (!isUnlimited && inv.use_count >= inv.max_uses!) {
        throw new Error('This invitation link has reached its maximum number of uses.');
      }

      inv.status = 'accepted';
      inv.accepted_at = inv.accepted_at || now;
      inv.last_used_at = now;
      inv.use_count = (inv.use_count || 0) + 1;

      const memberEmail = (authenticatedUser?.email || inv.invited_email || '').trim();
      const existingMem = authenticatedUser?.id
        ? (db.members || []).find(
            (m) =>
              m.calendar_id === cal.id &&
              m.user_id === authenticatedUser.id &&
              !m.revoked_at
          )
        : undefined;

      const existingName = (existingMem?.member_name || '').trim();
      const memberName =
        cleanPreferred || cleanProfileName || existingName || 'Family Member';

      let memberId = '';
      if (existingMem) {
        memberId = existingMem.id;
        existingMem.invitation_id = inv.id;
        existingMem.last_access_at = now;
        existingMem.access_status = 'active';
        existingMem.member_name = memberName;
        if (memberEmail) {
          existingMem.member_email = memberEmail;
        }
      } else {
        memberId = crypto.randomUUID();
        db.members = [
          ...(db.members || []),
          {
            id: memberId,
            calendar_id: cal.id,
            user_id: authenticatedUser?.id || null,
            invitation_id: inv.id,
            member_name: memberName,
            member_email: memberEmail,
            role: 'family_member',
            can_customize_theme: false,
            access_status: 'active',
            last_access_at: now,
            revoked_at: null,
            created_at: now,
          },
        ];
      }

      db.activityLogs = [
        {
          id: crypto.randomUUID(),
          user_id: authenticatedUser?.id || null,
          calendar_id: cal.id,
          action: 'invitation_accepted',
          details: {
            invitationId: inv.id,
            invitedName: memberName,
            usedCustomName: Boolean(cleanPreferred),
          },
          created_at: now,
        },
        ...(db.activityLogs || []),
      ].slice(0, 100);

      writeLocalDb(db);
      return {
        calendarId: cal.id,
        invitationId: inv.id,
        memberId,
        invitedName: memberName,
      };
    });
  }

  /**
   * Server-side session revocation check executed on every protected calendar/media request.
   */
  async verifyActiveInviteSession(
    calendarId: string,
    invitationId?: string,
    memberId?: string
  ): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);

      if (invitationId) {
        const { data: inv } = await sb
          .from('family_invitations')
          .select('id, status, revoked_at, expires_at')
          .eq('id', invitationId)
          .eq('calendar_id', cal.id)
          .maybeSingle();
        if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
        if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
      }

      if (memberId) {
        const { data: mem } = await sb
          .from('calendar_members')
          .select('id, access_status, revoked_at')
          .eq('id', memberId)
          .eq('calendar_id', cal.id)
          .maybeSingle();
        if (!mem || mem.revoked_at || mem.access_status !== 'active') return false;
        await sb.from('calendar_members').update({ last_access_at: nowIso }).eq('id', mem.id);
      }

      return Boolean(invitationId || memberId);
    }

    const db = readLocalDb();
    const list = db.calendars && db.calendars.length > 0 ? db.calendars : [db.calendar];
    if (!list.some((c) => c.id === calendarId)) return false;

    if (invitationId) {
      const inv = (db.familyInvitations || []).find(
        (i) => i.id === invitationId && i.calendar_id === calendarId
      );
      if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
      if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
    }

    if (memberId) {
      const mem = (db.members || []).find(
        (m) => m.id === memberId && m.calendar_id === calendarId
      );
      if (!mem || mem.revoked_at || mem.access_status !== 'active') return false;
      mem.last_access_at = nowIso;
      writeLocalDb(db);
    }

    return Boolean(invitationId || memberId);
  }

  // ---------------------------------------------------------------------------
  // Signed Media URLs & Admin Day Operations
  // ---------------------------------------------------------------------------
  async getSignedUrlForDay(
    day: CalendarDayAdmin,
    scope: 'public' | 'admin'
  ): Promise<{ photo_url: string | null; thumbnail_url: string | null }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      let photo_url: string | null = null;
      let thumbnail_url: string | null = null;
      if (day.storage_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(day.storage_path, 900);
        photo_url = data?.signedUrl || null;
      }
      if (day.thumbnail_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(day.thumbnail_path, 900);
        thumbnail_url = data?.signedUrl || null;
      }
      return { photo_url, thumbnail_url };
    }

    return {
      photo_url: day.storage_path ? signMediaUrl(day.id, 'full', day.storage_path, scope) : null,
      thumbnail_url: day.thumbnail_path ? signMediaUrl(day.id, 'thumb', day.thumbnail_path, scope) : null,
    };
  }

  async getAdminDays(calendarId?: string): Promise<CalendarDayAdmin[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data, error } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id)
        .order('day_number', { ascending: true });
      if (error) throw new Error(error.message);
      const rows = (data || []) as CalendarDayAdmin[];
      return Promise.all(
        rows.map(async (row) => {
          const urls = await this.getSignedUrlForDay(row, 'admin');
          return { ...row, ...urls };
        })
      );
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const sorted = db.days
      .filter((d) => d.calendar_id === cal.id)
      .sort((a, b) => a.day_number - b.day_number);
    return Promise.all(
      sorted.map(async (row) => {
        const urls = await this.getSignedUrlForDay(row, 'admin');
        return { ...row, ...urls };
      })
    );
  }

  async getAdminDayById(dayId: string): Promise<CalendarDayAdmin | null> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data } = await sb.from('calendar_days').select('*').eq('id', dayId).maybeSingle();
      return (data as CalendarDayAdmin) || null;
    }
    const db = readLocalDb();
    return db.days.find((d) => d.id === dayId) || null;
  }

  async getDashboardStats(calendarId?: string): Promise<DashboardStats> {
    const [days, invitations, members] = await Promise.all([
      this.getAdminDays(calendarId),
      this.listFamilyInvitations(calendarId),
      this.listCalendarMembers(calendarId),
    ]);
    const totalDays = days.length;
    const uploadedPhotos = days.filter((d) => Boolean(d.storage_path)).length;
    const publishedDays = days.filter((d) => d.status === 'published').length;
    const scheduledDays = days.filter((d) => d.status === 'scheduled').length;
    const draftDays = days.filter((d) => d.status === 'draft').length;
    const emptyDays = days.filter((d) => d.status === 'empty').length;
    const readyCount = publishedDays + scheduledDays;
    const completionPercent = totalDays > 0 ? Math.round((readyCount / totalDays) * 100) : 0;

    const invitedMembersCount = invitations.filter((i) => i.status !== 'revoked').length;
    const acceptedInvitationsCount = invitations.filter((i) => i.status === 'accepted').length;
    const activeMembersCount = members.filter((m) => m.access_status === 'active').length;

    return {
      totalDays,
      uploadedPhotos,
      publishedDays,
      scheduledDays,
      draftDays,
      emptyDays,
      completionPercent,
      invitedMembersCount,
      acceptedInvitationsCount,
      activeMembersCount,
      storageBackend: isSupabaseBackendConfigured() ? 'supabase' : 'local',
    };
  }

  async updateDayContent(
    dayNumber: number,
    updates: {
      photo_title?: string;
      message?: string;
      caption?: string;
      scheduled_date?: string;
      status?: DayStatus;
    },
    actorUserId?: string,
    calendarId?: string
  ): Promise<CalendarDayAdmin> {
    const sb = getSupabaseAdminClient();
    const now = new Date().toISOString();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: existing } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id)
        .eq('day_number', dayNumber)
        .single();
      if (!existing) throw new Error('Calendar day not found');

      const nextStatus = updates.status ?? existing.status;
      const published_at =
        nextStatus === 'published' ? existing.published_at || now : existing.published_at;

      const { data: updated, error } = await sb
        .from('calendar_days')
        .update({
          photo_title: updates.photo_title ?? existing.photo_title,
          message: updates.message ?? existing.message,
          caption: updates.caption ?? existing.caption,
          scheduled_date: updates.scheduled_date ?? existing.scheduled_date,
          status: nextStatus,
          published_at,
        })
        .eq('id', existing.id)
        .select('*')
        .single();

      if (error || !updated) throw new Error(error?.message || 'Failed to update day');
      await this.logActivity(cal.id, actorUserId || null, 'day_updated', {
        dayNumber,
        status: nextStatus,
      });
      const urls = await this.getSignedUrlForDay(updated as CalendarDayAdmin, 'admin');
      return { ...(updated as CalendarDayAdmin), ...urls };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const day = db.days.find((d) => d.calendar_id === cal.id && d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    if (updates.photo_title !== undefined) day.photo_title = updates.photo_title;
    if (updates.message !== undefined) day.message = updates.message;
    if (updates.caption !== undefined) day.caption = updates.caption;
    if (updates.scheduled_date !== undefined) day.scheduled_date = updates.scheduled_date;
    if (updates.status !== undefined) {
      day.status = updates.status;
      if (updates.status === 'published' && !day.published_at) {
        day.published_at = now;
      }
    }
    day.updated_at = now;
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: actorUserId || null,
        calendar_id: cal.id,
        action: 'day_updated',
        details: { dayNumber, status: day.status },
        created_at: now,
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);
    const urls = await this.getSignedUrlForDay(day, 'admin');
    return { ...day, ...urls };
  }

  async uploadDayPhoto(
    dayNumber: number,
    rawBuffer: Buffer,
    metadata?: {
      photo_title?: string;
      message?: string;
      caption?: string;
      status?: DayStatus;
      allowDuplicate?: boolean;
    },
    actorUserId?: string,
    calendarId?: string
  ): Promise<{ day: CalendarDayAdmin; duplicateOfDay: number | null }> {
    const { fullBuffer, thumbBuffer, fileHash } = await processImageBuffers(rawBuffer);
    const now = new Date().toISOString();
    const uniqueSuffix = crypto.randomBytes(6).toString('hex');

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const fullStoragePath = `${cal.id}/day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${uniqueSuffix}-full.jpg`;
      const thumbStoragePath = `${cal.id}/day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${uniqueSuffix}-thumb.jpg`;

      const { data: allDays } = await sb
        .from('calendar_days')
        .select('day_number, file_hash, id, storage_path, thumbnail_path, status, published_at')
        .eq('calendar_id', cal.id);

      const dup = (allDays || []).find(
        (d) => d.file_hash === fileHash && d.day_number !== dayNumber
      );
      if (dup && !metadata?.allowDuplicate) {
        throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
      }

      const target = (allDays || []).find((d) => d.day_number === dayNumber);
      if (!target) throw new Error('Calendar day not found');

      const bucket = getStorageBucketName();
      await ensurePrivateStorageBucket(sb, bucket);
      const { error: up1 } = await sb.storage.from(bucket).upload(fullStoragePath, fullBuffer, {
        contentType: 'image/jpeg',
        upsert: false,
      });
      if (up1) throw new Error(up1.message);

      const { error: up2 } = await sb.storage.from(bucket).upload(thumbStoragePath, thumbBuffer, {
        contentType: 'image/jpeg',
        upsert: false,
      });
      if (up2) throw new Error(up2.message);

      const toRemove = [target.storage_path, target.thumbnail_path].filter(Boolean) as string[];
      if (toRemove.length > 0) {
        await sb.storage.from(bucket).remove(toRemove);
      }

      const nextStatus: DayStatus =
        metadata?.status || (target.status === 'empty' ? 'draft' : (target.status as DayStatus));
      const updatePayload: Record<string, unknown> = {
        storage_path: fullStoragePath,
        thumbnail_path: thumbStoragePath,
        file_hash: fileHash,
        status: nextStatus,
        published_at: nextStatus === 'published' ? target.published_at || now : target.published_at,
      };
      if (metadata?.photo_title !== undefined) updatePayload.photo_title = metadata.photo_title;
      if (metadata?.message !== undefined) updatePayload.message = metadata.message;
      if (metadata?.caption !== undefined) updatePayload.caption = metadata.caption;

      const { data: updated, error } = await sb
        .from('calendar_days')
        .update(updatePayload)
        .eq('id', target.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to save photo record');

      await this.logActivity(cal.id, actorUserId || null, 'photo_uploaded', {
        dayNumber,
        status: nextStatus,
      });

      const urls = await this.getSignedUrlForDay(updated as CalendarDayAdmin, 'admin');
      return {
        day: { ...(updated as CalendarDayAdmin), ...urls },
        duplicateOfDay: dup ? dup.day_number : null,
      };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const fullStoragePath = `${cal.id}/day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${uniqueSuffix}-full.jpg`;
    const thumbStoragePath = `${cal.id}/day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${uniqueSuffix}-thumb.jpg`;

    const calDays = db.days.filter((d) => d.calendar_id === cal.id);
    const dup = calDays.find((d) => d.file_hash === fileHash && d.day_number !== dayNumber);
    if (dup && !metadata?.allowDuplicate) {
      throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
    }

    const day = calDays.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    const fullAbs = resolveSafeUploadPath(fullStoragePath);
    const thumbAbs = resolveSafeUploadPath(thumbStoragePath);
    fs.mkdirSync(path.dirname(fullAbs), { recursive: true });
    fs.writeFileSync(fullAbs, fullBuffer);
    fs.writeFileSync(thumbAbs, thumbBuffer);

    for (const oldPath of [day.storage_path, day.thumbnail_path]) {
      if (oldPath) {
        try {
          const oldAbs = resolveSafeUploadPath(oldPath);
          if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
        } catch {
          // ignore
        }
      }
    }

    day.storage_path = fullStoragePath;
    day.thumbnail_path = thumbStoragePath;
    day.file_hash = fileHash;
    if (metadata?.photo_title !== undefined) day.photo_title = metadata.photo_title;
    if (metadata?.message !== undefined) day.message = metadata.message;
    if (metadata?.caption !== undefined) day.caption = metadata.caption;

    const nextStatus: DayStatus =
      metadata?.status || (day.status === 'empty' ? 'draft' : day.status);
    day.status = nextStatus;
    if (nextStatus === 'published' && !day.published_at) {
      day.published_at = now;
    }
    day.updated_at = now;
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: actorUserId || null,
        calendar_id: cal.id,
        action: 'photo_uploaded',
        details: { dayNumber, status: nextStatus },
        created_at: now,
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);

    const urls = await this.getSignedUrlForDay(day, 'admin');
    return { day: { ...day, ...urls }, duplicateOfDay: dup ? dup.day_number : null };
  }

  async deleteDayPhoto(
    dayNumber: number,
    actorUserId?: string,
    calendarId?: string
  ): Promise<CalendarDayAdmin> {
    const sb = getSupabaseAdminClient();
    const now = new Date().toISOString();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: day } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id)
        .eq('day_number', dayNumber)
        .single();
      if (!day) throw new Error('Calendar day not found');

      const toRemove = [day.storage_path, day.thumbnail_path].filter(Boolean) as string[];
      if (toRemove.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(toRemove);
      }

      const nextStatus: DayStatus = day.message?.trim() ? 'draft' : 'empty';
      const { data: updated, error } = await sb
        .from('calendar_days')
        .update({
          storage_path: null,
          thumbnail_path: null,
          file_hash: null,
          status: nextStatus,
        })
        .eq('id', day.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to delete photo');
      await this.logActivity(cal.id, actorUserId || null, 'photo_deleted', { dayNumber });
      return { ...(updated as CalendarDayAdmin), photo_url: null, thumbnail_url: null };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const day = db.days.find((d) => d.calendar_id === cal.id && d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    for (const oldPath of [day.storage_path, day.thumbnail_path]) {
      if (oldPath) {
        try {
          const oldAbs = resolveSafeUploadPath(oldPath);
          if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
        } catch {
          // ignore
        }
      }
    }

    day.storage_path = null;
    day.thumbnail_path = null;
    day.file_hash = null;
    day.photo_url = null;
    day.thumbnail_url = null;
    day.status = day.message.trim() ? 'draft' : 'empty';
    day.updated_at = now;
    writeLocalDb(db);
    return { ...day };
  }

  async resetDayContent(
    dayNumber: number,
    actorUserId?: string,
    calendarId?: string
  ): Promise<CalendarDayAdmin> {
    await this.deleteDayPhoto(dayNumber, actorUserId, calendarId);
    return this.updateDayContent(
      dayNumber,
      {
        photo_title: '',
        message: '',
        caption: '',
        status: 'empty',
      },
      actorUserId,
      calendarId
    );
  }

  async updateSettings(
    input: {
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
    },
    actorUserId?: string,
    calendarId?: string
  ): Promise<CalendarSettings> {
    const now = new Date().toISOString();
    const safeTz = input.timezone ? normalizeTimezone(input.timezone) : undefined;
    const sb = getSupabaseAdminClient();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const patch: Record<string, unknown> = {
        baby_name: input.baby_name ?? cal.baby_name,
        calendar_title: input.calendar_title ?? cal.calendar_title,
        calendar_year: input.calendar_year ?? cal.calendar_year,
        start_date: input.start_date ?? cal.start_date,
        end_date: input.end_date ?? cal.end_date,
        timezone: safeTz ?? cal.timezone,
        total_days: input.total_days ?? cal.total_days,
        hero_title: input.hero_title ?? cal.hero_title,
        hero_subtitle: input.hero_subtitle ?? cal.hero_subtitle,
        countdown_visible: input.countdown_visible ?? cal.countdown_visible,
        music_enabled: input.music_enabled ?? cal.music_enabled,
        snow_enabled: input.snow_enabled ?? cal.snow_enabled,
        public_calendar_enabled: input.public_calendar_enabled ?? cal.public_calendar_enabled,
        access_mode: input.access_mode ?? cal.access_mode,
      };
      if (input.new_family_password && input.new_family_password.trim().length > 0) {
        patch.family_password_hash = hashSecret(input.new_family_password.trim());
      }

      const { data: updated, error } = await sb
        .from('calendars')
        .update(patch)
        .eq('id', cal.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to update settings');

      const targetStart = (updated as InternalCalendarRecord).start_date;
      const targetTotal = Math.min(31, Math.max(1, (updated as InternalCalendarRecord).total_days));
      if (
        (input.start_date && input.start_date !== cal.start_date) ||
        (input.total_days !== undefined && input.total_days !== cal.total_days)
      ) {
        for (let d = 1; d <= targetTotal; d++) {
          await sb.from('calendar_days').upsert(
            {
              calendar_id: cal.id,
              day_number: d,
              scheduled_date: computeScheduledDate(targetStart, d),
            },
            { onConflict: 'calendar_id,day_number' }
          );
        }
        await sb
          .from('calendar_days')
          .delete()
          .eq('calendar_id', cal.id)
          .gt('day_number', targetTotal);
      }

      await this.logActivity(cal.id, actorUserId || null, 'settings_updated', {
        accessMode: (updated as InternalCalendarRecord).access_mode,
      });

      const { family_password_hash, ...rest } = updated as InternalCalendarRecord;
      return { ...rest, has_family_password: Boolean(family_password_hash) };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const prevStart = cal.start_date;
    if (input.baby_name !== undefined) cal.baby_name = input.baby_name;
    if (input.calendar_title !== undefined) cal.calendar_title = input.calendar_title;
    if (input.calendar_year !== undefined) cal.calendar_year = input.calendar_year;
    if (input.start_date !== undefined) cal.start_date = input.start_date;
    if (input.end_date !== undefined) cal.end_date = input.end_date;
    if (safeTz !== undefined) cal.timezone = safeTz;
    if (input.total_days !== undefined) cal.total_days = Math.min(31, Math.max(1, input.total_days));
    if (input.hero_title !== undefined) cal.hero_title = input.hero_title;
    if (input.hero_subtitle !== undefined) cal.hero_subtitle = input.hero_subtitle;
    if (input.countdown_visible !== undefined) cal.countdown_visible = input.countdown_visible;
    if (input.music_enabled !== undefined) cal.music_enabled = input.music_enabled;
    if (input.snow_enabled !== undefined) cal.snow_enabled = input.snow_enabled;
    if (input.public_calendar_enabled !== undefined) {
      cal.public_calendar_enabled = input.public_calendar_enabled;
    }
    if (input.access_mode !== undefined) cal.access_mode = input.access_mode;
    if (input.new_family_password && input.new_family_password.trim().length > 0) {
      cal.family_password_hash = hashSecret(input.new_family_password.trim());
    }
    cal.updated_at = now;

    for (let d = 1; d <= cal.total_days; d++) {
      let day = db.days.find((x) => x.calendar_id === cal.id && x.day_number === d);
      if (!day) {
        day = {
          id: crypto.randomUUID(),
          calendar_id: cal.id,
          day_number: d,
          scheduled_date: computeScheduledDate(cal.start_date, d),
          storage_path: null,
          thumbnail_path: null,
          file_hash: null,
          photo_url: null,
          thumbnail_url: null,
          photo_title: '',
          message: '',
          caption: '',
          status: 'empty',
          published_at: null,
          created_at: now,
          updated_at: now,
        };
        db.days.push(day);
      } else if (input.start_date && input.start_date !== prevStart) {
        day.scheduled_date = computeScheduledDate(cal.start_date, d);
        day.updated_at = now;
      }
    }
    db.days = db.days.filter((d) => d.calendar_id !== cal.id || d.day_number <= cal.total_days);
    writeLocalDb(db);
    const { family_password_hash, ...rest } = cal;
    return { ...rest, has_family_password: Boolean(family_password_hash) };
  }

  // ---------------------------------------------------------------------------
  // Family Invitations Management (No plaintext tokens stored!)
  // ---------------------------------------------------------------------------
  async listFamilyInvitations(calendarId?: string): Promise<FamilyInvitationRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data, error } = await sb
        .from('family_invitations')
        .select(
          'id, calendar_id, invited_name, invited_email, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .eq('calendar_id', cal.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return ((data || []) as FamilyInvitationRecord[]).map((row) => ({
        ...row,
        status: computeEffectiveInvitationStatus(row),
      }));
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    return [...(db.familyInvitations || [])]
      .filter((i) => i.calendar_id === cal.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ token_hash: _h, created_by: _cb, ...rest }) => ({
        ...rest,
        status: computeEffectiveInvitationStatus(rest),
      }));
  }

  async createFamilyInvitation(input: {
    calendar_id?: string;
    invited_name?: string;
    invited_email?: string;
    expires_in_days?: number | null;
    max_uses?: number | null;
    created_by?: string;
  }): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const now = new Date().toISOString();
    const invitedName = (input.invited_name || '').trim() || 'Family & Friends';
    const invitedEmail = (input.invited_email || '').trim().toLowerCase();

    let maxUses: number | null;
    if (input.max_uses === null) {
      maxUses = null;
    } else if (input.max_uses === undefined) {
      maxUses = 10;
    } else {
      const parsed = Number(input.max_uses);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000) {
        throw new Error('Max uses must be a whole number of at least 1, or Unlimited.');
      }
      maxUses = parsed;
    }

    const expiresAt =
      input.expires_in_days && input.expires_in_days > 0
        ? new Date(Date.now() + input.expires_in_days * 86400 * 1000).toISOString()
        : null;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, input.calendar_id);
      const validCreatedBy =
        input.created_by && input.created_by !== 'env-admin' ? input.created_by : null;

      const { data, error } = await sb
        .from('family_invitations')
        .insert({
          calendar_id: cal.id,
          invited_name: invitedName,
          invited_email: invitedEmail,
          token_hash: tokenHash,
          token_prefix: tokenPrefix,
          created_by: validCreatedBy,
          status: 'pending',
          expires_at: expiresAt,
          max_uses: maxUses,
          use_count: 0,
        })
        .select(
          'id, calendar_id, invited_name, invited_email, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .single();
      if (error || !data) throw new Error(error?.message || 'Failed to create invitation');

      await this.logActivity(cal.id, validCreatedBy, 'invitation_created', {
        invitedName,
        invitedEmail,
        maxUses,
      });

      return { invitation: data as FamilyInvitationRecord, rawToken };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, input.calendar_id);
    const record: InternalInvitationRecord = {
      id: crypto.randomUUID(),
      calendar_id: cal.id,
      invited_name: invitedName,
      invited_email: invitedEmail,
      token_hash: tokenHash,
      token_prefix: tokenPrefix,
      created_by: input.created_by || null,
      status: 'pending',
      expires_at: expiresAt,
      accepted_at: null,
      revoked_at: null,
      max_uses: maxUses,
      use_count: 0,
      last_used_at: null,
      created_at: now,
    };
    db.familyInvitations = [record, ...(db.familyInvitations || [])];
    writeLocalDb(db);
    const { token_hash: _h, created_by: _cb, ...rest } = record;
    return { invitation: rest, rawToken };
  }

  async resendFamilyInvitation(
    invitationId: string,
    actorUserId?: string,
    calendarId?: string
  ): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const sb = getSupabaseAdminClient();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: existing } = await sb
        .from('family_invitations')
        .select('*')
        .eq('id', invitationId)
        .eq('calendar_id', cal.id)
        .single();
      if (!existing) throw new Error('Invitation not found');

      const nextExpiresAt =
        existing.expires_at && new Date(existing.expires_at).getTime() <= Date.now()
          ? new Date(Date.now() + 30 * 86400 * 1000).toISOString()
          : existing.expires_at;

      const { data: updated, error } = await sb
        .from('family_invitations')
        .update({
          token_hash: tokenHash,
          token_prefix: tokenPrefix,
          status: 'pending',
          revoked_at: null,
          expires_at: nextExpiresAt,
        })
        .eq('id', invitationId)
        .select(
          'id, calendar_id, invited_name, invited_email, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to regenerate invitation');

      await this.logActivity(cal.id, actorUserId || null, 'invitation_resent', {
        invitationId,
        invitedName: existing.invited_name,
      });

      return { invitation: updated as FamilyInvitationRecord, rawToken };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const inv = (db.familyInvitations || []).find(
      (i) => i.id === invitationId && i.calendar_id === cal.id
    );
    if (!inv) throw new Error('Invitation not found');
    inv.token_hash = tokenHash;
    inv.token_prefix = tokenPrefix;
    inv.status = 'pending';
    inv.revoked_at = null;
    if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
      inv.expires_at = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    }
    writeLocalDb(db);
    const { token_hash: _h, created_by: _cb, ...rest } = inv;
    return { invitation: rest, rawToken };
  }

  async revokeFamilyInvitation(
    invitationId: string,
    actorUserId?: string,
    calendarId?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { error } = await sb
        .from('family_invitations')
        .update({ status: 'revoked', revoked_at: now })
        .eq('id', invitationId)
        .eq('calendar_id', cal.id);
      if (error) throw new Error(error.message);

      await sb
        .from('calendar_members')
        .update({ access_status: 'revoked', revoked_at: now })
        .eq('invitation_id', invitationId)
        .eq('calendar_id', cal.id);

      await this.logActivity(cal.id, actorUserId || null, 'invitation_revoked', { invitationId });
      return;
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const inv = (db.familyInvitations || []).find(
      (i) => i.id === invitationId && i.calendar_id === cal.id
    );
    if (!inv) throw new Error('Invitation not found');
    inv.status = 'revoked';
    inv.revoked_at = now;
    for (const mem of db.members || []) {
      if (mem.invitation_id === invitationId) {
        mem.access_status = 'revoked';
        mem.revoked_at = now;
      }
    }
    writeLocalDb(db);
  }

  // ---------------------------------------------------------------------------
  // Family Members Management
  // ---------------------------------------------------------------------------
  async listCalendarMembers(calendarId?: string): Promise<CalendarMemberRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const [{ data: members, error }, { data: invs }] = await Promise.all([
        sb
          .from('calendar_members')
          .select('*')
          .eq('calendar_id', cal.id)
          .order('created_at', { ascending: false }),
        sb
          .from('family_invitations')
          .select('id, token_prefix, status, revoked_at, expires_at, use_count, max_uses')
          .eq('calendar_id', cal.id),
      ]);
      if (error) throw new Error(error.message);

      const userIds = Array.from(
        new Set(
          ((members || []) as CalendarMemberRecord[])
            .map((m) => m.user_id)
            .filter((uid): uid is string => Boolean(uid))
        )
      );
      let profileNameMap = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: profiles } = await sb
          .from('profiles')
          .select('id, full_name')
          .in('id', userIds);
        profileNameMap = new Map(
          ((profiles || []) as Array<{ id: string; full_name: string }>).map((p) => [
            p.id,
            p.full_name || '',
          ])
        );
      }

      const invMap = new Map((invs || []).map((i) => [i.id, i]));
      return ((members || []) as CalendarMemberRecord[]).map((m) => {
        const inv = m.invitation_id ? invMap.get(m.invitation_id) : null;
        return {
          ...m,
          account_name: m.user_id ? profileNameMap.get(m.user_id) || null : null,
          can_customize_theme: Boolean(m.can_customize_theme),
          invitation_prefix: inv?.token_prefix || null,
          invitation_status: inv ? computeEffectiveInvitationStatus(inv) : null,
        };
      });
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const invMap = new Map((db.familyInvitations || []).map((i) => [i.id, i]));
    const userMap = new Map((db.users || []).map((u) => [u.id, u.full_name]));
    return [...(db.members || [])]
      .filter((m) => m.calendar_id === cal.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((m) => {
        const inv = m.invitation_id ? invMap.get(m.invitation_id) : null;
        return {
          ...m,
          account_name: m.user_id ? userMap.get(m.user_id) || null : null,
          can_customize_theme: Boolean(m.can_customize_theme),
          invitation_prefix: inv?.token_prefix || null,
          invitation_status: inv ? computeEffectiveInvitationStatus(inv) : null,
        };
      });
  }

  async revokeMemberAccess(
    memberId: string,
    actorUserId?: string,
    calendarId?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, invitation_id, member_name')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');

      await sb
        .from('calendar_members')
        .update({ access_status: 'revoked', revoked_at: now })
        .eq('id', memberId);

      if (member.invitation_id) {
        await sb
          .from('family_invitations')
          .update({ status: 'revoked', revoked_at: now })
          .eq('id', member.invitation_id);
      }

      await this.logActivity(cal.id, actorUserId || null, 'member_access_revoked', {
        memberId,
        memberName: member.member_name,
      });
      return;
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const member = (db.members || []).find(
      (m) => m.id === memberId && m.calendar_id === cal.id
    );
    if (!member) throw new Error('Family member record not found');
    member.access_status = 'revoked';
    member.revoked_at = now;
    if (member.invitation_id) {
      const inv = (db.familyInvitations || []).find((i) => i.id === member.invitation_id);
      if (inv) {
        inv.status = 'revoked';
        inv.revoked_at = now;
      }
    }
    writeLocalDb(db);
  }

  async removeMember(
    memberId: string,
    actorUserId?: string,
    calendarId?: string
  ): Promise<void> {
    await this.revokeMemberAccess(memberId, actorUserId, calendarId);
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      await sb.from('calendar_members').delete().eq('id', memberId).eq('calendar_id', cal.id);
      return;
    }
    const db = readLocalDb();
    db.members = (db.members || []).filter((m) => m.id !== memberId);
    writeLocalDb(db);
  }

  async updateMemberRole(
    memberId: string,
    role: 'parent' | 'editor' | 'family_member',
    actorUserId?: string,
    calendarId?: string
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, user_id, member_name')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');

      const upd = await sb.from('calendar_members').update({ role }).eq('id', memberId);
      if (upd.error) throw new Error(upd.error.message);
      if (member.user_id) {
        await sb
          .from('profiles')
          .update({ role: role === 'editor' ? 'parent' : role })
          .eq('id', member.user_id)
          .neq('role', 'admin');
      }
      await this.logActivity(cal.id, actorUserId || null, 'member_role_updated', {
        memberId,
        memberName: member.member_name,
        role,
      });
      return;
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const member = (db.members || []).find(
      (m) => m.id === memberId && m.calendar_id === cal.id
    );
    if (!member) throw new Error('Family member record not found');
    member.role = role;
    if (member.user_id) {
      const u = (db.users || []).find((x) => x.id === member.user_id);
      if (u && u.role !== 'admin') u.role = role;
    }
    writeLocalDb(db);
  }

  async updateMemberPermissions(
    memberId: string,
    updates: {
      role?: 'parent' | 'editor' | 'family_member';
      can_customize_theme?: boolean;
    },
    actorUserId?: string,
    calendarId?: string
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, user_id, member_name, role')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');

      const patch: Record<string, unknown> = {};
      if (updates.role !== undefined) patch.role = updates.role;
      if (updates.can_customize_theme !== undefined) {
        patch.can_customize_theme =
          updates.role === 'family_member' ? false : Boolean(updates.can_customize_theme);
      }

      if (Object.keys(patch).length > 0) {
        const res = await sb.from('calendar_members').update(patch).eq('id', memberId);
        if (res.error) throw new Error(res.error.message);
      }

      if (updates.role !== undefined && member.user_id) {
        await sb
          .from('profiles')
          .update({ role: updates.role === 'editor' ? 'parent' : updates.role })
          .eq('id', member.user_id)
          .neq('role', 'admin');
      }

      await this.logActivity(cal.id, actorUserId || null, 'member_permissions_updated', {
        memberId,
        memberName: member.member_name,
        ...patch,
      });
      return;
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const member = (db.members || []).find(
      (m) => m.id === memberId && m.calendar_id === cal.id
    );
    if (!member) throw new Error('Family member record not found');
    if (updates.role !== undefined) {
      member.role = updates.role;
      if (member.user_id) {
        const u = (db.users || []).find((x) => x.id === member.user_id);
        if (u && u.role !== 'admin') u.role = updates.role;
      }
    }
    if (updates.can_customize_theme !== undefined) {
      member.can_customize_theme =
        member.role === 'family_member' ? false : Boolean(updates.can_customize_theme);
    }
    writeLocalDb(db);
  }

  // ---------------------------------------------------------------------------
  // Activity Logs
  // ---------------------------------------------------------------------------
  async logActivity(
    calendarId: string,
    userId: string | null,
    action: string,
    details: Record<string, unknown> = {}
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    const safeUserId = userId && userId !== 'env-admin' ? userId : null;
    if (sb) {
      await sb.from('activity_logs').insert({
        calendar_id: calendarId,
        user_id: safeUserId,
        action,
        details,
      });
      return;
    }
    const db = readLocalDb();
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: safeUserId,
        calendar_id: calendarId,
        action,
        details,
        created_at: new Date().toISOString(),
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);
  }

  async listRecentActivity(limit = 12, calendarId?: string): Promise<ActivityLogRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data } = await sb
        .from('activity_logs')
        .select('*')
        .eq('calendar_id', cal.id)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as ActivityLogRecord[];
    }
    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    return (db.activityLogs || [])
      .filter((a) => a.calendar_id === cal.id)
      .slice(0, limit);
  }

  // ---------------------------------------------------------------------------
  // Public / Family Days with Strict Date & Status Enforcement
  // ---------------------------------------------------------------------------
  async getPublicDaysWithSignedUrls(calendar: CalendarSettings): Promise<CalendarDayAdmin[]> {
    const days = await this.getAdminDays(calendar.id);
    return Promise.all(
      days.map(async (day) => {
        const unlocked = isDateUnlocked(day.scheduled_date, calendar.timezone);
        const isEligible =
          unlocked && (day.status === 'published' || day.status === 'scheduled');
        if (!isEligible) {
          return {
            ...day,
            photo_url: null,
            thumbnail_url: null,
          };
        }
        const urls = await this.getSignedUrlForDay(day, 'public');
        return { ...day, ...urls };
      })
    );
  }

  // ---------------------------------------------------------------------------
  // Global Appearance & Brand Studio (Strictly Isolated from calendar_settings)
  // ---------------------------------------------------------------------------
  private validateGlobalColorInput(rawColors?: Partial<GlobalColorTokens>): void {
    if (!rawColors || typeof rawColors !== 'object') return;
    const keys: Array<keyof GlobalColorTokens> = [
      'primary',
      'secondary',
      'accent',
      'highlight',
      'christmasGreen',
      'background',
      'surface',
      'text',
      'muted',
      'border',
      'success',
      'warning',
      'error',
    ];
    for (const k of keys) {
      const val = rawColors[k];
      if (val !== undefined && !isValidHexColor(String(val))) {
        throw new Error(`Invalid HEX color for "${k}": "${String(val)}". Use #RRGGBB format.`);
      }
    }
  }

  async getGlobalAppearance(): Promise<{
    appearance: GlobalAppearanceConfig;
    hasPrevious: boolean;
  }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      try {
        const [{ data: row, error }, { count }] = await Promise.all([
          sb
            .from('global_appearance_settings')
            .select(
              'id, active_theme_id, custom_color_tokens, typography_settings, interface_settings, updated_by, updated_at'
            )
            .eq('singleton_key', 'default')
            .maybeSingle(),
          sb
            .from('global_appearance_history')
            .select('id', { count: 'exact', head: true }),
        ]);

        if (!error && row) {
          return {
            appearance: mergeGlobalAppearance(row as Partial<GlobalAppearanceConfig>),
            hasPrevious: (count || 0) > 0,
          };
        }

        if (error && !isMissingRelationError(error)) {
          throw new Error(error.message);
        }
      } catch (err) {
        if (!isMissingRelationError(err as { message?: string; code?: string })) {
          throw err;
        }
      }

      // Safe fallback when migration 007 hasn't run yet
      const db = readLocalDb();
      return {
        appearance: mergeGlobalAppearance(db.globalAppearance),
        hasPrevious: (db.globalAppearanceHistory || []).length > 0,
      };
    }

    const db = readLocalDb();
    return {
      appearance: mergeGlobalAppearance(db.globalAppearance),
      hasPrevious: (db.globalAppearanceHistory || []).length > 0,
    };
  }

  async getAdminGlobalAppearance(): Promise<{
    appearance: GlobalAppearanceConfig;
    history: GlobalAppearanceHistoryRecord[];
    hasPrevious: boolean;
  }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      try {
        const [{ appearance, hasPrevious }, histRes] = await Promise.all([
          this.getGlobalAppearance(),
          sb
            .from('global_appearance_history')
            .select('*')
            .order('changed_at', { ascending: false })
            .limit(20),
        ]);

        if (!histRes.error) {
          return {
            appearance,
            history: (histRes.data || []) as GlobalAppearanceHistoryRecord[],
            hasPrevious,
          };
        }
      } catch {
        // fallback cleanly
      }
    }

    const db = readLocalDb();
    const history = (db.globalAppearanceHistory || []).slice(0, 20);
    return {
      appearance: mergeGlobalAppearance(db.globalAppearance),
      history,
      hasPrevious: history.length > 0,
    };
  }

  async updateGlobalAppearance(
    updates: Partial<GlobalAppearanceConfig>,
    actor?: UserProfile | null
  ): Promise<{
    appearance: GlobalAppearanceConfig;
    history: GlobalAppearanceHistoryRecord[];
    hasPrevious: boolean;
  }> {
    if (
      updates.active_theme_id &&
      !['ruby-christmas', 'nordic-festive', 'candy-christmas'].includes(updates.active_theme_id)
    ) {
      throw new Error('Invalid global theme ID.');
    }
    this.validateGlobalColorInput(updates.custom_color_tokens);

    const { appearance: current } = await this.getGlobalAppearance();
    const targetThemeId = (updates.active_theme_id ||
      current.active_theme_id) as GlobalThemeId;

    const mergedNext = mergeGlobalAppearance({
      ...current,
      ...updates,
      active_theme_id: targetThemeId,
      custom_color_tokens: {
        ...current.custom_color_tokens,
        ...(updates.custom_color_tokens || {}),
      },
      typography_settings: {
        ...current.typography_settings,
        ...(updates.typography_settings || {}),
      },
      interface_settings: {
        ...current.interface_settings,
        ...(updates.interface_settings || {}),
      },
    });

    const now = new Date().toISOString();
    const safeActorId =
      actor?.id && actor.id !== 'env-admin' ? actor.id : null;
    const actorEmail = actor?.email || 'platform-admin';

    const sb = getSupabaseAdminClient();
    if (sb) {
      try {
        const { data: savedRow, error } = await sb
          .from('global_appearance_settings')
          .upsert(
            {
              singleton_key: 'default',
              active_theme_id: mergedNext.active_theme_id,
              custom_color_tokens: mergedNext.custom_color_tokens,
              typography_settings: mergedNext.typography_settings,
              interface_settings: mergedNext.interface_settings,
              updated_by: safeActorId,
              updated_at: now,
            },
            { onConflict: 'singleton_key' }
          )
          .select('*')
          .single();

        if (!error && savedRow) {
          const savedAppearance = mergeGlobalAppearance(
            savedRow as Partial<GlobalAppearanceConfig>
          );
          await sb.from('global_appearance_history').insert({
            previous_theme_id: current.active_theme_id,
            new_theme_id: savedAppearance.active_theme_id,
            previous_snapshot: current,
            new_snapshot: savedAppearance,
            changed_by: safeActorId,
            changed_by_email: actorEmail,
            changed_at: now,
          });
          return this.getAdminGlobalAppearance();
        }
        if (error && !isMissingRelationError(error)) {
          throw new Error(error.message);
        }
      } catch (err) {
        if (!isMissingRelationError(err as { message?: string; code?: string })) {
          throw err;
        }
      }
    }

    const db = readLocalDb();
    const savedAppearance: GlobalAppearanceConfig = {
      ...mergedNext,
      id: current.id || 'default',
      updated_by: safeActorId,
      updated_at: now,
    };
    const historyEntry: GlobalAppearanceHistoryRecord = {
      id: crypto.randomUUID(),
      previous_theme_id: current.active_theme_id,
      new_theme_id: savedAppearance.active_theme_id,
      previous_snapshot: current,
      new_snapshot: savedAppearance,
      changed_by: safeActorId,
      changed_by_email: actorEmail,
      changed_at: now,
    };
    db.globalAppearance = savedAppearance;
    db.globalAppearanceHistory = [
      historyEntry,
      ...(db.globalAppearanceHistory || []),
    ].slice(0, 30);
    writeLocalDb(db);
    return this.getAdminGlobalAppearance();
  }

  async applyGlobalTheme(
    themeId: GlobalThemeId,
    actor?: UserProfile | null
  ): Promise<{
    appearance: GlobalAppearanceConfig;
    history: GlobalAppearanceHistoryRecord[];
    hasPrevious: boolean;
  }> {
    const def = getGlobalThemeDefinition(themeId);
    const { appearance: current } = await this.getGlobalAppearance();
    return this.updateGlobalAppearance(
      {
        active_theme_id: def.id,
        custom_color_tokens: { ...def.colors },
        typography_settings: { ...current.typography_settings, ...def.typography },
        interface_settings: { ...current.interface_settings, ...def.interface },
      },
      actor
    );
  }

  async restorePreviousGlobalAppearance(actor?: UserProfile | null): Promise<{
    appearance: GlobalAppearanceConfig;
    history: GlobalAppearanceHistoryRecord[];
    hasPrevious: boolean;
  }> {
    const { history } = await this.getAdminGlobalAppearance();
    const latest = history[0];
    if (!latest || !latest.previous_snapshot) {
      throw new Error('No previous global theme history is available to restore.');
    }
    const prev = mergeGlobalAppearance(latest.previous_snapshot);
    return this.updateGlobalAppearance(
      {
        active_theme_id: prev.active_theme_id,
        custom_color_tokens: prev.custom_color_tokens,
        typography_settings: prev.typography_settings,
        interface_settings: prev.interface_settings,
      },
      actor
    );
  }

  async resetGlobalAppearance(
    scope: 'theme' | 'all',
    themeId?: GlobalThemeId,
    actor?: UserProfile | null
  ): Promise<{
    appearance: GlobalAppearanceConfig;
    history: GlobalAppearanceHistoryRecord[];
    hasPrevious: boolean;
  }> {
    const { appearance: current } = await this.getGlobalAppearance();
    if (scope === 'theme') {
      const target = getGlobalThemeDefinition(themeId || current.active_theme_id);
      return this.updateGlobalAppearance(
        {
          active_theme_id: target.id,
          custom_color_tokens: { ...target.colors },
        },
        actor
      );
    }
    const defaults = buildDefaultGlobalAppearance(themeId || DEFAULT_GLOBAL_THEME_ID);
    return this.updateGlobalAppearance(defaults, actor);
  }
}

export const repository = new CalendarRepository();

