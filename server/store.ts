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
  ImageVariantTier,
  MemoryWallDetailResponse,
  MemoryWallEntryRecord,
  MemoryWallLayout,
  MemoryWallMemberRecord,
  MemoryWallRecord,
  MemoryWallSummary,
  ResourceRole,
  ResourceType,
  SignedImageVariantsMap,
  StoredImageVariantsMap,
  ThemeId,
  UserProfile,
  UserRole,
  WorkspaceOverviewResponse,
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
  SUPPORTED_IMAGE_MIME_TYPES,
  decodeImageToSharpMaster,
  getContentTypeFromPath,
  processUploadedImage,
} from './images.ts';
import {
  hashSecret,
  sha256Hex,
  signBackgroundMediaUrl,
  signMediaUrl,
  signMediaVariantUrl,
  signMemoryWallBgMediaUrl,
  signMemoryWallEntryMediaUrl,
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
  owner_user_id?: string | null;
  description?: string;
  is_archived?: boolean;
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

interface InternalMemoryWallRecord extends Omit<
  MemoryWallRecord,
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
}

interface InternalInvitationRecord extends FamilyInvitationRecord {
  resource_type?: ResourceType;
  calendar_id?: string | null;
  memory_wall_id?: string | null;
  invited_role?: 'viewer' | 'editor';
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
  memoryWalls?: InternalMemoryWallRecord[];
  memoryWallEntries?: MemoryWallEntryRecord[];
  memoryWallMembers?: MemoryWallMemberRecord[];
  activityLogs?: ActivityLogRecord[];
  globalAppearance?: GlobalAppearanceConfig;
  globalAppearanceHistory?: GlobalAppearanceHistoryRecord[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuidString(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

function isInvalidUuidError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return err.code === '22P02' || msg.includes('invalid input syntax for type uuid');
}

const DATA_DIR = process.env.LITTLE_MOMENTS_DATA_DIR
  ? path.resolve(process.env.LITTLE_MOMENTS_DATA_DIR)
  : process.env.VERCEL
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
  const allowedMimeTypes = [...SUPPORTED_IMAGE_MIME_TYPES];
  const bucketOptions = {
    public: false,
    fileSizeLimit: 20971520, // 20 MB
    allowedMimeTypes,
  };
  const { data } = await sb.storage.getBucket(bucket);
  if (!data) {
    await sb.storage.createBucket(bucket, bucketOptions);
  } else {
    const existingMimes = new Set(Array.isArray(data.allowed_mime_types) ? data.allowed_mime_types : []);
    const missingMime = allowedMimeTypes.some((m) => !existingMimes.has(m));
    if ((data.file_size_limit || 0) < 20971520 || missingMime || data.public !== false) {
      await sb.storage.updateBucket(bucket, bucketOptions).catch(() => {});
    }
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
  description?: string;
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
    owner_user_id: overrides?.owner_id ?? null,
    baby_name: overrides?.baby_name ?? '',
    calendar_title: overrides?.calendar_title || '24 Little Moments',
    description: overrides?.description ?? '',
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
    is_archived: false,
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
      memoryWalls: [],
      memoryWallEntries: [],
      memoryWallMembers: [],
      activityLogs: [],
    };
    writeLocalDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as LocalDatabase;
  const now = new Date().toISOString();
  let migrated = false;

  if (!Array.isArray(parsed.users)) {
    parsed.users = parsed.admin ? [{ ...parsed.admin }] : [];
    migrated = true;
  }
  if (parsed.admin) {
    if (!parsed.admin.role) {
      parsed.admin.role = 'admin';
      migrated = true;
    }
    if (parsed.admin.full_name === undefined) {
      parsed.admin.full_name = 'Calendar Administrator';
      migrated = true;
    }
    const adminExists = parsed.users.some(
      (u) => u.id === parsed.admin!.id || u.email.toLowerCase() === parsed.admin!.email.toLowerCase()
    );
    if (!adminExists) {
      parsed.users.push({ ...parsed.admin });
      migrated = true;
    }
  }

  if (!Array.isArray(parsed.calendars) || parsed.calendars.length === 0) {
    parsed.calendars = parsed.calendar
      ? [parsed.calendar]
      : [createInitialCalendarAndDays().calendar];
    migrated = true;
  } else if (
    parsed.calendar &&
    parsed.calendar.id &&
    !parsed.calendars.some((c) => c.id === parsed.calendar.id)
  ) {
    parsed.calendars = [parsed.calendar, ...parsed.calendars];
    migrated = true;
  }

  if (!parsed.calendar && parsed.calendars[0]) {
    parsed.calendar = parsed.calendars[0];
    migrated = true;
  }
  if (!parsed.calendarSettings || typeof parsed.calendarSettings !== 'object') {
    parsed.calendarSettings = {};
    migrated = true;
  }

  for (const cal of parsed.calendars) {
    if (!cal.id) {
      cal.id = crypto.randomUUID();
      migrated = true;
    }
    if (cal.owner_user_id === undefined) {
      cal.owner_user_id = cal.owner_id ?? null;
      migrated = true;
    }
    if (cal.owner_id === undefined) {
      cal.owner_id = cal.owner_user_id ?? null;
      migrated = true;
    }
    if (cal.description === undefined) {
      cal.description = '';
      migrated = true;
    }
    if (cal.is_archived === undefined) {
      cal.is_archived = false;
      migrated = true;
    }
    if (cal.is_active === undefined) {
      cal.is_active = true;
      migrated = true;
    }
    if (cal.public_calendar_enabled === undefined) {
      cal.public_calendar_enabled = true;
      migrated = true;
    }
    if (!cal.access_mode) {
      cal.access_mode = 'invite';
      migrated = true;
    }
    if (!cal.timezone) {
      cal.timezone = 'Europe/Bucharest';
      migrated = true;
    }
    if (!cal.total_days || cal.total_days < 1) {
      cal.total_days = 24;
      migrated = true;
    }
    if (!cal.start_date) {
      cal.start_date = `${cal.calendar_year || 2026}-12-01`;
      migrated = true;
    }
    if (!cal.end_date) {
      cal.end_date = computeScheduledDate(cal.start_date, cal.total_days);
      migrated = true;
    }
    if (!cal.created_at) {
      cal.created_at = now;
      migrated = true;
    }
    if (!cal.updated_at) {
      cal.updated_at = cal.created_at;
      migrated = true;
    }

    const existingTheme = parsed.calendarSettings[cal.id];
    if (!existingTheme) {
      parsed.calendarSettings[cal.id] = buildInternalThemeFromDefaults(
        cal.id,
        'elegant-christmas',
        cal.owner_user_id ?? cal.owner_id ?? null
      );
      migrated = true;
    } else {
      const defaults = buildInternalThemeFromDefaults(
        cal.id,
        getThemePreset(existingTheme.theme_id).id,
        existingTheme.owner_id ?? cal.owner_user_id ?? cal.owner_id ?? null
      );
      if (!existingTheme.tile_settings || !existingTheme.custom_design_settings) {
        parsed.calendarSettings[cal.id] = {
          ...defaults,
          ...existingTheme,
          calendar_id: cal.id,
          gradient_settings: { ...defaults.gradient_settings, ...(existingTheme.gradient_settings || {}) },
          background_position: { ...defaults.background_position, ...(existingTheme.background_position || {}) },
          background_overlay: { ...defaults.background_overlay, ...(existingTheme.background_overlay || {}) },
          background_effects: { ...defaults.background_effects, ...(existingTheme.background_effects || {}) },
          typography_settings: { ...defaults.typography_settings, ...(existingTheme.typography_settings || {}) },
          tile_settings: { ...defaults.tile_settings, ...(existingTheme.tile_settings || {}) },
          custom_design_settings: { ...defaults.custom_design_settings, ...(existingTheme.custom_design_settings || {}) },
        };
        migrated = true;
      }
    }
  }

  const primaryCalId = parsed.calendar?.id || parsed.calendars[0].id;
  if (!Array.isArray(parsed.days)) {
    parsed.days = [];
    migrated = true;
  }
  const calById = new Map(parsed.calendars.map((c) => [c.id, c]));
  for (const day of parsed.days) {
    if (!day.id) {
      day.id = crypto.randomUUID();
      migrated = true;
    }
    if (!day.calendar_id) {
      day.calendar_id = primaryCalId;
      migrated = true;
    }
    const ownerCal = calById.get(day.calendar_id) || parsed.calendars[0];
    if (!day.scheduled_date && ownerCal) {
      day.scheduled_date = computeScheduledDate(ownerCal.start_date, day.day_number || 1);
      migrated = true;
    }
    if (day.photo_title === undefined) {
      day.photo_title = '';
      migrated = true;
    }
    if (day.message === undefined) {
      day.message = '';
      migrated = true;
    }
    if (day.caption === undefined) {
      day.caption = '';
      migrated = true;
    }
    if (!day.status) {
      day.status = day.storage_path ? 'published' : 'empty';
      migrated = true;
    }
    if (!day.created_at) {
      day.created_at = ownerCal?.created_at || now;
      migrated = true;
    }
    if (!day.updated_at) {
      day.updated_at = day.created_at;
      migrated = true;
    }
  }

  // Only seed missing day grid if a legacy calendar has zero day records
  for (const cal of parsed.calendars) {
    const hasDays = parsed.days.some((d) => d.calendar_id === cal.id);
    if (!hasDays) {
      const total = Math.min(31, Math.max(1, cal.total_days || 24));
      for (let d = 1; d <= total; d++) {
        parsed.days.push({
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
          created_at: cal.created_at || now,
          updated_at: now,
        });
      }
      migrated = true;
    }
  }

  if (!Array.isArray(parsed.invites)) {
    parsed.invites = [];
    migrated = true;
  }
  if (!Array.isArray(parsed.familyInvitations)) {
    parsed.familyInvitations = [];
    migrated = true;
  }

  // Non-destructively migrate legacy v1 `db.invites` into `db.familyInvitations`
  if (parsed.invites.length > 0) {
    for (const legacyInv of parsed.invites) {
      const alreadyMigrated = parsed.familyInvitations.some(
        (fi) => fi.id === legacyInv.id || fi.token_hash === legacyInv.token_hash
      );
      if (!alreadyMigrated && legacyInv.token_hash) {
        parsed.familyInvitations.push({
          id: legacyInv.id || crypto.randomUUID(),
          resource_type: 'calendar',
          calendar_id: legacyInv.calendar_id || primaryCalId,
          memory_wall_id: null,
          invited_role: 'viewer',
          invited_name: legacyInv.label || 'Family Invitation',
          invited_email: '',
          token_hash: legacyInv.token_hash,
          token_prefix: legacyInv.token_prefix || '',
          created_by: null,
          status: legacyInv.revoked
            ? 'revoked'
            : legacyInv.last_used_at
            ? 'accepted'
            : 'pending',
          expires_at: null,
          accepted_at: legacyInv.last_used_at || null,
          revoked_at: legacyInv.revoked ? legacyInv.created_at || now : null,
          max_uses: null,
          use_count: legacyInv.last_used_at ? 1 : 0,
          last_used_at: legacyInv.last_used_at || null,
          created_at: legacyInv.created_at || now,
        });
        migrated = true;
      }
    }
  }

  if (!Array.isArray(parsed.members)) {
    parsed.members = [];
    migrated = true;
  }
  for (const mem of parsed.members) {
    if (!mem.resource_role) {
      mem.resource_role = ['admin', 'parent', 'editor'].includes(mem.role)
        ? 'editor'
        : 'viewer';
      migrated = true;
    }
    if (mem.can_edit_content === undefined) {
      mem.can_edit_content = mem.resource_role === 'owner' || mem.resource_role === 'editor';
      migrated = true;
    }
    if (mem.can_customize_theme === undefined) {
      mem.can_customize_theme = false;
      migrated = true;
    }
  }

  if (!parsed.memoryWalls) {
    parsed.memoryWalls = [];
    migrated = true;
  }
  if (!parsed.memoryWallEntries) {
    parsed.memoryWallEntries = [];
    migrated = true;
  }
  if (!parsed.memoryWallMembers) {
    parsed.memoryWallMembers = [];
    migrated = true;
  }
  if (!parsed.activityLogs) {
    parsed.activityLogs = [];
    migrated = true;
  }

  if (migrated) {
    writeLocalDb(parsed);
  }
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

function extractVariantPaths(variants?: StoredImageVariantsMap | null): string[] {
  if (!variants || typeof variants !== 'object') return [];
  const paths: string[] = [];
  for (const entry of Object.values(variants)) {
    if (!entry) continue;
    if (entry.avif_path) paths.push(entry.avif_path);
    if (entry.webp_path) paths.push(entry.webp_path);
    if (entry.fallback_path) paths.push(entry.fallback_path);
  }
  return paths;
}

async function processImageBuffers(rawBuffer: Buffer): Promise<{
  fullBuffer: Buffer;
  fullMime: string;
  fullExt: string;
  thumbBuffer: Buffer;
  thumbMime: string;
  thumbExt: string;
  fileHash: string;
}> {
  const processed = await processUploadedImage(rawBuffer);
  const fullVariant = processed.variants[processed.variants.length - 1];
  const thumbVariant = processed.variants[0];

  if (processed.isAnimated) {
    const fullBuffer = fullVariant.webp || fullVariant.fallback;
    const fullUseWebp = Boolean(fullVariant.webp);
    const thumbBuffer = thumbVariant.webp || thumbVariant.fallback;
    const thumbUseWebp = Boolean(thumbVariant.webp);
    return {
      fullBuffer,
      fullMime: fullUseWebp ? 'image/webp' : fullVariant.fallbackMime,
      fullExt: fullUseWebp ? 'webp' : fullVariant.fallbackExt,
      thumbBuffer,
      thumbMime: thumbUseWebp ? 'image/webp' : thumbVariant.fallbackMime,
      thumbExt: thumbUseWebp ? 'webp' : thumbVariant.fallbackExt,
      fileHash: processed.fileHash,
    };
  }

  return {
    fullBuffer: fullVariant.fallback,
    fullMime: fullVariant.fallbackMime,
    fullExt: fullVariant.fallbackExt,
    thumbBuffer: thumbVariant.fallback,
    thumbMime: thumbVariant.fallbackMime,
    thumbExt: thumbVariant.fallbackExt,
    fileHash: processed.fileHash,
  };
}

async function processBackgroundImageBuffers(
  rawBuffer: Buffer,
  device: 'desktop' | 'mobile'
): Promise<{
  webpBuffer: Buffer;
  fallbackBuffer: Buffer;
  mobileVariantBuffer: Buffer | null;
}> {
  const masterBuffer = await decodeImageToSharpMaster(rawBuffer);
  const maxWidth = device === 'desktop' ? 1920 : 960;
  const maxHeight = device === 'desktop' ? 1280 : 1440;

  const webpBuffer = await sharp(masterBuffer)
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  const fallbackBuffer = await sharp(masterBuffer)
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();

  let mobileVariantBuffer: Buffer | null = null;
  if (device === 'desktop') {
    mobileVariantBuffer = await sharp(masterBuffer)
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

      let linkedToCalendar = false;
      let linkedCalendarId: string | null = null;
      let linkedWallId: string | null = null;

      // When deferInviteAccept is true (came via /invite/:token), preserve the invitation
      // so the user returns to /invite/:token to enter their optional display name and accept once.
      if (!input.deferInviteAccept) {
        if (input.inviteToken) {
          try {
            const accepted = await this.acceptInvitation(input.inviteToken, {
              id: userId,
              full_name: cleanName,
              email: normalizedEmail,
              role: 'family_member',
            });
            linkedToCalendar = true;
            linkedCalendarId = accepted.calendarId;
            linkedWallId = accepted.memoryWallId;
          } catch {
            // ignore invalid optional invite token during signup
          }
        } else {
          const { data: invitedByEmail } = await sb
            .from('family_invitations')
            .select('id, resource_type, calendar_id, memory_wall_id, invited_role, status, expires_at, revoked_at, max_uses, use_count')
            .ilike('invited_email', normalizedEmail)
            .is('revoked_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          const currentUses = Number(invitedByEmail?.use_count || 0);
          const withinLimit =
            invitedByEmail &&
            (invitedByEmail.max_uses === null ||
              invitedByEmail.max_uses === undefined ||
              currentUses < invitedByEmail.max_uses);

          if (
            invitedByEmail &&
            withinLimit &&
            (!invitedByEmail.expires_at ||
              new Date(invitedByEmail.expires_at).getTime() > Date.now())
          ) {
            const nowTs = new Date().toISOString();
            const { data: claimed } = await sb
              .from('family_invitations')
              .update({
                status: 'accepted',
                accepted_at: nowTs,
                last_used_at: nowTs,
                use_count: currentUses + 1,
              })
              .eq('id', invitedByEmail.id)
              .eq('use_count', currentUses)
              .is('revoked_at', null)
              .select('id');

            if (claimed && claimed.length > 0) {
              const targetRole: 'viewer' | 'editor' =
                invitedByEmail.invited_role === 'editor' ? 'editor' : 'viewer';
              if (invitedByEmail.resource_type === 'memory_wall' && invitedByEmail.memory_wall_id) {
                await sb.from('memory_wall_members').insert({
                  memory_wall_id: invitedByEmail.memory_wall_id,
                  user_id: userId,
                  invitation_id: invitedByEmail.id,
                  member_name: cleanName || 'Family Member',
                  member_email: normalizedEmail,
                  resource_role: targetRole,
                  can_upload_photos: targetRole === 'editor',
                  can_customize_theme: false,
                  access_status: 'active',
                  last_access_at: nowTs,
                });
                linkedToCalendar = true;
                linkedWallId = invitedByEmail.memory_wall_id;
              } else if (invitedByEmail.calendar_id) {
                await sb.from('calendar_members').insert({
                  calendar_id: invitedByEmail.calendar_id,
                  user_id: userId,
                  invitation_id: invitedByEmail.id,
                  member_name: cleanName || 'Family Member',
                  member_email: normalizedEmail,
                  role: targetRole === 'editor' ? 'editor' : 'family_member',
                  resource_role: targetRole,
                  can_edit_content: targetRole === 'editor',
                  can_customize_theme: false,
                  access_status: 'active',
                  last_access_at: nowTs,
                });
                linkedToCalendar = true;
                linkedCalendarId = invitedByEmail.calendar_id;
              }
            }
          }
        }
      }

      await this.logActivity(
        linkedCalendarId,
        userId,
        'family_account_registered',
        {
          email: normalizedEmail,
          linkedToCalendar,
        },
        linkedWallId
      );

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
      if (!isUuidString(calendarId)) {
        throw new Error('Calendar not found.');
      }
      const { data: specific, error } = await sb
        .from('calendars')
        .select('*')
        .eq('id', calendarId)
        .maybeSingle();
      if (error) {
        if (isInvalidUuidError(error)) {
          throw new Error('Calendar not found.');
        }
        throw new Error(error.message);
      }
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

  async getCalendarResourceRole(
    calendarId: string,
    user: UserProfile
  ): Promise<ResourceRole | null> {
    if (user.id === 'env-admin' || user.role === 'admin') return 'owner';

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const ownerUid = cal.owner_user_id || cal.owner_id || null;
      if (ownerUid && ownerUid === user.id) return 'owner';
      if (!ownerUid && user.role === 'parent') return 'owner';

      const { data: mem } = await sb
        .from('calendar_members')
        .select('role, resource_role, can_edit_content, access_status, revoked_at')
        .eq('calendar_id', cal.id)
        .eq('user_id', user.id)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();

      if (!mem) return null;
      if (mem.resource_role === 'owner') return 'owner';
      if (
        mem.resource_role === 'editor' ||
        mem.can_edit_content === true ||
        ['admin', 'parent', 'editor'].includes(mem.role)
      ) {
        return 'editor';
      }
      return 'viewer';
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const ownerUid = cal.owner_user_id || cal.owner_id || null;
    if (ownerUid && ownerUid === user.id) return 'owner';
    if (!ownerUid && user.role === 'parent') return 'owner';

    const mem = (db.members || []).find(
      (m) =>
        m.calendar_id === cal.id &&
        m.user_id === user.id &&
        m.access_status === 'active' &&
        !m.revoked_at
    );
    if (!mem) return null;
    if (mem.resource_role === 'owner') return 'owner';
    if (
      mem.resource_role === 'editor' ||
      mem.can_edit_content === true ||
      ['admin', 'parent', 'editor'].includes(mem.role)
    ) {
      return 'editor';
    }
    return 'viewer';
  }

  async isCalendarOwner(calendarId: string, user: UserProfile): Promise<boolean> {
    const role = await this.getCalendarResourceRole(calendarId, user);
    return role === 'owner';
  }

  async canCustomizeCalendar(calendarId: string, user: UserProfile): Promise<boolean> {
    if (user.id === 'env-admin' || user.role === 'admin') return true;
    const role = await this.getCalendarResourceRole(calendarId, user);
    if (role === 'owner') return true;
    if (role !== 'editor') return false;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const res1 = await sb
        .from('calendar_members')
        .select('can_customize_theme')
        .eq('calendar_id', calendarId)
        .eq('user_id', user.id)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();
      if (!res1.error && res1.data) {
        return res1.data.can_customize_theme === true;
      }
      return false;
    }

    const db = readLocalDb();
    const member = (db.members || []).find(
      (m) =>
        m.calendar_id === calendarId &&
        m.user_id === user.id &&
        m.access_status === 'active' &&
        !m.revoked_at
    );
    return Boolean(member && member.can_customize_theme === true);
  }

  async canEditCalendarContent(calendarId: string, user: UserProfile): Promise<boolean> {
    const role = await this.getCalendarResourceRole(calendarId, user);
    return role === 'owner' || role === 'editor';
  }

  async resolveAccessibleCalendarIdForUser(
    user: UserProfile,
    requestedCalendarId?: string
  ): Promise<string | null> {
    if (requestedCalendarId) return requestedCalendarId;
    const list = await this.listUserCalendars(user);
    const editable = list.find((c) => c.can_edit_content && !c.is_archived);
    if (editable) return editable.id;
    const owned = list.find((c) => c.is_owner);
    if (owned) return owned.id;
    const anyEditable = list.find((c) => c.can_edit_content);
    return anyEditable?.id || null;
  }

  async listUserCalendars(user: UserProfile): Promise<CalendarSummary[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      await this.ensureSupabaseCalendarSeeded(sb);
      const { data: allCals, error } = await sb
        .from('calendars')
        .select('*')
        .or('is_active.eq.true,is_active.is.null')
        .order('created_at', { ascending: false });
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

      const calIds = ((allCals || []) as InternalCalendarRecord[]).map((c) => c.id);
      const [{ data: allMembers }, { data: allDays }, { data: ownerProfiles }] = await Promise.all([
        calIds.length > 0
          ? sb
              .from('calendar_members')
              .select('calendar_id, access_status, revoked_at')
              .in('calendar_id', calIds)
              .eq('access_status', 'active')
              .is('revoked_at', null)
          : Promise.resolve({ data: [] as Array<{ calendar_id: string }> }),
        calIds.length > 0
          ? sb
              .from('calendar_days')
              .select('id, calendar_id, storage_path, thumbnail_path')
              .in('calendar_id', calIds)
          : Promise.resolve({
              data: [] as Array<{
                id: string;
                calendar_id: string;
                storage_path: string | null;
                thumbnail_path: string | null;
              }>,
            }),
        sb.from('profiles').select('id, full_name, email'),
      ]);

      const memberCountByCal = new Map<string, number>();
      for (const m of (allMembers || []) as Array<{ calendar_id: string }>) {
        memberCountByCal.set(m.calendar_id, (memberCountByCal.get(m.calendar_id) || 0) + 1);
      }

      const ownerNameById = new Map<string, string>();
      for (const p of (ownerProfiles || []) as Array<{ id: string; full_name?: string; email?: string }>) {
        ownerNameById.set(p.id, p.full_name?.trim() || p.email || 'Calendar Owner');
      }

      const daysCountByCal = new Map<string, number>();
      const photosCountByCal = new Map<string, number>();
      const coverDayByCal = new Map<string, { id: string; thumbnail_path: string | null; storage_path: string | null }>();
      for (const d of (allDays || []) as Array<{
        id: string;
        calendar_id: string;
        storage_path: string | null;
        thumbnail_path: string | null;
      }>) {
        daysCountByCal.set(d.calendar_id, (daysCountByCal.get(d.calendar_id) || 0) + 1);
        if (d.storage_path) {
          photosCountByCal.set(d.calendar_id, (photosCountByCal.get(d.calendar_id) || 0) + 1);
          if (!coverDayByCal.has(d.calendar_id)) {
            coverDayByCal.set(d.calendar_id, d);
          }
        }
      }

      const bucket = getStorageBucketName();
      const summaries: CalendarSummary[] = [];
      for (const cal of (allCals || []) as InternalCalendarRecord[]) {
        const mem = memberByCal.get(cal.id);
        const ownerUid = cal.owner_user_id || cal.owner_id || null;
        const isDirectOwner = Boolean(ownerUid && ownerUid === user.id);
        const isUnownedParentOrAdmin =
          !ownerUid && (user.role === 'admin' || user.role === 'parent');
        const isPlatformAdmin = user.role === 'admin' || user.id === 'env-admin';
        const isMemberOwner = Boolean(mem && mem.resource_role === 'owner');
        const hasEditorRole = Boolean(
          mem &&
            (mem.resource_role === 'editor' ||
              mem.can_edit_content === true ||
              ['admin', 'parent', 'editor'].includes(mem.role))
        );
        const hasMemberViewer = Boolean(mem);

        if (!isPlatformAdmin && !isDirectOwner && !isUnownedParentOrAdmin && !hasEditorRole && !hasMemberViewer) {
          continue;
        }

        const isOwner = isDirectOwner || isUnownedParentOrAdmin || isMemberOwner || (isPlatformAdmin && !ownerUid);
        const resourceRole: ResourceRole = isOwner
          ? 'owner'
          : hasEditorRole || isPlatformAdmin
          ? 'editor'
          : 'viewer';

        const canEditContent = resourceRole === 'owner' || resourceRole === 'editor' || isPlatformAdmin;
        const canCustomizeTheme =
          isOwner ||
          isPlatformAdmin ||
          Boolean(hasEditorRole && mem?.can_customize_theme === true);

        const sharedMembersCount = memberCountByCal.get(cal.id) || 0;
        const sharingStatus: CalendarSummary['sharing_status'] =
          cal.access_mode === 'public'
            ? 'public'
            : sharedMembersCount > 0
            ? 'shared'
            : 'private';

        let coverUrl: string | null = null;
        const coverDay = coverDayByCal.get(cal.id);
        if (coverDay) {
          const targetPath = coverDay.thumbnail_path || coverDay.storage_path;
          if (targetPath) {
            const { data: signed } = await sb.storage.from(bucket).createSignedUrl(targetPath, 900);
            coverUrl = signed?.signedUrl || null;
          }
        }

        summaries.push({
          id: cal.id,
          owner_id: ownerUid,
          owner_user_id: ownerUid,
          owner_name: ownerUid ? ownerNameById.get(ownerUid) || 'Calendar Owner' : 'Platform Studio',
          calendar_title: cal.calendar_title,
          description: cal.description || '',
          baby_name: cal.baby_name,
          calendar_year: cal.calendar_year,
          theme_id: themeByCal.get(cal.id) || 'elegant-christmas',
          access_mode: cal.access_mode,
          cover_url: coverUrl,
          can_customize_theme: canCustomizeTheme,
          can_edit_content: canEditContent,
          is_owner: isOwner,
          resource_role: resourceRole,
          sharing_status: sharingStatus,
          shared_members_count: sharedMembersCount,
          days_count: daysCountByCal.get(cal.id) || cal.total_days,
          photos_count: photosCountByCal.get(cal.id) || 0,
          is_archived: Boolean(cal.is_archived),
          created_at: cal.created_at,
          updated_at: cal.updated_at,
        });
      }
      return summaries;
    }

    const db = readLocalDb();
    const list = db.calendars && db.calendars.length > 0 ? db.calendars : [db.calendar];
    const ownerNameById = new Map<string, string>(
      (db.users || []).map((u) => [u.id, u.full_name?.trim() || u.email])
    );
    const summaries: CalendarSummary[] = [];

    for (const cal of list) {
      if (cal.is_active === false) continue;
      const mem = (db.members || []).find(
        (m) =>
          m.calendar_id === cal.id &&
          m.user_id === user.id &&
          m.access_status === 'active' &&
          !m.revoked_at
      );
      const ownerUid = cal.owner_user_id || cal.owner_id || null;
      const isDirectOwner = Boolean(ownerUid && ownerUid === user.id);
      const isUnownedParentOrAdmin =
        !ownerUid && (user.role === 'admin' || user.role === 'parent');
      const isPlatformAdmin = user.role === 'admin' || user.id === 'env-admin';
      const isMemberOwner = Boolean(mem && mem.resource_role === 'owner');
      const hasEditorRole = Boolean(
        mem &&
          (mem.resource_role === 'editor' ||
            mem.can_edit_content === true ||
            ['admin', 'parent', 'editor'].includes(mem.role))
      );
      const hasMemberViewer = Boolean(mem);

      if (!isPlatformAdmin && !isDirectOwner && !isUnownedParentOrAdmin && !hasEditorRole && !hasMemberViewer) {
        continue;
      }

      const isOwner = isDirectOwner || isUnownedParentOrAdmin || isMemberOwner || (isPlatformAdmin && !ownerUid);
      const resourceRole: ResourceRole = isOwner
        ? 'owner'
        : hasEditorRole || isPlatformAdmin
        ? 'editor'
        : 'viewer';

      const canEditContent = resourceRole === 'owner' || resourceRole === 'editor' || isPlatformAdmin;
      const canCustomizeTheme =
        isOwner ||
        isPlatformAdmin ||
        Boolean(hasEditorRole && mem?.can_customize_theme === true);

      const calDays = db.days.filter((d) => d.calendar_id === cal.id);
      const photoDays = calDays.filter((d) => Boolean(d.storage_path));
      const coverDay = photoDays[0];
      const coverUrl = coverDay
        ? signMediaUrl(
            coverDay.id,
            coverDay.thumbnail_path ? 'thumb' : 'full',
            (coverDay.thumbnail_path || coverDay.storage_path)!,
            'admin'
          )
        : null;

      const sharedMembersCount = (db.members || []).filter(
        (m) => m.calendar_id === cal.id && m.access_status === 'active' && !m.revoked_at
      ).length;
      const sharingStatus: CalendarSummary['sharing_status'] =
        cal.access_mode === 'public'
          ? 'public'
          : sharedMembersCount > 0
          ? 'shared'
          : 'private';

      const theme = db.calendarSettings?.[cal.id];
      summaries.push({
        id: cal.id,
        owner_id: ownerUid,
        owner_user_id: ownerUid,
        owner_name: ownerUid ? ownerNameById.get(ownerUid) || 'Calendar Owner' : 'Platform Studio',
        calendar_title: cal.calendar_title,
        description: cal.description || '',
        baby_name: cal.baby_name,
        calendar_year: cal.calendar_year,
        theme_id: getThemePreset(theme?.theme_id).id,
        access_mode: cal.access_mode,
        cover_url: coverUrl,
        can_customize_theme: canCustomizeTheme,
        can_edit_content: canEditContent,
        is_owner: isOwner,
        resource_role: resourceRole,
        sharing_status: sharingStatus,
        shared_members_count: sharedMembersCount,
        days_count: calDays.length || cal.total_days,
        photos_count: photoDays.length,
        is_archived: Boolean(cal.is_archived),
        created_at: cal.created_at,
        updated_at: cal.updated_at,
      });
    }
    return summaries.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async createCalendar(
    input: {
      calendar_title: string;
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
        owner_user_id: ownerUuid,
        baby_name: generated.calendar.baby_name,
        calendar_title: generated.calendar.calendar_title,
        description: generated.calendar.description || '',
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
        is_archived: false,
      };

      let ins = await sb.from('calendars').insert(insertPayload).select('*').single();
      if (
        ins.error &&
        (isMissingColumnError(ins.error, 'owner_user_id') ||
          isMissingColumnError(ins.error, 'description') ||
          isMissingColumnError(ins.error, 'is_archived'))
      ) {
        delete insertPayload.owner_user_id;
        delete insertPayload.description;
        delete insertPayload.is_archived;
        ins = await sb.from('calendars').insert(insertPayload).select('*').single();
      }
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

  async updateCalendarLifecycle(
    calendarId: string,
    updates: { calendar_title?: string; description?: string; is_archived?: boolean },
    actorUserId?: string
  ): Promise<CalendarSettings> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const patch: Record<string, unknown> = {};
      if (updates.calendar_title !== undefined) patch.calendar_title = updates.calendar_title.trim();
      if (updates.description !== undefined) patch.description = updates.description;
      if (updates.is_archived !== undefined) patch.is_archived = Boolean(updates.is_archived);
      let updated: InternalCalendarRecord | null = null;
      let updateErr: { message?: string } | null = null;
      const updRes = await sb
        .from('calendars')
        .update(patch)
        .eq('id', cal.id)
        .select('*')
        .single();
      if (
        updRes.error &&
        (isMissingColumnError(updRes.error, 'description') ||
          isMissingColumnError(updRes.error, 'is_archived'))
      ) {
        const fallbackPatch: Record<string, unknown> = {};
        if (patch.calendar_title !== undefined) fallbackPatch.calendar_title = patch.calendar_title;
        if (Object.keys(fallbackPatch).length > 0) {
          const fallbackRes = await sb
            .from('calendars')
            .update(fallbackPatch)
            .eq('id', cal.id)
            .select('*')
            .single();
          updated = (fallbackRes.data as InternalCalendarRecord | null) ?? null;
          updateErr = fallbackRes.error;
        } else {
          updated = cal;
        }
      } else {
        updated = (updRes.data as InternalCalendarRecord | null) ?? null;
        updateErr = updRes.error;
      }
      if (updateErr || !updated) throw new Error(updateErr?.message || 'Failed to update calendar');
      await this.logActivity(cal.id, actorUserId || null, 'calendar_updated', patch);
      const { family_password_hash, ...rest } = updated;
      return { ...rest, has_family_password: Boolean(family_password_hash) };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    if (updates.calendar_title !== undefined) cal.calendar_title = updates.calendar_title.trim();
    if (updates.description !== undefined) cal.description = updates.description;
    if (updates.is_archived !== undefined) cal.is_archived = Boolean(updates.is_archived);
    cal.updated_at = now;
    writeLocalDb(db);
    const { family_password_hash, ...rest } = cal;
    return { ...rest, has_family_password: Boolean(family_password_hash) };
  }

  async deleteCalendar(calendarId: string, actorUserId?: string): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: days } = await sb
        .from('calendar_days')
        .select('storage_path, thumbnail_path, original_path, image_variants')
        .eq('calendar_id', cal.id);
      const paths: string[] = [];
      for (const d of (days || []) as Array<{
        storage_path: string | null;
        thumbnail_path: string | null;
        original_path?: string | null;
        image_variants?: StoredImageVariantsMap | null;
      }>) {
        if (d.storage_path) paths.push(d.storage_path);
        if (d.thumbnail_path) paths.push(d.thumbnail_path);
        if (d.original_path) paths.push(d.original_path);
        paths.push(...extractVariantPaths(d.image_variants));
      }
      const { record: themeRec } = await this.getInternalThemeRecord(cal.id);
      for (const p of [
        themeRec.background_image_path,
        themeRec.background_image_fallback_path,
        themeRec.background_image_mobile_variant_path,
        themeRec.mobile_background_image_path,
        themeRec.mobile_background_image_fallback_path,
      ]) {
        if (p) paths.push(p);
      }
      if (paths.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(paths).catch(() => {});
      }
      const { error } = await sb.from('calendars').delete().eq('id', cal.id);
      if (error) throw new Error(error.message);
      return;
    }

    const db = readLocalDb();
    const list = db.calendars && db.calendars.length > 0 ? db.calendars : [db.calendar];
    const target = list.find((c) => c.id === calendarId);
    if (!target) throw new Error('Calendar not found.');
    if (list.length <= 1) {
      throw new Error('Cannot delete the only remaining calendar. Archive it or create another first.');
    }

    const calDays = db.days.filter((d) => d.calendar_id === calendarId);
    for (const d of calDays) {
      const dayPaths = [
        d.storage_path,
        d.thumbnail_path,
        d.original_path,
        ...extractVariantPaths(d.image_variants),
      ];
      for (const p of dayPaths) {
        if (p) {
          try {
            const abs = resolveSafeUploadPath(p);
            if (fs.existsSync(abs)) fs.unlinkSync(abs);
          } catch {
            // ignore
          }
        }
      }
    }

    db.calendars = list.filter((c) => c.id !== calendarId);
    db.days = db.days.filter((d) => d.calendar_id !== calendarId);
    if (db.calendarSettings) delete db.calendarSettings[calendarId];
    db.familyInvitations = (db.familyInvitations || []).filter((i) => i.calendar_id !== calendarId);
    db.members = (db.members || []).filter((m) => m.calendar_id !== calendarId);
    db.activityLogs = (db.activityLogs || []).filter((a) => a.calendar_id !== calendarId);
    writeLocalDb(db);
  }

  async transferCalendarOwnership(
    calendarId: string,
    targetIdentifier: string,
    actorUser: UserProfile
  ): Promise<CalendarSettings> {
    const rawTarget = targetIdentifier.trim();
    const cleanTarget = rawTarget.toLowerCase();
    if (!cleanTarget) throw new Error('Target user email or ID is required.');

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const profileQuery = isUuidString(rawTarget)
        ? sb.from('profiles').select('id, email, full_name').eq('id', rawTarget).limit(1).maybeSingle()
        : sb.from('profiles').select('id, email, full_name').ilike('email', cleanTarget).limit(1).maybeSingle();
      const { data: targetProfile } = await profileQuery;
      if (!targetProfile) {
        throw new Error('Recipient account not found. They must have a registered account first.');
      }

      const prevOwnerId = cal.owner_user_id || cal.owner_id || null;
      const { data: updated, error } = await sb
        .from('calendars')
        .update({ owner_id: targetProfile.id, owner_user_id: targetProfile.id })
        .eq('id', cal.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to transfer ownership');

      await sb
        .from('calendar_settings')
        .update({ owner_id: targetProfile.id })
        .eq('calendar_id', cal.id);

      await sb
        .from('calendar_members')
        .delete()
        .eq('calendar_id', cal.id)
        .eq('user_id', targetProfile.id);

      if (prevOwnerId && prevOwnerId !== targetProfile.id && isUuidString(prevOwnerId)) {
        const { data: existingPrevMember } = await sb
          .from('calendar_members')
          .select('id')
          .eq('calendar_id', cal.id)
          .eq('user_id', prevOwnerId)
          .maybeSingle();

        const prevOwnerFields = {
          calendar_id: cal.id,
          user_id: prevOwnerId,
          member_name: actorUser.full_name || actorUser.email,
          member_email: actorUser.email,
          role: 'editor',
          resource_role: 'editor',
          can_edit_content: true,
          can_customize_theme: true,
          access_status: 'active',
          revoked_at: null,
        };

        if (existingPrevMember?.id) {
          await sb.from('calendar_members').update(prevOwnerFields).eq('id', existingPrevMember.id);
        } else {
          await sb.from('calendar_members').insert(prevOwnerFields);
        }
      }

      await this.logActivity(cal.id, actorUser.id, 'calendar_ownership_transferred', {
        newOwnerId: targetProfile.id,
        newOwnerEmail: targetProfile.email,
      });

      const { family_password_hash, ...rest } = updated as InternalCalendarRecord;
      return { ...rest, has_family_password: Boolean(family_password_hash) };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const targetUser = (db.users || []).find(
      (u) => u.id === targetIdentifier.trim() || u.email.toLowerCase() === cleanTarget
    );
    if (!targetUser) {
      throw new Error('Recipient account not found. They must have a registered account first.');
    }

    const prevOwnerId = cal.owner_user_id || cal.owner_id || null;
    cal.owner_id = targetUser.id;
    cal.owner_user_id = targetUser.id;
    cal.updated_at = new Date().toISOString();
    if (db.calendarSettings?.[cal.id]) {
      db.calendarSettings[cal.id].owner_id = targetUser.id;
    }

    if (prevOwnerId && prevOwnerId !== targetUser.id) {
      const existingPrev = (db.members || []).find(
        (m) => m.calendar_id === cal.id && m.user_id === prevOwnerId && !m.revoked_at
      );
      if (!existingPrev) {
        db.members = [
          ...(db.members || []),
          {
            id: crypto.randomUUID(),
            calendar_id: cal.id,
            user_id: prevOwnerId,
            invitation_id: null,
            member_name: actorUser.full_name || actorUser.email,
            member_email: actorUser.email,
            role: 'editor',
            resource_role: 'editor',
            can_edit_content: true,
            can_customize_theme: true,
            access_status: 'active',
            last_access_at: new Date().toISOString(),
            revoked_at: null,
            created_at: new Date().toISOString(),
          },
        ];
      }
    }

    // Remove redundant viewer membership for new owner if any
    db.members = (db.members || []).filter(
      (m) => !(m.calendar_id === cal.id && m.user_id === targetUser.id)
    );

    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: actorUser.id !== 'env-admin' ? actorUser.id : null,
        calendar_id: cal.id,
        action: 'calendar_ownership_transferred',
        details: { newOwnerId: targetUser.id, newOwnerEmail: targetUser.email },
        created_at: new Date().toISOString(),
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);

    const { family_password_hash, ...rest } = cal;
    return { ...rest, has_family_password: Boolean(family_password_hash) };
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

      // Check legacy pre-006 settings table before creating default theme row
      let fallbackThemeId: ThemeId = 'elegant-christmas';
      let fallbackPartial: Partial<InternalThemeRecord> | null = null;
      const legacyTheme = await sb
        .from('settings')
        .select('setting_value')
        .eq('calendar_id', cal.id)
        .eq('setting_key', 'theme_config')
        .maybeSingle();
      if (!legacyTheme.error && legacyTheme.data?.setting_value) {
        fallbackPartial = legacyTheme.data.setting_value as Partial<InternalThemeRecord>;
        fallbackThemeId = getThemePreset(fallbackPartial.theme_id).id;
      }

      // Seed initial calendar_settings row atomically on first read (race-safe)
      const ownerForTheme = cal.owner_user_id ?? cal.owner_id ?? null;
      const baseDefault = buildInternalThemeFromDefaults(cal.id, fallbackThemeId, ownerForTheme);
      const initial: InternalThemeRecord = fallbackPartial
        ? { ...baseDefault, ...fallbackPartial, calendar_id: cal.id, owner_id: ownerForTheme }
        : baseDefault;

      await sb
        .from('calendar_settings')
        .upsert(
          {
            calendar_id: cal.id,
            owner_id: ownerForTheme,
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
          },
          { onConflict: 'calendar_id', ignoreDuplicates: true }
        );

      const { data: seededRow } = await sb
        .from('calendar_settings')
        .select('*')
        .eq('calendar_id', cal.id)
        .maybeSingle();

      return { cal, record: (seededRow as InternalThemeRecord) || initial };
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
  // Private Family Invitations & Member Access Verification (Calendar + Memory Wall)
  // ---------------------------------------------------------------------------
  async previewInvitation(rawToken: string): Promise<InvitationPreviewResponse> {
    const cleanToken = rawToken.trim();
    const tokenHash = sha256Hex(cleanToken);
    const sb = getSupabaseAdminClient();

    if (sb) {
      const { data: inv } = await sb
        .from('family_invitations')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (!inv) {
        return {
          valid: false,
          reason: 'invalid',
          resource_type: 'calendar',
          resource_id: '',
          resource_title: 'Private Family Invitation',
          invited_role: 'viewer',
          invited_name: '',
          calendar_title: '24 Little Moments',
          baby_name: '',
          calendar_year: new Date().getFullYear(),
          expires_at: null,
          max_uses: null,
          is_unlimited: false,
        };
      }

      const resourceType: ResourceType =
        inv.resource_type === 'memory_wall' || inv.memory_wall_id ? 'memory_wall' : 'calendar';
      const invitedRole: 'viewer' | 'editor' = inv.invited_role === 'editor' ? 'editor' : 'viewer';

      const resourceId = inv.calendar_id || inv.memory_wall_id || '';
      const neutralTitle =
        resourceType === 'memory_wall'
          ? 'Private Family Memory Wall'
          : 'Private Family Advent Calendar';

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
        resource_type: resourceType,
        resource_id: resourceId,
        resource_title: neutralTitle,
        invited_role: invitedRole,
        invited_name: inv.invited_name || '',
        calendar_title: '24 Little Moments',
        ...(resourceType === 'memory_wall' ? { memory_wall_title: 'Private Family Memory Wall' } : {}),
        baby_name: '',
        calendar_year: new Date().getFullYear(),
        expires_at: inv.expires_at,
        max_uses: isUnlimited ? null : inv.max_uses,
        is_unlimited: isUnlimited,
      };
    }

    const db = readLocalDb();
    const inv = (db.familyInvitations || []).find((i) => i.token_hash === tokenHash);
    if (!inv) {
      return {
        valid: false,
        reason: 'invalid',
        resource_type: 'calendar',
        resource_id: '',
        resource_title: 'Private Family Invitation',
        invited_role: 'viewer',
        invited_name: '',
        calendar_title: '24 Little Moments',
        baby_name: '',
        calendar_year: new Date().getFullYear(),
        expires_at: null,
        max_uses: null,
        is_unlimited: false,
      };
    }

    const resourceType: ResourceType =
      inv.resource_type === 'memory_wall' || inv.memory_wall_id ? 'memory_wall' : 'calendar';
    const invitedRole: 'viewer' | 'editor' = inv.invited_role === 'editor' ? 'editor' : 'viewer';

    const resourceId = inv.calendar_id || inv.memory_wall_id || '';
    const neutralTitle =
      resourceType === 'memory_wall'
        ? 'Private Family Memory Wall'
        : 'Private Family Advent Calendar';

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
      resource_type: resourceType,
      resource_id: resourceId,
      resource_title: neutralTitle,
      invited_role: invitedRole,
      invited_name: inv.invited_name || '',
      calendar_title: '24 Little Moments',
      ...(resourceType === 'memory_wall' ? { memory_wall_title: 'Private Family Memory Wall' } : {}),
      baby_name: '',
      calendar_year: new Date().getFullYear(),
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
    resourceType: ResourceType;
    calendarId: string | null;
    memoryWallId: string | null;
    invitationId: string;
    memberId: string;
    invitedName: string;
    invitedRole: 'viewer' | 'editor';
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
          resource_type?: ResourceType;
          calendar_id?: string | null;
          memory_wall_id?: string | null;
          invitation_id?: string;
          member_id?: string;
          invited_name?: string;
          invited_role?: 'viewer' | 'editor';
        };
        if (!payload.ok) {
          if (payload.error_code === 'INVITE_REVOKED') {
            throw new Error('This invitation link has been revoked.');
          }
          if (payload.error_code === 'INVITE_EXPIRED') {
            throw new Error('This invitation link has expired.');
          }
          if (payload.error_code === 'INVITE_EXHAUSTED') {
            throw new Error('This invitation link has reached its maximum number of uses.');
          }
          throw new Error('This invitation link is invalid.');
        }

        const resourceType: ResourceType =
          payload.resource_type === 'memory_wall' || payload.memory_wall_id
            ? 'memory_wall'
            : 'calendar';
        const calId = payload.calendar_id || null;
        const wallId = payload.memory_wall_id || null;
        const invId = payload.invitation_id || '';
        const memId = payload.member_id || '';
        const finalName = payload.invited_name || 'Family Member';
        const invitedRole: 'viewer' | 'editor' =
          payload.invited_role === 'editor' ? 'editor' : 'viewer';

        await this.logActivity(calId, validUserId, 'invitation_accepted', {
          invitationId: invId,
          resourceType,
          memoryWallId: wallId,
          invitedName: finalName,
          invitedRole,
          usedCustomName: Boolean(cleanPreferred),
        }, wallId);

        return {
          resourceType,
          calendarId: calId,
          memoryWallId: wallId,
          invitationId: invId,
          memberId: memId,
          invitedName: finalName,
          invitedRole,
        };
      }

      // Optimistic Compare-And-Swap fallback when RPC is pending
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
          throw new Error('This invitation link has been revoked.');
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
        if (claimErr) throw new Error(claimErr.message);
        if (!claimedRows || claimedRows.length === 0) {
          continue;
        }

        const resourceType: ResourceType =
          inv.resource_type === 'memory_wall' || inv.memory_wall_id ? 'memory_wall' : 'calendar';
        const invitedRole: 'viewer' | 'editor' = inv.invited_role === 'editor' ? 'editor' : 'viewer';
        const memberEmail = (authenticatedUser?.email || inv.invited_email || '').trim();

        if (resourceType === 'memory_wall' && inv.memory_wall_id) {
          let existingMem: { id: string; member_name: string | null } | null = null;
          if (validUserId) {
            const { data: memRow } = await sb
              .from('memory_wall_members')
              .select('id, member_name')
              .eq('memory_wall_id', inv.memory_wall_id)
              .eq('user_id', validUserId)
              .is('revoked_at', null)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            existingMem = memRow;
          }
          const memberName =
            cleanPreferred || cleanProfileName || existingMem?.member_name?.trim() || 'Family Member';
          let memberId = '';
          if (existingMem) {
            memberId = existingMem.id;
            await sb
              .from('memory_wall_members')
              .update({
                invitation_id: inv.id,
                member_name: memberName,
                ...(memberEmail ? { member_email: memberEmail } : {}),
                resource_role: invitedRole,
                can_upload_photos: invitedRole === 'editor',
                can_customize_theme: invitedRole === 'editor',
                access_status: 'active',
                last_access_at: now,
              })
              .eq('id', existingMem.id);
          } else {
            const { data: createdMem, error: memErr } = await sb
              .from('memory_wall_members')
              .insert({
                memory_wall_id: inv.memory_wall_id,
                user_id: validUserId,
                invitation_id: inv.id,
                member_name: memberName,
                member_email: memberEmail,
                resource_role: invitedRole,
                can_upload_photos: invitedRole === 'editor',
                can_customize_theme: invitedRole === 'editor',
                access_status: 'active',
                last_access_at: now,
              })
              .select('id')
              .single();
            if (memErr || !createdMem) throw new Error(memErr?.message || 'Failed to register wall access');
            memberId = createdMem.id;
          }

          await this.logActivity(null, validUserId, 'invitation_accepted', {
            invitationId: inv.id,
            resourceType: 'memory_wall',
            memoryWallId: inv.memory_wall_id,
            invitedName: memberName,
            invitedRole,
          }, inv.memory_wall_id);

          return {
            resourceType: 'memory_wall',
            calendarId: null,
            memoryWallId: inv.memory_wall_id,
            invitationId: inv.id,
            memberId,
            invitedName: memberName,
            invitedRole,
          };
        }

        const cal = await this.ensureSupabaseCalendarSeeded(sb, inv.calendar_id || undefined);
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
              role: invitedRole === 'editor' ? 'editor' : 'family_member',
              resource_role: invitedRole,
              can_edit_content: invitedRole === 'editor',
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
              role: invitedRole === 'editor' ? 'editor' : 'family_member',
              resource_role: invitedRole,
              can_edit_content: invitedRole === 'editor',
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
          resourceType: 'calendar',
          invitedName: memberName,
          invitedRole,
          usedCustomName: Boolean(cleanPreferred),
        });

        return {
          resourceType: 'calendar',
          calendarId: cal.id,
          memoryWallId: null,
          invitationId: inv.id,
          memberId,
          invitedName: memberName,
          invitedRole,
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
      if (inv.revoked_at || inv.status === 'revoked') {
        throw new Error('This invitation link has been revoked.');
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

      const resourceType: ResourceType =
        inv.resource_type === 'memory_wall' || inv.memory_wall_id ? 'memory_wall' : 'calendar';
      const invitedRole: 'viewer' | 'editor' = inv.invited_role === 'editor' ? 'editor' : 'viewer';
      const memberEmail = (authenticatedUser?.email || inv.invited_email || '').trim();

      if (resourceType === 'memory_wall' && inv.memory_wall_id) {
        const wall = (db.memoryWalls || []).find((w) => w.id === inv.memory_wall_id);
        if (!wall) throw new Error('Memory Wall no longer exists.');

        inv.status = 'accepted';
        inv.accepted_at = inv.accepted_at || now;
        inv.last_used_at = now;
        inv.use_count = (inv.use_count || 0) + 1;

        const existingMem = authenticatedUser?.id
          ? (db.memoryWallMembers || []).find(
              (m) =>
                m.memory_wall_id === wall.id &&
                m.user_id === authenticatedUser.id &&
                !m.revoked_at
            )
          : undefined;
        const memberName =
          cleanPreferred || cleanProfileName || existingMem?.member_name?.trim() || 'Family Member';
        let memberId = '';

        if (existingMem) {
          memberId = existingMem.id;
          existingMem.invitation_id = inv.id;
          existingMem.last_access_at = now;
          existingMem.access_status = 'active';
          existingMem.member_name = memberName;
          existingMem.resource_role = invitedRole;
          existingMem.can_upload_photos = invitedRole === 'editor';
          if (invitedRole === 'viewer') {
            existingMem.can_customize_theme = false;
          }
          if (memberEmail) existingMem.member_email = memberEmail;
        } else {
          memberId = crypto.randomUUID();
          db.memoryWallMembers = [
            ...(db.memoryWallMembers || []),
            {
              id: memberId,
              memory_wall_id: wall.id,
              user_id: authenticatedUser?.id || null,
              invitation_id: inv.id,
              member_name: memberName,
              member_email: memberEmail,
              resource_role: invitedRole,
              can_upload_photos: invitedRole === 'editor',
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
            calendar_id: null,
            memory_wall_id: wall.id,
            action: 'invitation_accepted',
            details: {
              invitationId: inv.id,
              resourceType: 'memory_wall',
              invitedName: memberName,
              invitedRole,
            },
            created_at: now,
          },
          ...(db.activityLogs || []),
        ].slice(0, 150);

        writeLocalDb(db);
        return {
          resourceType: 'memory_wall',
          calendarId: null,
          memoryWallId: wall.id,
          invitationId: inv.id,
          memberId,
          invitedName: memberName,
          invitedRole,
        };
      }

      const cal = this.resolveLocalCalendar(db, inv.calendar_id || undefined);
      inv.status = 'accepted';
      inv.accepted_at = inv.accepted_at || now;
      inv.last_used_at = now;
      inv.use_count = (inv.use_count || 0) + 1;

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
        existingMem.resource_role = invitedRole;
        existingMem.role = invitedRole === 'editor' ? 'editor' : 'family_member';
        existingMem.can_edit_content = invitedRole === 'editor';
        if (invitedRole === 'viewer') {
          existingMem.can_customize_theme = false;
        }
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
            role: invitedRole === 'editor' ? 'editor' : 'family_member',
            resource_role: invitedRole,
            can_edit_content: invitedRole === 'editor',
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
          memory_wall_id: null,
          action: 'invitation_accepted',
          details: {
            invitationId: inv.id,
            resourceType: 'calendar',
            invitedName: memberName,
            invitedRole,
            usedCustomName: Boolean(cleanPreferred),
          },
          created_at: now,
        },
        ...(db.activityLogs || []),
      ].slice(0, 150);

      writeLocalDb(db);
      return {
        resourceType: 'calendar',
        calendarId: cal.id,
        memoryWallId: null,
        invitationId: inv.id,
        memberId,
        invitedName: memberName,
        invitedRole,
      };
    });
  }

  /**
   * Server-side session revocation check executed on every protected calendar, memory wall, or media request.
   */
  async verifyActiveInviteSession(
    resourceId: string,
    invitationId?: string,
    memberId?: string,
    resourceType: ResourceType = 'calendar'
  ): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    if (sb) {
      if (resourceType === 'memory_wall') {
        if (invitationId) {
          const { data: inv } = await sb
            .from('family_invitations')
            .select('id, status, revoked_at, expires_at')
            .eq('id', invitationId)
            .eq('memory_wall_id', resourceId)
            .maybeSingle();
          if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
          if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
        }
        if (memberId) {
          const { data: mem } = await sb
            .from('memory_wall_members')
            .select('id, access_status, revoked_at')
            .eq('id', memberId)
            .eq('memory_wall_id', resourceId)
            .maybeSingle();
          if (!mem || mem.revoked_at || mem.access_status !== 'active') return false;
          await sb.from('memory_wall_members').update({ last_access_at: nowIso }).eq('id', mem.id);
        }
        return Boolean(invitationId || memberId);
      }

      const cal = await this.ensureSupabaseCalendarSeeded(sb, resourceId);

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
    if (resourceType === 'memory_wall') {
      const wallExists = (db.memoryWalls || []).some((w) => w.id === resourceId);
      if (!wallExists) return false;

      if (invitationId) {
        const inv = (db.familyInvitations || []).find(
          (i) => i.id === invitationId && i.memory_wall_id === resourceId
        );
        if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
        if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
      }

      if (memberId) {
        const mem = (db.memoryWallMembers || []).find(
          (m) => m.id === memberId && m.memory_wall_id === resourceId
        );
        if (!mem || mem.revoked_at || mem.access_status !== 'active') return false;
        mem.last_access_at = nowIso;
        writeLocalDb(db);
      }

      return Boolean(invitationId || memberId);
    }

    const list = db.calendars && db.calendars.length > 0 ? db.calendars : [db.calendar];
    if (!list.some((c) => c.id === resourceId)) return false;

    if (invitationId) {
      const inv = (db.familyInvitations || []).find(
        (i) => i.id === invitationId && i.calendar_id === resourceId
      );
      if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
      if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
    }

    if (memberId) {
      const mem = (db.members || []).find(
        (m) => m.id === memberId && m.calendar_id === resourceId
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
  getDayVariantFilePath(
    day: CalendarDayAdmin,
    tier: string,
    format: 'avif' | 'webp' | 'fallback'
  ): string | null {
    const entry = day.image_variants?.[tier as ImageVariantTier];
    if (!entry) return null;
    if (format === 'avif') return entry.avif_path || null;
    if (format === 'webp') return entry.webp_path || null;
    return entry.fallback_path || null;
  }

  async getSignedUrlForDay(
    day: CalendarDayAdmin,
    scope: 'public' | 'admin'
  ): Promise<{
    photo_url: string | null;
    thumbnail_url: string | null;
    variants: SignedImageVariantsMap | null;
  }> {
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
      let variants: SignedImageVariantsMap | null = null;
      if (day.image_variants && Object.keys(day.image_variants).length > 0) {
        variants = {};
        for (const [tierKey, meta] of Object.entries(day.image_variants)) {
          if (!meta || !meta.fallback_path) continue;
          const [avifRes, webpRes, fallbackRes] = await Promise.all([
            meta.avif_path ? sb.storage.from(bucket).createSignedUrl(meta.avif_path, 900) : Promise.resolve({ data: null }),
            meta.webp_path ? sb.storage.from(bucket).createSignedUrl(meta.webp_path, 900) : Promise.resolve({ data: null }),
            sb.storage.from(bucket).createSignedUrl(meta.fallback_path, 900),
          ]);
          if (fallbackRes.data?.signedUrl) {
            variants[tierKey as ImageVariantTier] = {
              width: meta.width,
              height: meta.height,
              avif_url: avifRes.data?.signedUrl || null,
              webp_url: webpRes.data?.signedUrl || null,
              fallback_url: fallbackRes.data.signedUrl,
            };
          }
        }
        if (Object.keys(variants).length === 0) variants = null;
      }
      return { photo_url, thumbnail_url, variants };
    }

    let variants: SignedImageVariantsMap | null = null;
    if (day.image_variants && Object.keys(day.image_variants).length > 0) {
      variants = {};
      for (const [tierKey, meta] of Object.entries(day.image_variants)) {
        if (!meta || !meta.fallback_path) continue;
        variants[tierKey as ImageVariantTier] = {
          width: meta.width,
          height: meta.height,
          avif_url: meta.avif_path
            ? signMediaVariantUrl(day.id, tierKey, 'avif', meta.avif_path, scope)
            : null,
          webp_url: meta.webp_path
            ? signMediaVariantUrl(day.id, tierKey, 'webp', meta.webp_path, scope)
            : null,
          fallback_url: signMediaVariantUrl(day.id, tierKey, 'fallback', meta.fallback_path, scope),
        };
      }
      if (Object.keys(variants).length === 0) variants = null;
    }

    return {
      photo_url: day.storage_path ? signMediaUrl(day.id, 'full', day.storage_path, scope) : null,
      thumbnail_url: day.thumbnail_path ? signMediaUrl(day.id, 'thumb', day.thumbnail_path, scope) : null,
      variants,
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
      let rows = (data || []) as CalendarDayAdmin[];
      if (rows.length === 0) {
        const total = Math.min(31, Math.max(1, cal.total_days || 24));
        const seedRows = Array.from({ length: total }, (_, idx) => {
          const dayNumber = idx + 1;
          return {
            calendar_id: cal.id,
            day_number: dayNumber,
            scheduled_date: computeScheduledDate(cal.start_date || `${cal.calendar_year || 2026}-12-01`, dayNumber),
            status: 'empty',
          };
        });
        await sb
          .from('calendar_days')
          .upsert(seedRows, { onConflict: 'calendar_id,day_number', ignoreDuplicates: true });
        const { data: seeded } = await sb
          .from('calendar_days')
          .select('*')
          .eq('calendar_id', cal.id)
          .order('day_number', { ascending: true });
        rows = (seeded || []) as CalendarDayAdmin[];
      }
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
    const processed = await processUploadedImage(rawBuffer);
    const now = new Date().toISOString();
    const uniqueSuffix = crypto.randomBytes(6).toString('hex');
    const stamp = Date.now();
    const topVariant = processed.variants[processed.variants.length - 1];
    const thumbVariant = processed.variants[0];

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const dayDir = `${cal.id}/day-${String(dayNumber).padStart(2, '0')}/${stamp}-${uniqueSuffix}`;

      const { data: allDays } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id);

      const dup = (allDays || []).find(
        (d) => d.file_hash === processed.fileHash && d.day_number !== dayNumber
      );
      if (dup && !metadata?.allowDuplicate) {
        throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
      }

      const target = (allDays || []).find((d) => d.day_number === dayNumber) as
        | (CalendarDayAdmin & { image_variants?: StoredImageVariantsMap | null })
        | undefined;
      if (!target) throw new Error('Calendar day not found');

      const bucket = getStorageBucketName();
      await ensurePrivateStorageBucket(sb, bucket);

      const storedVariants: StoredImageVariantsMap = {};
      for (const v of processed.variants) {
        const avifPath = v.avif ? `${dayDir}-${v.tier}.avif` : null;
        const webpPath = v.webp ? `${dayDir}-${v.tier}.webp` : null;
        const fallbackPath = `${dayDir}-${v.tier}.${v.fallbackExt}`;

        if (avifPath && v.avif) {
          const { error: uErr } = await sb.storage
            .from(bucket)
            .upload(avifPath, v.avif, { contentType: 'image/avif', upsert: false });
          if (uErr) throw new Error(uErr.message);
        }
        if (webpPath && v.webp) {
          const { error: uErr } = await sb.storage
            .from(bucket)
            .upload(webpPath, v.webp, { contentType: 'image/webp', upsert: false });
          if (uErr) throw new Error(uErr.message);
        }
        const { error: fErr } = await sb.storage
          .from(bucket)
          .upload(fallbackPath, v.fallback, { contentType: v.fallbackMime, upsert: false });
        if (fErr) throw new Error(fErr.message);

        storedVariants[v.tier] = {
          width: v.width,
          height: v.height,
          avif_path: avifPath,
          webp_path: webpPath,
          fallback_path: fallbackPath,
        };
      }

      const fullStoragePath = storedVariants[topVariant.tier]!.fallback_path;
      const thumbStoragePath = storedVariants[thumbVariant.tier]!.fallback_path;

      const toRemove = [
        target.storage_path,
        target.thumbnail_path,
        target.original_path,
        ...extractVariantPaths(target.image_variants),
      ].filter(Boolean) as string[];
      const uniqueRemove = Array.from(new Set(toRemove)).filter(
        (p) => p !== fullStoragePath && p !== thumbStoragePath
      );
      if (uniqueRemove.length > 0) {
        await sb.storage.from(bucket).remove(uniqueRemove).catch(() => {});
      }

      const nextStatus: DayStatus =
        metadata?.status || (target.status === 'empty' ? 'draft' : (target.status as DayStatus));
      const baseUpdatePayload: Record<string, unknown> = {
        storage_path: fullStoragePath,
        thumbnail_path: thumbStoragePath,
        file_hash: processed.fileHash,
        status: nextStatus,
        published_at: nextStatus === 'published' ? target.published_at || now : target.published_at,
      };
      if (metadata?.photo_title !== undefined) baseUpdatePayload.photo_title = metadata.photo_title;
      if (metadata?.message !== undefined) baseUpdatePayload.message = metadata.message;
      if (metadata?.caption !== undefined) baseUpdatePayload.caption = metadata.caption;

      const fullUpdatePayload: Record<string, unknown> = {
        ...baseUpdatePayload,
        original_mime: processed.originalMime,
        image_width: processed.width,
        image_height: processed.height,
        is_animated: processed.isAnimated,
        image_variants: storedVariants,
      };

      let updateRes = await sb
        .from('calendar_days')
        .update(fullUpdatePayload)
        .eq('id', target.id)
        .select('*')
        .single();

      if (
        updateRes.error &&
        (isMissingColumnError(updateRes.error, 'image_variants') ||
          isMissingColumnError(updateRes.error, 'original_mime'))
      ) {
        updateRes = await sb
          .from('calendar_days')
          .update(baseUpdatePayload)
          .eq('id', target.id)
          .select('*')
          .single();
      }

      if (updateRes.error || !updateRes.data) {
        throw new Error(updateRes.error?.message || 'Failed to save photo record');
      }

      await this.logActivity(cal.id, actorUserId || null, 'photo_uploaded', {
        dayNumber,
        status: nextStatus,
      });

      const urls = await this.getSignedUrlForDay(updateRes.data as CalendarDayAdmin, 'admin');
      return {
        day: { ...(updateRes.data as CalendarDayAdmin), ...urls },
        duplicateOfDay: dup ? dup.day_number : null,
      };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const dayDir = `${cal.id}/day-${String(dayNumber).padStart(2, '0')}/${stamp}-${uniqueSuffix}`;

    const calDays = db.days.filter((d) => d.calendar_id === cal.id);
    const dup = calDays.find((d) => d.file_hash === processed.fileHash && d.day_number !== dayNumber);
    if (dup && !metadata?.allowDuplicate) {
      throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
    }

    const day = calDays.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    const storedVariants: StoredImageVariantsMap = {};
    for (const v of processed.variants) {
      const avifPath = v.avif ? `${dayDir}-${v.tier}.avif` : null;
      const webpPath = v.webp ? `${dayDir}-${v.tier}.webp` : null;
      const fallbackPath = `${dayDir}-${v.tier}.${v.fallbackExt}`;

      if (avifPath && v.avif) {
        const avifAbs = resolveSafeUploadPath(avifPath);
        fs.mkdirSync(path.dirname(avifAbs), { recursive: true });
        fs.writeFileSync(avifAbs, v.avif);
      }
      if (webpPath && v.webp) {
        const webpAbs = resolveSafeUploadPath(webpPath);
        fs.mkdirSync(path.dirname(webpAbs), { recursive: true });
        fs.writeFileSync(webpAbs, v.webp);
      }
      const fallbackAbs = resolveSafeUploadPath(fallbackPath);
      fs.mkdirSync(path.dirname(fallbackAbs), { recursive: true });
      fs.writeFileSync(fallbackAbs, v.fallback);

      storedVariants[v.tier] = {
        width: v.width,
        height: v.height,
        avif_path: avifPath,
        webp_path: webpPath,
        fallback_path: fallbackPath,
      };
    }

    const fullStoragePath = storedVariants[topVariant.tier]!.fallback_path;
    const thumbStoragePath = storedVariants[thumbVariant.tier]!.fallback_path;

    const oldPaths = [
      day.storage_path,
      day.thumbnail_path,
      day.original_path,
      ...extractVariantPaths(day.image_variants),
    ];
    for (const oldPath of oldPaths) {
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
    day.original_mime = processed.originalMime;
    day.image_width = processed.width;
    day.image_height = processed.height;
    day.is_animated = processed.isAnimated;
    day.image_variants = storedVariants;
    day.file_hash = processed.fileHash;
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

      const toRemove = Array.from(
        new Set(
          [
            day.storage_path,
            day.thumbnail_path,
            (day as CalendarDayAdmin).original_path,
            ...extractVariantPaths((day as CalendarDayAdmin).image_variants),
          ].filter(Boolean) as string[]
        )
      );
      if (toRemove.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(toRemove).catch(() => {});
      }

      const nextStatus: DayStatus = day.message?.trim() ? 'draft' : 'empty';
      const baseReset = {
        storage_path: null,
        thumbnail_path: null,
        file_hash: null,
        status: nextStatus,
      };
      let res = await sb
        .from('calendar_days')
        .update({
          ...baseReset,
          original_path: null,
          original_mime: null,
          image_width: null,
          image_height: null,
          is_animated: false,
          image_variants: null,
        })
        .eq('id', day.id)
        .select('*')
        .single();
      if (
        res.error &&
        (isMissingColumnError(res.error, 'image_variants') ||
          isMissingColumnError(res.error, 'original_path'))
      ) {
        res = await sb.from('calendar_days').update(baseReset).eq('id', day.id).select('*').single();
      }
      if (res.error || !res.data) throw new Error(res.error?.message || 'Failed to delete photo');
      await this.logActivity(cal.id, actorUserId || null, 'photo_deleted', { dayNumber });
      return {
        ...(res.data as CalendarDayAdmin),
        photo_url: null,
        thumbnail_url: null,
        variants: null,
      };
    }

    const db = readLocalDb();
    const cal = this.resolveLocalCalendar(db, calendarId);
    const day = db.days.find((d) => d.calendar_id === cal.id && d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    const oldPaths = [
      day.storage_path,
      day.thumbnail_path,
      day.original_path,
      ...extractVariantPaths(day.image_variants),
    ];
    for (const oldPath of oldPaths) {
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
    day.original_path = null;
    day.original_mime = null;
    day.image_width = null;
    day.image_height = null;
    day.is_animated = false;
    day.image_variants = null;
    day.file_hash = null;
    day.photo_url = null;
    day.thumbnail_url = null;
    day.variants = null;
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
  // Family Invitations Management (Calendars & Memory Walls)
  // ---------------------------------------------------------------------------
  async listFamilyInvitations(
    calendarId?: string,
    memoryWallId?: string
  ): Promise<FamilyInvitationRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      let query = sb
        .from('family_invitations')
        .select(
          'id, resource_type, calendar_id, memory_wall_id, invited_name, invited_email, invited_role, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .order('created_at', { ascending: false });

      if (memoryWallId) {
        query = query.eq('memory_wall_id', memoryWallId);
      } else {
        const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
        query = query.eq('calendar_id', cal.id);
      }
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return ((data || []) as FamilyInvitationRecord[]).map((row) => ({
        ...row,
        resource_type:
          row.resource_type === 'memory_wall' || row.memory_wall_id ? 'memory_wall' : 'calendar',
        invited_role: row.invited_role === 'editor' ? 'editor' : 'viewer',
        status: computeEffectiveInvitationStatus(row),
      }));
    }

    const db = readLocalDb();
    let targetWallId: string | null = null;
    let targetCalId: string | null = null;
    if (memoryWallId) {
      targetWallId = memoryWallId;
    } else {
      targetCalId = this.resolveLocalCalendar(db, calendarId).id;
    }

    return [...(db.familyInvitations || [])]
      .filter((i) =>
        targetWallId ? i.memory_wall_id === targetWallId : i.calendar_id === targetCalId
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ token_hash: _h, created_by: _cb, ...rest }) => ({
        ...rest,
        resource_type:
          rest.resource_type === 'memory_wall' || rest.memory_wall_id
            ? 'memory_wall'
            : 'calendar',
        invited_role: rest.invited_role === 'editor' ? 'editor' : 'viewer',
        status: computeEffectiveInvitationStatus(rest),
      }));
  }

  async createFamilyInvitation(input: {
    calendar_id?: string;
    memory_wall_id?: string;
    resource_type?: ResourceType;
    invited_role?: 'viewer' | 'editor';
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
    const resourceType: ResourceType =
      input.resource_type === 'memory_wall' || input.memory_wall_id ? 'memory_wall' : 'calendar';
    const invitedRole: 'viewer' | 'editor' = input.invited_role === 'editor' ? 'editor' : 'viewer';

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
      const validCreatedBy =
        input.created_by && input.created_by !== 'env-admin' ? input.created_by : null;

      let calId: string | null = null;
      let wallId: string | null = null;
      if (resourceType === 'memory_wall') {
        if (!input.memory_wall_id) throw new Error('memory_wall_id is required');
        wallId = input.memory_wall_id;
      } else {
        const cal = await this.ensureSupabaseCalendarSeeded(sb, input.calendar_id);
        calId = cal.id;
      }

      const { data, error } = await sb
        .from('family_invitations')
        .insert({
          resource_type: resourceType,
          calendar_id: calId,
          memory_wall_id: wallId,
          invited_role: invitedRole,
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
          'id, resource_type, calendar_id, memory_wall_id, invited_name, invited_email, invited_role, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .single();
      if (error || !data) throw new Error(error?.message || 'Failed to create invitation');

      await this.logActivity(calId, validCreatedBy, 'invitation_created', {
        resourceType,
        memoryWallId: wallId,
        invitedName,
        invitedEmail,
        invitedRole,
        maxUses,
      }, wallId);

      return { invitation: data as FamilyInvitationRecord, rawToken };
    }

    const db = readLocalDb();
    let calId: string | null = null;
    let wallId: string | null = null;
    if (resourceType === 'memory_wall') {
      const wall = (db.memoryWalls || []).find((w) => w.id === input.memory_wall_id);
      if (!wall) throw new Error('Memory Wall not found');
      wallId = wall.id;
    } else {
      calId = this.resolveLocalCalendar(db, input.calendar_id).id;
    }

    const record: InternalInvitationRecord = {
      id: crypto.randomUUID(),
      resource_type: resourceType,
      calendar_id: calId,
      memory_wall_id: wallId,
      invited_role: invitedRole,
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
    calendarId?: string,
    memoryWallId?: string
  ): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const sb = getSupabaseAdminClient();

    if (sb) {
      let existingQuery = sb.from('family_invitations').select('*').eq('id', invitationId);
      if (memoryWallId) {
        existingQuery = existingQuery.eq('memory_wall_id', memoryWallId);
      } else {
        const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
        existingQuery = existingQuery.eq('calendar_id', cal.id);
      }
      const { data: existing } = await existingQuery.single();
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
          'id, resource_type, calendar_id, memory_wall_id, invited_name, invited_email, invited_role, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to regenerate invitation');

      await this.logActivity(existing.calendar_id || null, actorUserId || null, 'invitation_resent', {
        invitationId,
        invitedName: existing.invited_name,
      }, existing.memory_wall_id || null);

      return { invitation: updated as FamilyInvitationRecord, rawToken };
    }

    const db = readLocalDb();
    const targetCalId = memoryWallId ? null : this.resolveLocalCalendar(db, calendarId).id;
    const inv = (db.familyInvitations || []).find((i) =>
      memoryWallId
        ? i.id === invitationId && i.memory_wall_id === memoryWallId
        : i.id === invitationId && i.calendar_id === targetCalId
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
    calendarId?: string,
    memoryWallId?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      if (memoryWallId) {
        const { error } = await sb
          .from('family_invitations')
          .update({ status: 'revoked', revoked_at: now })
          .eq('id', invitationId)
          .eq('memory_wall_id', memoryWallId);
        if (error) throw new Error(error.message);

        await sb
          .from('memory_wall_members')
          .update({ access_status: 'revoked', revoked_at: now })
          .eq('invitation_id', invitationId)
          .eq('memory_wall_id', memoryWallId);

        await this.logActivity(null, actorUserId || null, 'invitation_revoked', { invitationId }, memoryWallId);
        return;
      }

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
    const targetCalId = memoryWallId ? null : this.resolveLocalCalendar(db, calendarId).id;
    const inv = (db.familyInvitations || []).find((i) =>
      memoryWallId
        ? i.id === invitationId && i.memory_wall_id === memoryWallId
        : i.id === invitationId && i.calendar_id === targetCalId
    );
    if (!inv) throw new Error('Invitation not found');
    inv.status = 'revoked';
    inv.revoked_at = now;
    if (memoryWallId) {
      for (const mem of db.memoryWallMembers || []) {
        if (mem.invitation_id === invitationId && mem.memory_wall_id === memoryWallId) {
          mem.access_status = 'revoked';
          mem.revoked_at = now;
        }
      }
    } else {
      for (const mem of db.members || []) {
        if (mem.invitation_id === invitationId) {
          mem.access_status = 'revoked';
          mem.revoked_at = now;
        }
      }
    }
    writeLocalDb(db);
  }

  async deleteFamilyInvitation(
    invitationId: string,
    actorUserId?: string,
    calendarId?: string,
    memoryWallId?: string
  ): Promise<void> {
    await this.revokeFamilyInvitation(invitationId, actorUserId, calendarId, memoryWallId);
    const sb = getSupabaseAdminClient();
    if (sb) {
      if (memoryWallId) {
        await sb
          .from('family_invitations')
          .delete()
          .eq('id', invitationId)
          .eq('memory_wall_id', memoryWallId);
      } else {
        const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
        await sb
          .from('family_invitations')
          .delete()
          .eq('id', invitationId)
          .eq('calendar_id', cal.id);
      }
      return;
    }
    const db = readLocalDb();
    db.familyInvitations = (db.familyInvitations || []).filter((i) => i.id !== invitationId);
    writeLocalDb(db);
  }

  // ---------------------------------------------------------------------------
  // Family Members Management (Resource-Scoped Only — Never Mutates profiles.role)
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
        const resourceRole: ResourceRole =
          m.resource_role === 'owner'
            ? 'owner'
            : m.resource_role === 'editor' || m.can_edit_content || ['admin', 'parent', 'editor'].includes(m.role)
            ? 'editor'
            : 'viewer';
        return {
          ...m,
          resource_role: resourceRole,
          can_edit_content: resourceRole !== 'viewer',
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
        const resourceRole: ResourceRole =
          m.resource_role === 'owner'
            ? 'owner'
            : m.resource_role === 'editor' || m.can_edit_content || ['admin', 'parent', 'editor'].includes(m.role)
            ? 'editor'
            : 'viewer';
        return {
          ...m,
          resource_role: resourceRole,
          can_edit_content: resourceRole !== 'viewer',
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
        .select('id, user_id, invitation_id, member_name, resource_role')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');
      const ownerUid = cal.owner_user_id || cal.owner_id;
      if (member.resource_role === 'owner' || (ownerUid && member.user_id === ownerUid)) {
        throw new Error('Cannot revoke the calendar owner. Transfer ownership first.');
      }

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
    const ownerUid = cal.owner_user_id || cal.owner_id;
    if (member.resource_role === 'owner' || (ownerUid && member.user_id === ownerUid)) {
      throw new Error('Cannot revoke the calendar owner. Transfer ownership first.');
    }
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
    const resourceRole: ResourceRole = role === 'family_member' ? 'viewer' : 'editor';
    return this.updateMemberPermissions(
      memberId,
      { role, resource_role: resourceRole },
      actorUserId,
      calendarId
    );
  }

  async updateMemberPermissions(
    memberId: string,
    updates: {
      role?: 'parent' | 'editor' | 'family_member';
      resource_role?: 'editor' | 'viewer';
      can_customize_theme?: boolean;
      can_edit_content?: boolean;
    },
    actorUserId?: string,
    calendarId?: string
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    const resolvedResourceRole: 'editor' | 'viewer' | undefined =
      updates.resource_role ??
      (updates.role === 'family_member'
        ? 'viewer'
        : updates.role === 'editor' || updates.role === 'parent'
        ? 'editor'
        : undefined);
    const legacyRole: 'editor' | 'family_member' | undefined =
      updates.role === 'parent'
        ? 'parent' as unknown as 'editor'
        : resolvedResourceRole === 'editor'
        ? 'editor'
        : resolvedResourceRole === 'viewer'
        ? 'family_member'
        : undefined;

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb, calendarId);
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, user_id, member_name, role, resource_role')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');
      if (member.resource_role === 'owner') {
        throw new Error('Cannot downgrade the calendar owner. Use ownership transfer instead.');
      }

      const patch: Record<string, unknown> = {};
      if (updates.role !== undefined || resolvedResourceRole !== undefined) {
        patch.role = updates.role || legacyRole || 'family_member';
        patch.resource_role = resolvedResourceRole || 'viewer';
        patch.can_edit_content = (resolvedResourceRole || 'viewer') === 'editor';
      }
      if (updates.can_edit_content !== undefined) {
        patch.can_edit_content = Boolean(updates.can_edit_content);
      }
      if (updates.can_customize_theme !== undefined) {
        patch.can_customize_theme =
          (resolvedResourceRole ?? member.resource_role) === 'viewer'
            ? false
            : Boolean(updates.can_customize_theme);
      }

      if (Object.keys(patch).length > 0) {
        const res = await sb.from('calendar_members').update(patch).eq('id', memberId);
        if (res.error) throw new Error(res.error.message);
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
    if (member.resource_role === 'owner') {
      throw new Error('Cannot downgrade the calendar owner. Use ownership transfer instead.');
    }

    if (updates.role !== undefined || resolvedResourceRole !== undefined) {
      member.role = updates.role || (resolvedResourceRole === 'editor' ? 'editor' : 'family_member');
      member.resource_role = resolvedResourceRole || 'viewer';
      member.can_edit_content = member.resource_role === 'editor';
    }
    if (updates.can_edit_content !== undefined) {
      member.can_edit_content = Boolean(updates.can_edit_content);
    }
    if (updates.can_customize_theme !== undefined) {
      member.can_customize_theme =
        member.resource_role === 'viewer' ? false : Boolean(updates.can_customize_theme);
    }
    writeLocalDb(db);
  }

  // ---------------------------------------------------------------------------
  // Activity Logs
  // ---------------------------------------------------------------------------
  async logActivity(
    calendarId: string | null,
    userId: string | null,
    action: string,
    details: Record<string, unknown> = {},
    memoryWallId: string | null = null
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    const safeUserId = userId && userId !== 'env-admin' ? userId : null;
    if (sb) {
      try {
        await sb.from('activity_logs').insert({
          calendar_id: calendarId,
          memory_wall_id: memoryWallId,
          user_id: safeUserId,
          action,
          details,
        });
      } catch {
        // Non-fatal activity logging failure
      }
      return;
    }
    const db = readLocalDb();
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: safeUserId,
        calendar_id: calendarId,
        memory_wall_id: memoryWallId,
        action,
        details,
        created_at: new Date().toISOString(),
      },
      ...(db.activityLogs || []),
    ].slice(0, 150);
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
            variants: null,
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

  // ---------------------------------------------------------------------------
  // Multi-Tenant Standalone Memory Walls & Personal Workspace
  // ---------------------------------------------------------------------------
  private async signMemoryWallRecord(
    record: InternalMemoryWallRecord,
    scope: 'public' | 'admin'
  ): Promise<MemoryWallRecord> {
    let background_image_url: string | null = null;
    let background_fallback_url: string | null = null;
    let background_mobile_variant_url: string | null = null;
    let mobile_background_image_url: string | null = null;
    let mobile_background_fallback_url: string | null = null;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      if (record.background_image_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(record.background_image_path, 900);
        background_image_url = data?.signedUrl || null;
      }
      if (record.background_image_fallback_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(record.background_image_fallback_path, 900);
        background_fallback_url = data?.signedUrl || null;
      }
      if (record.background_image_mobile_variant_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(record.background_image_mobile_variant_path, 900);
        background_mobile_variant_url = data?.signedUrl || null;
      }
      if (record.mobile_background_image_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(record.mobile_background_image_path, 900);
        mobile_background_image_url = data?.signedUrl || null;
      }
      if (record.mobile_background_image_fallback_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(record.mobile_background_image_fallback_path, 900);
        mobile_background_fallback_url = data?.signedUrl || null;
      }
    } else {
      background_image_url = record.background_image_path
        ? signMemoryWallBgMediaUrl(record.id, 'desktop-webp', record.background_image_path, scope)
        : null;
      background_fallback_url = record.background_image_fallback_path
        ? signMemoryWallBgMediaUrl(record.id, 'desktop-fallback', record.background_image_fallback_path, scope)
        : null;
      background_mobile_variant_url = record.background_image_mobile_variant_path
        ? signMemoryWallBgMediaUrl(record.id, 'desktop-mobile', record.background_image_mobile_variant_path, scope)
        : null;
      mobile_background_image_url = record.mobile_background_image_path
        ? signMemoryWallBgMediaUrl(record.id, 'mobile-webp', record.mobile_background_image_path, scope)
        : null;
      mobile_background_fallback_url = record.mobile_background_image_fallback_path
        ? signMemoryWallBgMediaUrl(record.id, 'mobile-fallback', record.mobile_background_image_fallback_path, scope)
        : null;
    }

    const {
      background_image_path,
      background_image_fallback_path,
      background_image_mobile_variant_path,
      mobile_background_image_path,
      mobile_background_image_fallback_path,
      ...rest
    } = record;

    return {
      ...rest,
      background_image_url,
      background_fallback_url,
      background_mobile_variant_url,
      mobile_background_image_url,
      mobile_background_fallback_url,
      has_desktop_image: Boolean(background_image_path || background_image_fallback_path),
      has_mobile_image: Boolean(mobile_background_image_path || mobile_background_image_fallback_path),
    };
  }

  private async signMemoryWallEntry(
    entry: MemoryWallEntryRecord,
    scope: 'public' | 'admin'
  ): Promise<MemoryWallEntryRecord> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      let photo_url: string | null = null;
      let thumbnail_url: string | null = null;
      if (entry.storage_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(entry.storage_path, 900);
        photo_url = data?.signedUrl || null;
      }
      if (entry.thumbnail_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(entry.thumbnail_path, 900);
        thumbnail_url = data?.signedUrl || null;
      }
      return { ...entry, photo_url, thumbnail_url };
    }
    return {
      ...entry,
      photo_url: entry.storage_path
        ? signMemoryWallEntryMediaUrl(entry.memory_wall_id, entry.id, 'full', entry.storage_path, scope)
        : null,
      thumbnail_url: entry.thumbnail_path
        ? signMemoryWallEntryMediaUrl(entry.memory_wall_id, entry.id, 'thumb', entry.thumbnail_path, scope)
        : null,
    };
  }

  async getMemoryWallPermissions(
    wallId: string,
    user: UserProfile
  ): Promise<{
    role: ResourceRole | null;
    canEditContent: boolean;
    canCustomizeTheme: boolean;
  }> {
    if (user.id === 'env-admin' || user.role === 'admin') {
      return { role: 'owner', canEditContent: true, canCustomizeTheme: true };
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: wall } = await sb
        .from('memory_walls')
        .select('id, owner_user_id')
        .eq('id', wallId)
        .maybeSingle();
      if (!wall) return { role: null, canEditContent: false, canCustomizeTheme: false };
      if (wall.owner_user_id === user.id) {
        return { role: 'owner', canEditContent: true, canCustomizeTheme: true };
      }
      const { data: mem } = await sb
        .from('memory_wall_members')
        .select('resource_role, can_upload_photos, can_customize_theme, access_status, revoked_at')
        .eq('memory_wall_id', wallId)
        .eq('user_id', user.id)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();
      if (!mem) return { role: null, canEditContent: false, canCustomizeTheme: false };
      if (mem.resource_role === 'owner') {
        return { role: 'owner', canEditContent: true, canCustomizeTheme: true };
      }
      if (mem.resource_role === 'editor') {
        return {
          role: 'editor',
          canEditContent: true,
          canCustomizeTheme: Boolean(mem.can_customize_theme),
        };
      }
      return { role: 'viewer', canEditContent: false, canCustomizeTheme: false };
    }

    const db = readLocalDb();
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (!wall) return { role: null, canEditContent: false, canCustomizeTheme: false };
    if (wall.owner_user_id === user.id) {
      return { role: 'owner', canEditContent: true, canCustomizeTheme: true };
    }
    const mem = (db.memoryWallMembers || []).find(
      (m) =>
        m.memory_wall_id === wallId &&
        m.user_id === user.id &&
        m.access_status === 'active' &&
        !m.revoked_at
    );
    if (!mem) return { role: null, canEditContent: false, canCustomizeTheme: false };
    if (mem.resource_role === 'owner') {
      return { role: 'owner', canEditContent: true, canCustomizeTheme: true };
    }
    if (mem.resource_role === 'editor') {
      return {
        role: 'editor',
        canEditContent: true,
        canCustomizeTheme: Boolean(mem.can_customize_theme),
      };
    }
    return { role: 'viewer', canEditContent: false, canCustomizeTheme: false };
  }

  async isMemoryWallOwner(wallId: string, user: UserProfile): Promise<boolean> {
    const perms = await this.getMemoryWallPermissions(wallId, user);
    return perms.role === 'owner';
  }

  async hasActiveMemoryWallMemberAccess(wallId: string, userId: string): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: mem } = await sb
        .from('memory_wall_members')
        .select('id, invitation_id')
        .eq('memory_wall_id', wallId)
        .eq('user_id', userId)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();
      if (!mem) return false;
      if (mem.invitation_id) {
        const { data: inv } = await sb
          .from('family_invitations')
          .select('revoked_at, status, expires_at')
          .eq('id', mem.invitation_id)
          .maybeSingle();
        if (inv && (inv.revoked_at || inv.status === 'revoked')) return false;
        if (inv?.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
      }
      return true;
    }

    const db = readLocalDb();
    return Boolean(
      (db.memoryWallMembers || []).some(
        (m) =>
          m.memory_wall_id === wallId &&
          m.user_id === userId &&
          m.access_status === 'active' &&
          !m.revoked_at
      )
    );
  }

  async listUserMemoryWalls(user: UserProfile): Promise<{
    owned: MemoryWallSummary[];
    shared: MemoryWallSummary[];
  }> {
    const isPlatformAdmin = user.role === 'admin' || user.id === 'env-admin';
    const sb = getSupabaseAdminClient();

    if (sb) {
      try {
        const { data: allWalls, error } = await sb
          .from('memory_walls')
          .select('*')
          .order('updated_at', { ascending: false });
        if (error) {
          if (isMissingRelationError(error)) return { owned: [], shared: [] };
          throw new Error(error.message);
        }
        const walls = (allWalls || []) as InternalMemoryWallRecord[];
        const wallIds = walls.map((w) => w.id);
        const [{ data: memberships }, { data: allMembers }, { data: allEntries }, { data: profiles }] =
          await Promise.all([
            user.id === 'env-admin'
              ? Promise.resolve({ data: [] as MemoryWallMemberRecord[] })
              : sb
                  .from('memory_wall_members')
                  .select('*')
                  .eq('user_id', user.id)
                  .eq('access_status', 'active')
                  .is('revoked_at', null),
            wallIds.length > 0
              ? sb
                  .from('memory_wall_members')
                  .select('memory_wall_id')
                  .in('memory_wall_id', wallIds)
                  .eq('access_status', 'active')
                  .is('revoked_at', null)
              : Promise.resolve({ data: [] as Array<{ memory_wall_id: string }> }),
            wallIds.length > 0
              ? sb
                  .from('memory_wall_entries')
                  .select('id, memory_wall_id, thumbnail_path, storage_path')
                  .in('memory_wall_id', wallIds)
                  .order('created_at', { ascending: false })
              : Promise.resolve({
                  data: [] as Array<{
                    id: string;
                    memory_wall_id: string;
                    thumbnail_path: string | null;
                    storage_path: string | null;
                  }>,
                }),
            sb.from('profiles').select('id, full_name, email'),
          ]);

        const memByWall = new Map(
          ((memberships || []) as MemoryWallMemberRecord[]).map((m) => [m.memory_wall_id, m])
        );
        const memberCountByWall = new Map<string, number>();
        for (const m of (allMembers || []) as Array<{ memory_wall_id: string }>) {
          memberCountByWall.set(m.memory_wall_id, (memberCountByWall.get(m.memory_wall_id) || 0) + 1);
        }
        const ownerNameById = new Map<string, string>();
        for (const p of (profiles || []) as Array<{ id: string; full_name?: string; email?: string }>) {
          ownerNameById.set(p.id, p.full_name?.trim() || p.email || 'Member');
        }
        const entriesCountByWall = new Map<string, number>();
        const coverByWall = new Map<string, { thumbnail_path: string | null; storage_path: string | null }>();
        for (const e of (allEntries || []) as Array<{
          memory_wall_id: string;
          thumbnail_path: string | null;
          storage_path: string | null;
        }>) {
          entriesCountByWall.set(e.memory_wall_id, (entriesCountByWall.get(e.memory_wall_id) || 0) + 1);
          if (!coverByWall.has(e.memory_wall_id) && (e.thumbnail_path || e.storage_path)) {
            coverByWall.set(e.memory_wall_id, e);
          }
        }

        const bucket = getStorageBucketName();
        const owned: MemoryWallSummary[] = [];
        const shared: MemoryWallSummary[] = [];

        for (const wall of walls) {
          const mem = memByWall.get(wall.id);
          const isDirectOwner = wall.owner_user_id === user.id || (isPlatformAdmin && !wall.owner_user_id);
          const isMemberOwner = Boolean(mem && mem.resource_role === 'owner');
          if (!isPlatformAdmin && !isDirectOwner && !mem) continue;

          const isOwner = isDirectOwner || isMemberOwner;
          const resourceRole: ResourceRole = isOwner
            ? 'owner'
            : mem?.resource_role === 'editor' || isPlatformAdmin
            ? 'editor'
            : 'viewer';
          const canEditContent = resourceRole === 'owner' || resourceRole === 'editor' || isPlatformAdmin;
          const canCustomizeTheme =
            isOwner || isPlatformAdmin || Boolean(resourceRole === 'editor' && mem?.can_customize_theme);
          const sharedCount = memberCountByWall.get(wall.id) || 0;
          const sharingStatus: MemoryWallSummary['sharing_status'] =
            wall.access_mode === 'public' ? 'public' : sharedCount > 0 ? 'shared' : 'private';

          let coverUrl: string | null = null;
          const cover = coverByWall.get(wall.id);
          const targetPath = cover?.thumbnail_path || cover?.storage_path;
          if (targetPath) {
            const { data: signed } = await sb.storage.from(bucket).createSignedUrl(targetPath, 900);
            coverUrl = signed?.signedUrl || null;
          }

          const summary: MemoryWallSummary = {
            id: wall.id,
            owner_user_id: wall.owner_user_id,
            owner_name: wall.owner_user_id
              ? ownerNameById.get(wall.owner_user_id) || 'Owner'
              : 'Platform Studio',
            title: wall.title,
            description: wall.description || '',
            theme_id: getThemePreset(wall.theme_id).id,
            layout_style: (wall.layout_style || 'masonry') as MemoryWallLayout,
            access_mode: wall.access_mode,
            cover_url: coverUrl,
            entries_count: entriesCountByWall.get(wall.id) || 0,
            shared_members_count: sharedCount,
            sharing_status: sharingStatus,
            is_owner: isOwner,
            resource_role: resourceRole,
            can_edit_content: canEditContent,
            can_upload_photos: canEditContent,
            can_customize_theme: canCustomizeTheme,
            is_archived: Boolean(wall.is_archived),
            created_at: wall.created_at,
            updated_at: wall.updated_at,
          };

          if (isOwner) owned.push(summary);
          else shared.push(summary);
        }

        return { owned, shared };
      } catch (err) {
        if (isMissingRelationError(err as { message?: string; code?: string })) {
          return { owned: [], shared: [] };
        }
        throw err;
      }
    }

    const db = readLocalDb();
    const ownerNameById = new Map<string, string>(
      (db.users || []).map((u) => [u.id, u.full_name?.trim() || u.email])
    );
    const owned: MemoryWallSummary[] = [];
    const shared: MemoryWallSummary[] = [];

    for (const wall of [...(db.memoryWalls || [])].sort((a, b) =>
      b.updated_at.localeCompare(a.updated_at)
    )) {
      const mem = (db.memoryWallMembers || []).find(
        (m) =>
          m.memory_wall_id === wall.id &&
          m.user_id === user.id &&
          m.access_status === 'active' &&
          !m.revoked_at
      );
      const isDirectOwner = wall.owner_user_id === user.id || (isPlatformAdmin && !wall.owner_user_id);
      const isMemberOwner = Boolean(mem && mem.resource_role === 'owner');
      if (!isPlatformAdmin && !isDirectOwner && !mem) continue;

      const isOwner = isDirectOwner || isMemberOwner;
      const resourceRole: ResourceRole = isOwner
        ? 'owner'
        : mem?.resource_role === 'editor' || isPlatformAdmin
        ? 'editor'
        : 'viewer';
      const canEditContent = resourceRole === 'owner' || resourceRole === 'editor' || isPlatformAdmin;
      const canCustomizeTheme =
        isOwner || isPlatformAdmin || Boolean(resourceRole === 'editor' && mem?.can_customize_theme);
      const sharedCount = (db.memoryWallMembers || []).filter(
        (m) => m.memory_wall_id === wall.id && m.access_status === 'active' && !m.revoked_at
      ).length;
      const sharingStatus: MemoryWallSummary['sharing_status'] =
        wall.access_mode === 'public' ? 'public' : sharedCount > 0 ? 'shared' : 'private';

      const wallEntries = (db.memoryWallEntries || []).filter((e) => e.memory_wall_id === wall.id);
      const coverEntry = wallEntries.find((e) => Boolean(e.thumbnail_path || e.storage_path));
      const coverUrl = coverEntry
        ? signMemoryWallEntryMediaUrl(
            wall.id,
            coverEntry.id,
            coverEntry.thumbnail_path ? 'thumb' : 'full',
            (coverEntry.thumbnail_path || coverEntry.storage_path)!,
            'admin'
          )
        : null;

      const summary: MemoryWallSummary = {
        id: wall.id,
        owner_user_id: wall.owner_user_id,
        owner_name: wall.owner_user_id ? ownerNameById.get(wall.owner_user_id) || 'Owner' : 'Platform Studio',
        title: wall.title,
        description: wall.description || '',
        theme_id: getThemePreset(wall.theme_id).id,
        layout_style: (wall.layout_style || 'masonry') as MemoryWallLayout,
        access_mode: wall.access_mode,
        cover_url: coverUrl,
        entries_count: wallEntries.length,
        shared_members_count: sharedCount,
        sharing_status: sharingStatus,
        is_owner: isOwner,
        resource_role: resourceRole,
        can_edit_content: canEditContent,
        can_upload_photos: canEditContent,
        can_customize_theme: canCustomizeTheme,
        is_archived: Boolean(wall.is_archived),
        created_at: wall.created_at,
        updated_at: wall.updated_at,
      };

      if (isOwner) owned.push(summary);
      else shared.push(summary);
    }

    return { owned, shared };
  }

  async getWorkspaceOverview(user: UserProfile): Promise<WorkspaceOverviewResponse> {
    const [allCalendars, walls] = await Promise.all([
      this.listUserCalendars(user),
      this.listUserMemoryWalls(user),
    ]);
    const ownedCalendars = allCalendars.filter((c) => c.is_owner);
    const sharedCalendars = allCalendars.filter((c) => !c.is_owner);

    const accessibleCalendarIds = allCalendars.map((c) => c.id);
    const accessibleWallIds = [...walls.owned, ...walls.shared].map((w) => w.id);
    let recentActivity: ActivityLogRecord[] = [];
    const sb = getSupabaseAdminClient();
    if (sb) {
      try {
        const filters: string[] = [];
        if (user.id !== 'env-admin') filters.push(`user_id.eq.${user.id}`);
        if (accessibleCalendarIds.length > 0) {
          filters.push(`calendar_id.in.(${accessibleCalendarIds.join(',')})`);
        }
        if (accessibleWallIds.length > 0) {
          filters.push(`memory_wall_id.in.(${accessibleWallIds.join(',')})`);
        }
        if (filters.length > 0) {
          const { data } = await sb
            .from('activity_logs')
            .select('*')
            .or(filters.join(','))
            .order('created_at', { ascending: false })
            .limit(15);
          recentActivity = (data || []) as ActivityLogRecord[];
        }
      } catch {
        recentActivity = [];
      }
    } else {
      const db = readLocalDb();
      const calSet = new Set(accessibleCalendarIds);
      const wallSet = new Set(accessibleWallIds);
      recentActivity = (db.activityLogs || [])
        .filter(
          (a) =>
            a.user_id === user.id ||
            (a.calendar_id && calSet.has(a.calendar_id)) ||
            (a.memory_wall_id && wallSet.has(a.memory_wall_id))
        )
        .slice(0, 15);
    }

    return {
      user,
      ownedCalendars,
      sharedCalendars,
      ownedMemoryWalls: walls.owned,
      sharedMemoryWalls: walls.shared,
      recentActivity,
      storageBackend: isSupabaseBackendConfigured() ? 'supabase' : 'local',
      counts: {
        ownedCalendars: ownedCalendars.length,
        sharedCalendars: sharedCalendars.length,
        ownedMemoryWalls: walls.owned.length,
        sharedMemoryWalls: walls.shared.length,
        totalPhotos:
          ownedCalendars.reduce((sum, c) => sum + (c.photos_count || 0), 0) +
          walls.owned.reduce((sum, w) => sum + (w.entries_count || 0), 0),
      },
    };
  }

  async createMemoryWall(
    input: {
      title: string;
      description?: string;
      theme_id?: ThemeId;
      layout_style?: MemoryWallLayout;
      access_mode?: AccessMode;
    },
    owner: UserProfile
  ): Promise<MemoryWallRecord> {
    const ownerUuid = owner.id !== 'env-admin' ? owner.id : null;
    if (!ownerUuid) {
      throw new Error('Sign in with a registered user account to own a Memory Wall.');
    }
    const preset = getThemePreset(input.theme_id);
    const now = new Date().toISOString();
    const layoutStyle: MemoryWallLayout = input.layout_style || 'masonry';
    const accessMode: AccessMode = input.access_mode || 'invite';
    const defaults = buildDefaultThemeConfig(preset.id, '', ownerUuid);

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: inserted, error } = await sb
        .from('memory_walls')
        .insert({
          owner_user_id: ownerUuid,
          title: input.title.trim(),
          description: (input.description || '').trim(),
          theme_id: preset.id,
          layout_style: layoutStyle,
          background_type: defaults.background_type,
          background_preset_id: defaults.background_preset_id,
          use_same_background_on_mobile: defaults.use_same_background_on_mobile,
          background_color: defaults.background_color,
          gradient_settings: defaults.gradient_settings,
          background_position: defaults.background_position,
          background_overlay: defaults.background_overlay,
          background_effects: defaults.background_effects,
          typography_settings: defaults.typography_settings,
          tile_settings: defaults.tile_settings,
          custom_design_settings: defaults.custom_design_settings,
          access_mode: accessMode,
          public_wall_enabled: accessMode === 'public',
          is_archived: false,
        })
        .select('*')
        .single();
      if (error || !inserted) throw new Error(error?.message || 'Failed to create Memory Wall');
      await this.logActivity(
        null,
        ownerUuid,
        'memory_wall_created',
        {
          title: inserted.title,
          themeId: preset.id,
        },
        inserted.id
      );
      return this.signMemoryWallRecord(inserted as InternalMemoryWallRecord, 'admin');
    }

    const db = readLocalDb();
    const record: InternalMemoryWallRecord = {
      id: crypto.randomUUID(),
      owner_user_id: ownerUuid,
      title: input.title.trim(),
      description: (input.description || '').trim(),
      theme_id: preset.id,
      layout_style: layoutStyle,
      background_type: defaults.background_type,
      background_preset_id: defaults.background_preset_id,
      use_same_background_on_mobile: defaults.use_same_background_on_mobile,
      background_color: defaults.background_color,
      gradient_settings: defaults.gradient_settings,
      background_position: defaults.background_position,
      background_overlay: defaults.background_overlay,
      background_effects: defaults.background_effects,
      typography_settings: defaults.typography_settings,
      tile_settings: defaults.tile_settings,
      custom_design_settings: defaults.custom_design_settings,
      background_image_path: null,
      background_image_fallback_path: null,
      background_image_mobile_variant_path: null,
      mobile_background_image_path: null,
      mobile_background_image_fallback_path: null,
      access_mode: accessMode,
      public_wall_enabled: accessMode === 'public',
      is_archived: false,
      created_at: now,
      updated_at: now,
    };
    db.memoryWalls = [record, ...(db.memoryWalls || [])];
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: ownerUuid,
        calendar_id: null,
        memory_wall_id: record.id,
        action: 'memory_wall_created',
        details: { title: record.title, themeId: preset.id },
        created_at: now,
      },
      ...(db.activityLogs || []),
    ].slice(0, 150);
    writeLocalDb(db);
    return this.signMemoryWallRecord(record, 'admin');
  }

  private async getInternalMemoryWallRecord(wallId: string): Promise<InternalMemoryWallRecord> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data, error } = await sb
        .from('memory_walls')
        .select('*')
        .eq('id', wallId)
        .maybeSingle();
      if (error || !data) throw new Error('Memory Wall not found.');
      return data as InternalMemoryWallRecord;
    }
    const db = readLocalDb();
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (!wall) throw new Error('Memory Wall not found.');
    return wall;
  }

  async getMemoryWallDetail(
    wallId: string,
    viewerUser: UserProfile | null,
    hasInviteSession: boolean
  ): Promise<MemoryWallDetailResponse> {
    const wall = await this.getInternalMemoryWallRecord(wallId);
    let viewerRole: ResourceRole | null = null;
    let canEditContent = false;
    let canCustomizeTheme = false;

    if (viewerUser) {
      const perms = await this.getMemoryWallPermissions(wallId, viewerUser);
      viewerRole = perms.role;
      canEditContent = perms.canEditContent;
      canCustomizeTheme = perms.canCustomizeTheme;
    }

    const isPublic = wall.access_mode === 'public';
    const hasAccess = isPublic || Boolean(viewerRole) || hasInviteSession;

    if (!hasAccess) {
      const defaults = buildDefaultThemeConfig('elegant-christmas', '', null);
      return {
        requires_access: true,
        access_mode: wall.access_mode,
        access_reason: viewerUser ? 'unauthorized' : 'invite_required',
        wall: {
          id: '',
          owner_user_id: null,
          title: 'Private Memory Wall',
          description: '',
          theme_id: 'elegant-christmas',
          layout_style: 'masonry',
          background_type: 'theme',
          background_preset_id: defaults.background_preset_id,
          use_same_background_on_mobile: true,
          background_color: defaults.background_color,
          gradient_settings: defaults.gradient_settings,
          background_position: defaults.background_position,
          background_overlay: defaults.background_overlay,
          background_effects: defaults.background_effects,
          typography_settings: defaults.typography_settings,
          tile_settings: defaults.tile_settings,
          custom_design_settings: defaults.custom_design_settings,
          background_image_url: null,
          background_fallback_url: null,
          background_mobile_variant_url: null,
          mobile_background_image_url: null,
          mobile_background_fallback_url: null,
          has_desktop_image: false,
          has_mobile_image: false,
          access_mode: wall.access_mode,
          public_wall_enabled: wall.public_wall_enabled,
          is_archived: false,
          created_at: '',
          updated_at: '',
        },
        entries: [],
        resource_role: null,
        can_edit_content: false,
        can_upload_photos: false,
        can_customize_theme: false,
      };
    }

    const scope: 'admin' | 'public' = canEditContent ? 'admin' : 'public';
    const signedWall = await this.signMemoryWallRecord(wall, scope);

    const sb = getSupabaseAdminClient();
    let rawEntries: MemoryWallEntryRecord[] = [];
    if (sb) {
      const { data } = await sb
        .from('memory_wall_entries')
        .select('*')
        .eq('memory_wall_id', wall.id)
        .order('entry_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false });
      rawEntries = (data || []) as MemoryWallEntryRecord[];
    } else {
      const db = readLocalDb();
      rawEntries = (db.memoryWallEntries || [])
        .filter((e) => e.memory_wall_id === wall.id)
        .sort((a, b) => (b.entry_date || b.created_at).localeCompare(a.entry_date || a.created_at));
    }

    const signedEntries = await Promise.all(rawEntries.map((e) => this.signMemoryWallEntry(e, scope)));
    return {
      requires_access: false,
      access_mode: wall.access_mode,
      wall: signedWall,
      entries: signedEntries,
      resource_role: viewerRole || (hasInviteSession ? 'viewer' : null),
      can_edit_content: canEditContent,
      can_upload_photos: canEditContent,
      can_customize_theme: canCustomizeTheme,
    };
  }

  async updateMemoryWall(
    wallId: string,
    updates: {
      title?: string;
      description?: string;
      theme_id?: ThemeId;
      layout_style?: MemoryWallLayout;
      background_type?: CalendarThemeConfig['background_type'];
      background_preset_id?: string | null;
      use_same_background_on_mobile?: boolean;
      background_color?: string;
      gradient_settings?: Partial<CalendarThemeConfig['gradient_settings']>;
      background_position?: Partial<CalendarThemeConfig['background_position']>;
      background_overlay?: Partial<CalendarThemeConfig['background_overlay']>;
      background_effects?: Partial<CalendarThemeConfig['background_effects']>;
      typography_settings?: Partial<CalendarThemeConfig['typography_settings']>;
      tile_settings?: Partial<CalendarThemeConfig['tile_settings']>;
      custom_design_settings?: Partial<CalendarThemeConfig['custom_design_settings']>;
      access_mode?: AccessMode;
      public_wall_enabled?: boolean;
      is_archived?: boolean;
    },
    actorUserId?: string
  ): Promise<MemoryWallRecord> {
    const existing = await this.getInternalMemoryWallRecord(wallId);
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();

    if (sb) {
      const patch: Record<string, unknown> = {};
      if (updates.title !== undefined) patch.title = updates.title.trim();
      if (updates.description !== undefined) patch.description = updates.description;
      if (updates.theme_id !== undefined) patch.theme_id = getThemePreset(updates.theme_id).id;
      if (updates.layout_style !== undefined) patch.layout_style = updates.layout_style;
      if (updates.background_type !== undefined) patch.background_type = updates.background_type;
      if (updates.background_preset_id !== undefined) patch.background_preset_id = updates.background_preset_id;
      if (updates.use_same_background_on_mobile !== undefined) {
        patch.use_same_background_on_mobile = updates.use_same_background_on_mobile;
      }
      if (updates.background_color !== undefined) patch.background_color = updates.background_color;
      if (updates.gradient_settings !== undefined) {
        patch.gradient_settings = { ...existing.gradient_settings, ...updates.gradient_settings };
      }
      if (updates.background_position !== undefined) {
        patch.background_position = { ...existing.background_position, ...updates.background_position };
      }
      if (updates.background_overlay !== undefined) {
        patch.background_overlay = { ...existing.background_overlay, ...updates.background_overlay };
      }
      if (updates.background_effects !== undefined) {
        patch.background_effects = { ...existing.background_effects, ...updates.background_effects };
      }
      if (updates.typography_settings !== undefined) {
        patch.typography_settings = { ...existing.typography_settings, ...updates.typography_settings };
      }
      if (updates.tile_settings !== undefined) {
        patch.tile_settings = { ...existing.tile_settings, ...updates.tile_settings };
      }
      if (updates.custom_design_settings !== undefined) {
        patch.custom_design_settings = {
          ...existing.custom_design_settings,
          ...updates.custom_design_settings,
        };
      }
      if (updates.access_mode !== undefined) {
        patch.access_mode = updates.access_mode;
        patch.public_wall_enabled = updates.access_mode === 'public';
      }
      if (updates.public_wall_enabled !== undefined) {
        patch.public_wall_enabled = updates.public_wall_enabled;
      }
      if (updates.is_archived !== undefined) patch.is_archived = updates.is_archived;

      const { data: updated, error } = await sb
        .from('memory_walls')
        .update(patch)
        .eq('id', wallId)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to update Memory Wall');
      await this.logActivity(
        null,
        actorUserId || null,
        'memory_wall_updated',
        {
          title: updated.title,
        },
        wallId
      );
      return this.signMemoryWallRecord(updated as InternalMemoryWallRecord, 'admin');
    }

    const db = readLocalDb();
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (!wall) throw new Error('Memory Wall not found.');
    if (updates.title !== undefined) wall.title = updates.title.trim();
    if (updates.description !== undefined) wall.description = updates.description;
    if (updates.theme_id !== undefined) wall.theme_id = getThemePreset(updates.theme_id).id;
    if (updates.layout_style !== undefined) wall.layout_style = updates.layout_style;
    if (updates.background_type !== undefined) wall.background_type = updates.background_type;
    if (updates.background_preset_id !== undefined) wall.background_preset_id = updates.background_preset_id;
    if (updates.use_same_background_on_mobile !== undefined) {
      wall.use_same_background_on_mobile = updates.use_same_background_on_mobile;
    }
    if (updates.background_color !== undefined) wall.background_color = updates.background_color;
    if (updates.gradient_settings !== undefined) {
      wall.gradient_settings = { ...wall.gradient_settings, ...updates.gradient_settings };
    }
    if (updates.background_position !== undefined) {
      wall.background_position = { ...wall.background_position, ...updates.background_position };
    }
    if (updates.background_overlay !== undefined) {
      wall.background_overlay = { ...wall.background_overlay, ...updates.background_overlay };
    }
    if (updates.background_effects !== undefined) {
      wall.background_effects = { ...wall.background_effects, ...updates.background_effects };
    }
    if (updates.typography_settings !== undefined) {
      wall.typography_settings = { ...wall.typography_settings, ...updates.typography_settings };
    }
    if (updates.tile_settings !== undefined) {
      wall.tile_settings = { ...wall.tile_settings, ...updates.tile_settings };
    }
    if (updates.custom_design_settings !== undefined) {
      wall.custom_design_settings = {
        ...wall.custom_design_settings,
        ...updates.custom_design_settings,
      };
    }
    if (updates.access_mode !== undefined) {
      wall.access_mode = updates.access_mode;
      wall.public_wall_enabled = updates.access_mode === 'public';
    }
    if (updates.public_wall_enabled !== undefined) {
      wall.public_wall_enabled = updates.public_wall_enabled;
    }
    if (updates.is_archived !== undefined) wall.is_archived = updates.is_archived;
    wall.updated_at = now;
    writeLocalDb(db);
    return this.signMemoryWallRecord(wall, 'admin');
  }

  async deleteMemoryWall(wallId: string): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const wall = await this.getInternalMemoryWallRecord(wallId);
      const { data: entries } = await sb
        .from('memory_wall_entries')
        .select('storage_path, thumbnail_path')
        .eq('memory_wall_id', wallId);
      const paths: string[] = [];
      for (const e of (entries || []) as Array<{ storage_path: string | null; thumbnail_path: string | null }>) {
        if (e.storage_path) paths.push(e.storage_path);
        if (e.thumbnail_path) paths.push(e.thumbnail_path);
      }
      for (const p of [
        wall.background_image_path,
        wall.background_image_fallback_path,
        wall.background_image_mobile_variant_path,
        wall.mobile_background_image_path,
        wall.mobile_background_image_fallback_path,
      ]) {
        if (p) paths.push(p);
      }
      if (paths.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(paths).catch(() => {});
      }
      const { error } = await sb.from('memory_walls').delete().eq('id', wallId);
      if (error) throw new Error(error.message);
      return;
    }

    const db = readLocalDb();
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (!wall) throw new Error('Memory Wall not found.');

    for (const e of (db.memoryWallEntries || []).filter((x) => x.memory_wall_id === wallId)) {
      for (const p of [e.storage_path, e.thumbnail_path]) {
        if (p) {
          try {
            const abs = resolveSafeUploadPath(p);
            if (fs.existsSync(abs)) fs.unlinkSync(abs);
          } catch {
            // ignore
          }
        }
      }
    }
    db.memoryWalls = (db.memoryWalls || []).filter((w) => w.id !== wallId);
    db.memoryWallEntries = (db.memoryWallEntries || []).filter((e) => e.memory_wall_id !== wallId);
    db.memoryWallMembers = (db.memoryWallMembers || []).filter((m) => m.memory_wall_id !== wallId);
    db.familyInvitations = (db.familyInvitations || []).filter((i) => i.memory_wall_id !== wallId);
    db.activityLogs = (db.activityLogs || []).filter((a) => a.memory_wall_id !== wallId);
    writeLocalDb(db);
  }

  async transferMemoryWallOwnership(
    wallId: string,
    targetIdentifier: string,
    actorUser: UserProfile
  ): Promise<MemoryWallRecord> {
    const rawTarget = targetIdentifier.trim();
    const cleanTarget = rawTarget.toLowerCase();
    if (!cleanTarget) throw new Error('Target user email or ID is required.');
    const sb = getSupabaseAdminClient();

    if (sb) {
      const wall = await this.getInternalMemoryWallRecord(wallId);
      const profileQuery = isUuidString(rawTarget)
        ? sb.from('profiles').select('id, email, full_name').eq('id', rawTarget).limit(1).maybeSingle()
        : sb.from('profiles').select('id, email, full_name').ilike('email', cleanTarget).limit(1).maybeSingle();
      const { data: targetProfile } = await profileQuery;
      if (!targetProfile) {
        throw new Error('Recipient account not found. They must have a registered account first.');
      }
      const prevOwnerId = wall.owner_user_id;
      const { data: updated, error } = await sb
        .from('memory_walls')
        .update({ owner_user_id: targetProfile.id })
        .eq('id', wallId)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to transfer ownership');

      await sb
        .from('memory_wall_members')
        .delete()
        .eq('memory_wall_id', wallId)
        .eq('user_id', targetProfile.id);

      if (prevOwnerId && prevOwnerId !== targetProfile.id && isUuidString(prevOwnerId)) {
        const { data: existingPrevMember } = await sb
          .from('memory_wall_members')
          .select('id')
          .eq('memory_wall_id', wallId)
          .eq('user_id', prevOwnerId)
          .maybeSingle();

        const prevOwnerFields = {
          memory_wall_id: wallId,
          user_id: prevOwnerId,
          member_name: actorUser.full_name || actorUser.email,
          member_email: actorUser.email,
          resource_role: 'editor',
          can_upload_photos: true,
          can_customize_theme: true,
          access_status: 'active',
          revoked_at: null,
        };

        if (existingPrevMember?.id) {
          await sb.from('memory_wall_members').update(prevOwnerFields).eq('id', existingPrevMember.id);
        } else {
          await sb.from('memory_wall_members').insert(prevOwnerFields);
        }
      }
      await this.logActivity(null, actorUser.id, 'memory_wall_ownership_transferred', {
        newOwnerId: targetProfile.id,
        newOwnerEmail: targetProfile.email,
      }, wallId);
      return this.signMemoryWallRecord(updated as InternalMemoryWallRecord, 'admin');
    }

    const db = readLocalDb();
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (!wall) throw new Error('Memory Wall not found.');
    const targetUser = (db.users || []).find(
      (u) => u.id === targetIdentifier.trim() || u.email.toLowerCase() === cleanTarget
    );
    if (!targetUser) {
      throw new Error('Recipient account not found. They must have a registered account first.');
    }

    const prevOwnerId = wall.owner_user_id;
    wall.owner_user_id = targetUser.id;
    wall.updated_at = new Date().toISOString();

    if (prevOwnerId && prevOwnerId !== targetUser.id) {
      const exists = (db.memoryWallMembers || []).some(
        (m) => m.memory_wall_id === wallId && m.user_id === prevOwnerId && !m.revoked_at
      );
      if (!exists) {
        db.memoryWallMembers = [
          ...(db.memoryWallMembers || []),
          {
            id: crypto.randomUUID(),
            memory_wall_id: wallId,
            user_id: prevOwnerId,
            invitation_id: null,
            member_name: actorUser.full_name || actorUser.email,
            member_email: actorUser.email,
            resource_role: 'editor',
            can_upload_photos: true,
            can_customize_theme: true,
            access_status: 'active',
            last_access_at: new Date().toISOString(),
            revoked_at: null,
            created_at: new Date().toISOString(),
          },
        ];
      }
    }
    db.memoryWallMembers = (db.memoryWallMembers || []).filter(
      (m) => !(m.memory_wall_id === wallId && m.user_id === targetUser.id)
    );
    writeLocalDb(db);
    return this.signMemoryWallRecord(wall, 'admin');
  }

  async uploadMemoryWallBackground(
    wallId: string,
    device: 'desktop' | 'mobile',
    rawBuffer: Buffer,
    actorUserId?: string
  ): Promise<MemoryWallRecord> {
    const wall = await this.getInternalMemoryWallRecord(wallId);
    const { webpBuffer, fallbackBuffer, mobileVariantBuffer } =
      await processBackgroundImageBuffers(rawBuffer, device);
    const uniqueSuffix = crypto.randomBytes(6).toString('hex');
    const stamp = Date.now();
    const prefix = `memory-walls/${wall.owner_user_id}/bg-${wall.id}/${device}-${stamp}-${uniqueSuffix}`;
    const webpPath = `${prefix}.webp`;
    const fallbackPath = `${prefix}.jpg`;
    const mobileVariantPath = mobileVariantBuffer ? `${prefix}-mobile.webp` : null;

    const oldPaths =
      device === 'desktop'
        ? [
            wall.background_image_path,
            wall.background_image_fallback_path,
            wall.background_image_mobile_variant_path,
          ].filter(Boolean)
        : [wall.mobile_background_image_path, wall.mobile_background_image_fallback_path].filter(Boolean);

    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      await ensurePrivateStorageBucket(sb, bucket);
      const { error: u1 } = await sb.storage
        .from(bucket)
        .upload(webpPath, webpBuffer, { contentType: 'image/webp', upsert: false });
      if (u1) throw new Error(u1.message);
      const { error: u2 } = await sb.storage
        .from(bucket)
        .upload(fallbackPath, fallbackBuffer, { contentType: 'image/jpeg', upsert: false });
      if (u2) throw new Error(u2.message);
      if (mobileVariantPath && mobileVariantBuffer) {
        await sb.storage
          .from(bucket)
          .upload(mobileVariantPath, mobileVariantBuffer, { contentType: 'image/webp', upsert: false });
      }
      if (oldPaths.length > 0) {
        await sb.storage.from(bucket).remove(oldPaths as string[]).catch(() => {});
      }

      const patch =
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
      const { data: updated, error } = await sb
        .from('memory_walls')
        .update(patch)
        .eq('id', wall.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to update wall background');
      await this.logActivity(null, actorUserId || null, 'memory_wall_background_uploaded', { device }, wall.id);
      return this.signMemoryWallRecord(updated as InternalMemoryWallRecord, 'admin');
    }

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
          // ignore
        }
      }
    }
    const db = readLocalDb();
    const target = (db.memoryWalls || []).find((w) => w.id === wall.id);
    if (!target) throw new Error('Memory Wall not found.');
    target.background_type = 'image';
    if (device === 'desktop') {
      target.background_image_path = webpPath;
      target.background_image_fallback_path = fallbackPath;
      target.background_image_mobile_variant_path = mobileVariantPath;
    } else {
      target.mobile_background_image_path = webpPath;
      target.mobile_background_image_fallback_path = fallbackPath;
      target.use_same_background_on_mobile = false;
    }
    target.updated_at = new Date().toISOString();
    writeLocalDb(db);
    return this.signMemoryWallRecord(target, 'admin');
  }

  async deleteMemoryWallBackground(
    wallId: string,
    device: 'desktop' | 'mobile'
  ): Promise<MemoryWallRecord> {
    const wall = await this.getInternalMemoryWallRecord(wallId);
    const oldPaths =
      device === 'desktop'
        ? [
            wall.background_image_path,
            wall.background_image_fallback_path,
            wall.background_image_mobile_variant_path,
          ].filter(Boolean)
        : [wall.mobile_background_image_path, wall.mobile_background_image_fallback_path].filter(Boolean);

    const sb = getSupabaseAdminClient();
    if (sb) {
      if (oldPaths.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(oldPaths as string[]).catch(() => {});
      }
      const patch =
        device === 'desktop'
          ? {
              background_image_path: null,
              background_image_fallback_path: null,
              background_image_mobile_variant_path: null,
              background_type: wall.background_type === 'image' ? 'theme' : wall.background_type,
            }
          : {
              mobile_background_image_path: null,
              mobile_background_image_fallback_path: null,
              use_same_background_on_mobile: true,
            };
      const { data: updated, error } = await sb
        .from('memory_walls')
        .update(patch)
        .eq('id', wall.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to delete background');
      return this.signMemoryWallRecord(updated as InternalMemoryWallRecord, 'admin');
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
    const target = (db.memoryWalls || []).find((w) => w.id === wall.id);
    if (!target) throw new Error('Memory Wall not found.');
    if (device === 'desktop') {
      target.background_image_path = null;
      target.background_image_fallback_path = null;
      target.background_image_mobile_variant_path = null;
      if (target.background_type === 'image') target.background_type = 'theme';
    } else {
      target.mobile_background_image_path = null;
      target.mobile_background_image_fallback_path = null;
      target.use_same_background_on_mobile = true;
    }
    target.updated_at = new Date().toISOString();
    writeLocalDb(db);
    return this.signMemoryWallRecord(target, 'admin');
  }

  async getMemoryWallBgFilePath(
    wallId: string,
    variant: BackgroundMediaVariant
  ): Promise<string | null> {
    const wall = await this.getInternalMemoryWallRecord(wallId);
    switch (variant) {
      case 'desktop-webp':
        return wall.background_image_path;
      case 'desktop-fallback':
        return wall.background_image_fallback_path;
      case 'desktop-mobile':
        return wall.background_image_mobile_variant_path || wall.background_image_path;
      case 'mobile-webp':
        return wall.mobile_background_image_path;
      case 'mobile-fallback':
        return wall.mobile_background_image_fallback_path;
      default:
        return null;
    }
  }

  async createMemoryWallEntry(
    wallId: string,
    rawBuffer: Buffer | null,
    metadata: {
      title?: string;
      caption?: string;
      description?: string;
      entry_date?: string | null;
    },
    actorUser: UserProfile
  ): Promise<MemoryWallEntryRecord> {
    const wall = await this.getInternalMemoryWallRecord(wallId);
    const now = new Date().toISOString();
    const authorId = actorUser.id !== 'env-admin' ? actorUser.id : null;
    const authorName = actorUser.full_name?.trim() || actorUser.email;

    let fullStoragePath: string | null = null;
    let thumbStoragePath: string | null = null;
    let fileHash: string | null = null;

    if (rawBuffer) {
      const processed = await processImageBuffers(rawBuffer);
      fileHash = processed.fileHash;
      const uniqueSuffix = crypto.randomBytes(6).toString('hex');
      const stamp = Date.now();
      fullStoragePath = `memory-walls/${wall.owner_user_id}/${wall.id}/${stamp}-${uniqueSuffix}-full.${processed.fullExt}`;
      thumbStoragePath = `memory-walls/${wall.owner_user_id}/${wall.id}/${stamp}-${uniqueSuffix}-thumb.${processed.thumbExt}`;

      const sb = getSupabaseAdminClient();
      if (sb) {
        const bucket = getStorageBucketName();
        await ensurePrivateStorageBucket(sb, bucket);
        const { error: u1 } = await sb.storage
          .from(bucket)
          .upload(fullStoragePath, processed.fullBuffer, { contentType: processed.fullMime, upsert: false });
        if (u1) throw new Error(u1.message);
        const { error: u2 } = await sb.storage
          .from(bucket)
          .upload(thumbStoragePath, processed.thumbBuffer, { contentType: processed.thumbMime, upsert: false });
        if (u2) throw new Error(u2.message);
      } else {
        const fullAbs = resolveSafeUploadPath(fullStoragePath);
        const thumbAbs = resolveSafeUploadPath(thumbStoragePath);
        fs.mkdirSync(path.dirname(fullAbs), { recursive: true });
        fs.writeFileSync(fullAbs, processed.fullBuffer);
        fs.writeFileSync(thumbAbs, processed.thumbBuffer);
      }
    }

    const sb = getSupabaseAdminClient();
    const resolvedEntryDate = metadata.entry_date?.trim() || now.slice(0, 10);
    if (sb) {
      const { data: inserted, error } = await sb
        .from('memory_wall_entries')
        .insert({
          memory_wall_id: wall.id,
          author_user_id: authorId,
          storage_path: fullStoragePath,
          thumbnail_path: thumbStoragePath,
          file_hash: fileHash,
          title: (metadata.title || '').trim(),
          caption: (metadata.caption || '').trim(),
          description: (metadata.description || '').trim(),
          entry_date: resolvedEntryDate,
          sort_order: 0,
        })
        .select('*')
        .single();
      if (error || !inserted) throw new Error(error?.message || 'Failed to add memory entry');
      await sb.from('memory_walls').update({ updated_at: now }).eq('id', wall.id);
      await this.logActivity(null, authorId, 'memory_wall_entry_created', {
        title: inserted.title,
      }, wall.id);
      return this.signMemoryWallEntry(inserted as MemoryWallEntryRecord, 'admin');
    }

    const db = readLocalDb();
    const entry: MemoryWallEntryRecord = {
      id: crypto.randomUUID(),
      memory_wall_id: wall.id,
      author_user_id: authorId,
      author_name: authorName,
      storage_path: fullStoragePath,
      thumbnail_path: thumbStoragePath,
      file_hash: fileHash,
      photo_url: null,
      thumbnail_url: null,
      title: (metadata.title || '').trim(),
      caption: (metadata.caption || '').trim(),
      description: (metadata.description || '').trim(),
      entry_date: resolvedEntryDate,
      sort_order: 0,
      created_at: now,
      updated_at: now,
    };
    db.memoryWallEntries = [entry, ...(db.memoryWallEntries || [])];
    const targetWall = (db.memoryWalls || []).find((w) => w.id === wall.id);
    if (targetWall) targetWall.updated_at = now;
    writeLocalDb(db);
    return this.signMemoryWallEntry(entry, 'admin');
  }

  async getMemoryWallEntryById(wallId: string, entryId: string): Promise<MemoryWallEntryRecord | null> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data } = await sb
        .from('memory_wall_entries')
        .select('*')
        .eq('memory_wall_id', wallId)
        .eq('id', entryId)
        .maybeSingle();
      return (data as MemoryWallEntryRecord) || null;
    }
    const db = readLocalDb();
    return (
      (db.memoryWallEntries || []).find(
        (e) => e.memory_wall_id === wallId && e.id === entryId
      ) || null
    );
  }

  async updateMemoryWallEntry(
    wallId: string,
    entryId: string,
    updates: {
      title?: string;
      caption?: string;
      description?: string;
      entry_date?: string | null;
    },
    actorUserId?: string
  ): Promise<MemoryWallEntryRecord> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const patch: Record<string, unknown> = {};
      if (updates.title !== undefined) patch.title = updates.title;
      if (updates.caption !== undefined) patch.caption = updates.caption;
      if (updates.description !== undefined) patch.description = updates.description;
      if (updates.entry_date) patch.entry_date = updates.entry_date;
      const { data: updated, error } = await sb
        .from('memory_wall_entries')
        .update(patch)
        .eq('memory_wall_id', wallId)
        .eq('id', entryId)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Memory entry not found');
      await sb.from('memory_walls').update({ updated_at: now }).eq('id', wallId);
      await this.logActivity(null, actorUserId || null, 'memory_wall_entry_updated', { entryId }, wallId);
      return this.signMemoryWallEntry(updated as MemoryWallEntryRecord, 'admin');
    }

    const db = readLocalDb();
    const entry = (db.memoryWallEntries || []).find(
      (e) => e.memory_wall_id === wallId && e.id === entryId
    );
    if (!entry) throw new Error('Memory entry not found');
    if (updates.title !== undefined) entry.title = updates.title;
    if (updates.caption !== undefined) entry.caption = updates.caption;
    if (updates.description !== undefined) entry.description = updates.description;
    if (updates.entry_date) entry.entry_date = updates.entry_date;
    entry.updated_at = now;
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (wall) wall.updated_at = now;
    writeLocalDb(db);
    return this.signMemoryWallEntry(entry, 'admin');
  }

  async deleteMemoryWallEntry(
    wallId: string,
    entryId: string,
    actorUserId?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: entry } = await sb
        .from('memory_wall_entries')
        .select('storage_path, thumbnail_path')
        .eq('memory_wall_id', wallId)
        .eq('id', entryId)
        .maybeSingle();
      if (!entry) throw new Error('Memory entry not found');
      const paths = [entry.storage_path, entry.thumbnail_path].filter(Boolean) as string[];
      if (paths.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(paths).catch(() => {});
      }
      await sb.from('memory_wall_entries').delete().eq('id', entryId).eq('memory_wall_id', wallId);
      await sb.from('memory_walls').update({ updated_at: now }).eq('id', wallId);
      await this.logActivity(null, actorUserId || null, 'memory_wall_entry_deleted', { entryId }, wallId);
      return;
    }

    const db = readLocalDb();
    const entry = (db.memoryWallEntries || []).find(
      (e) => e.memory_wall_id === wallId && e.id === entryId
    );
    if (!entry) throw new Error('Memory entry not found');
    for (const p of [entry.storage_path, entry.thumbnail_path]) {
      if (p) {
        try {
          const abs = resolveSafeUploadPath(p);
          if (fs.existsSync(abs)) fs.unlinkSync(abs);
        } catch {
          // ignore
        }
      }
    }
    db.memoryWallEntries = (db.memoryWallEntries || []).filter((e) => e.id !== entryId);
    const wall = (db.memoryWalls || []).find((w) => w.id === wallId);
    if (wall) wall.updated_at = now;
    writeLocalDb(db);
  }

  async listMemoryWallMembers(wallId: string): Promise<MemoryWallMemberRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const [{ data: members, error }, { data: invs }] = await Promise.all([
        sb
          .from('memory_wall_members')
          .select('*')
          .eq('memory_wall_id', wallId)
          .order('created_at', { ascending: false }),
        sb
          .from('family_invitations')
          .select('id, token_prefix, status, revoked_at, expires_at, use_count, max_uses')
          .eq('memory_wall_id', wallId),
      ]);
      if (error) throw new Error(error.message);

      const userIds = Array.from(
        new Set(
          ((members || []) as MemoryWallMemberRecord[])
            .map((m) => m.user_id)
            .filter((uid): uid is string => Boolean(uid))
        )
      );
      let profileNameMap = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: profiles } = await sb.from('profiles').select('id, full_name').in('id', userIds);
        profileNameMap = new Map(
          ((profiles || []) as Array<{ id: string; full_name: string }>).map((p) => [p.id, p.full_name || ''])
        );
      }

      const invMap = new Map((invs || []).map((i) => [i.id, i]));
      return ((members || []) as MemoryWallMemberRecord[]).map((m) => {
        const inv = m.invitation_id ? invMap.get(m.invitation_id) : null;
        return {
          ...m,
          account_name: m.user_id ? profileNameMap.get(m.user_id) || null : null,
          invitation_prefix: inv?.token_prefix || null,
          invitation_status: inv ? computeEffectiveInvitationStatus(inv) : null,
        };
      });
    }

    const db = readLocalDb();
    const invMap = new Map((db.familyInvitations || []).map((i) => [i.id, i]));
    const userMap = new Map((db.users || []).map((u) => [u.id, u.full_name]));
    return [...(db.memoryWallMembers || [])]
      .filter((m) => m.memory_wall_id === wallId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((m) => {
        const inv = m.invitation_id ? invMap.get(m.invitation_id) : null;
        return {
          ...m,
          account_name: m.user_id ? userMap.get(m.user_id) || null : null,
          invitation_prefix: inv?.token_prefix || null,
          invitation_status: inv ? computeEffectiveInvitationStatus(inv) : null,
        };
      });
  }

  async updateMemoryWallMemberPermissions(
    wallId: string,
    memberId: string,
    updates: {
      resource_role?: 'editor' | 'viewer';
      can_upload_photos?: boolean;
      can_customize_theme?: boolean;
    },
    actorUserId?: string
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: member } = await sb
        .from('memory_wall_members')
        .select('id, member_name, resource_role')
        .eq('id', memberId)
        .eq('memory_wall_id', wallId)
        .maybeSingle();
      if (!member) throw new Error('Member not found');
      if (member.resource_role === 'owner') {
        throw new Error('Cannot downgrade the Memory Wall owner.');
      }

      const patch: Record<string, unknown> = {};
      if (updates.resource_role !== undefined) {
        patch.resource_role = updates.resource_role;
        patch.can_upload_photos = updates.resource_role === 'editor';
        if (updates.resource_role === 'viewer') patch.can_customize_theme = false;
      }
      if (updates.can_upload_photos !== undefined && updates.resource_role !== 'viewer') {
        patch.can_upload_photos = Boolean(updates.can_upload_photos);
      }
      if (updates.can_customize_theme !== undefined && updates.resource_role !== 'viewer') {
        patch.can_customize_theme = Boolean(updates.can_customize_theme);
      }

      const { error } = await sb.from('memory_wall_members').update(patch).eq('id', memberId);
      if (error) throw new Error(error.message);
      await this.logActivity(null, actorUserId || null, 'memory_wall_member_updated', { memberId, ...patch }, wallId);
      return;
    }

    const db = readLocalDb();
    const member = (db.memoryWallMembers || []).find(
      (m) => m.id === memberId && m.memory_wall_id === wallId
    );
    if (!member) throw new Error('Member not found');
    if (member.resource_role === 'owner') {
      throw new Error('Cannot downgrade the Memory Wall owner.');
    }
    if (updates.resource_role !== undefined) {
      member.resource_role = updates.resource_role;
      member.can_upload_photos = updates.resource_role === 'editor';
      if (updates.resource_role === 'viewer') member.can_customize_theme = false;
    }
    if (updates.can_upload_photos !== undefined && member.resource_role !== 'viewer') {
      member.can_upload_photos = Boolean(updates.can_upload_photos);
    }
    if (updates.can_customize_theme !== undefined && member.resource_role !== 'viewer') {
      member.can_customize_theme = Boolean(updates.can_customize_theme);
    }
    writeLocalDb(db);
  }

  async revokeMemoryWallMemberAccess(
    wallId: string,
    memberId: string,
    actorUserId?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: mem } = await sb
        .from('memory_wall_members')
        .select('id, invitation_id, resource_role')
        .eq('id', memberId)
        .eq('memory_wall_id', wallId)
        .maybeSingle();
      if (!mem) throw new Error('Member not found');
      if (mem.resource_role === 'owner') {
        throw new Error('Cannot revoke the Memory Wall owner.');
      }
      await sb
        .from('memory_wall_members')
        .update({ access_status: 'revoked', revoked_at: now })
        .eq('id', memberId);
      if (mem.invitation_id) {
        await sb
          .from('family_invitations')
          .update({ status: 'revoked', revoked_at: now })
          .eq('id', mem.invitation_id);
      }
      await this.logActivity(null, actorUserId || null, 'memory_wall_member_revoked', { memberId }, wallId);
      return;
    }

    const db = readLocalDb();
    const mem = (db.memoryWallMembers || []).find(
      (m) => m.id === memberId && m.memory_wall_id === wallId
    );
    if (!mem) throw new Error('Member not found');
    if (mem.resource_role === 'owner') {
      throw new Error('Cannot revoke the Memory Wall owner.');
    }
    mem.access_status = 'revoked';
    mem.revoked_at = now;
    if (mem.invitation_id) {
      const inv = (db.familyInvitations || []).find((i) => i.id === mem.invitation_id);
      if (inv) {
        inv.status = 'revoked';
        inv.revoked_at = now;
      }
    }
    writeLocalDb(db);
  }

  async removeMemoryWallMember(wallId: string, memberId: string, actorUserId?: string): Promise<void> {
    await this.revokeMemoryWallMemberAccess(wallId, memberId, actorUserId);
    const sb = getSupabaseAdminClient();
    if (sb) {
      await sb.from('memory_wall_members').delete().eq('id', memberId).eq('memory_wall_id', wallId);
      return;
    }
    const db = readLocalDb();
    db.memoryWallMembers = (db.memoryWallMembers || []).filter((m) => m.id !== memberId);
    writeLocalDb(db);
  }
}

export const repository = new CalendarRepository();

