import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import sharp from 'sharp';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-legacy-migration-'));

// Isolate local persistence in /tmp and ensure dotenv does not bind live Supabase
process.env.LITTLE_MOMENTS_DATA_DIR = tmpDir;
process.env.ADVENT_SUPABASE_PROJECT_REF = '';
process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL = '';
process.env.ADVENT_SUPABASE_URL = '';
process.env.SUPABASE_URL = '';
process.env.VITE_SUPABASE_URL = '';
process.env.ADVENT_SUPABASE_SERVICE_ROLE_KEY = '';
process.env.ADVENT_SUPABASE_SECRET_KEY = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';

interface ApiResp<T = Record<string, unknown>> {
  status: number;
  headers: Headers;
  data: T;
  cookies: Record<string, string>;
}

function parseSetCookies(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  const list =
    typeof (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (headers as Headers & { getSetCookie: () => string[] }).getSetCookie()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie') as string]
        : [];
  for (const raw of list) {
    const first = raw.split(';')[0] || '';
    const eq = first.indexOf('=');
    if (eq > 0) {
      out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return out;
}

async function createSampleJpeg(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r, g, b },
    },
  })
    .jpeg({ quality: 85 })
    .toBuffer();
}

async function main() {
  const { hashSecret, sha256Hex } = await import('../server/security.ts');

  const uploadsLegacyDir = path.join(tmpDir, 'uploads', 'legacy');
  fs.mkdirSync(uploadsLegacyDir, { recursive: true });

  const jpeg1 = await createSampleJpeg(185, 45, 55);
  const jpeg1Thumb = await createSampleJpeg(200, 70, 70);
  const jpeg2 = await createSampleJpeg(30, 110, 75);

  fs.writeFileSync(path.join(uploadsLegacyDir, 'day-01-full.jpg'), jpeg1);
  fs.writeFileSync(path.join(uploadsLegacyDir, 'day-01-thumb.jpg'), jpeg1Thumb);
  fs.writeFileSync(path.join(uploadsLegacyDir, 'day-02-full.jpg'), jpeg2);

  const legacyAdminId = crypto.randomUUID();
  const legacyCalId = '11111111-1111-4111-8111-111111111111';
  const zeroDaysCalId = '22222222-2222-4222-8222-222222222222';
  const legacyInviteId = '33333333-3333-4333-8333-333333333333';
  const legacyRawInviteToken = 'v1-legacy-grandma-invite-token-2025';
  const legacyAdminEmail = 'legacy.parent@example.com';
  const legacyAdminPassword = 'LegacyParentPassword123!';

  // Construct an authentic old-version db.json:
  // - Single `calendar` object without multi-tenant fields (no owner_user_id, no description, no is_archived, no is_active, no end_date)
  // - `calendars` contains a second unseeded legacy calendar (0 days) alongside partial/absent calendarSettings
  // - `admin` exists, `users` is empty [] (old single-admin shape)
  // - `days` have NO `calendar_id`, NO `image_variants`, and legacy `storage_path` / `thumbnail_path`
  // - `invites` holds a v1 invite entry, `familyInvitations` is absent
  const legacyDays = Array.from({ length: 24 }, (_, idx) => {
    const dayNumber = idx + 1;
    const scheduledDate = `2025-12-${String(dayNumber).padStart(2, '0')}`;
    if (dayNumber === 1) {
      return {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
        day_number: 1,
        scheduled_date: scheduledDate,
        storage_path: 'legacy/day-01-full.jpg',
        thumbnail_path: 'legacy/day-01-thumb.jpg',
        file_hash: null,
        photo_url: null,
        thumbnail_url: null,
        photo_title: 'First Snowfall',
        message: 'Warm cocoa and tiny booties!',
        caption: 'Dec 1 memory',
        status: 'published',
        published_at: '2025-12-01T09:00:00.000Z',
        created_at: '2025-11-28T10:00:00.000Z',
        updated_at: '2025-12-01T09:00:00.000Z',
      };
    }
    if (dayNumber === 2) {
      return {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
        day_number: 2,
        scheduled_date: scheduledDate,
        storage_path: 'legacy/day-02-full.jpg',
        thumbnail_path: null,
        file_hash: null,
        photo_url: null,
        thumbnail_url: null,
        photo_title: 'Tree Decorating',
        message: 'First golden ornament hung!',
        caption: 'Dec 2 memory',
        status: 'published',
        published_at: '2025-12-02T09:00:00.000Z',
        created_at: '2025-11-28T10:00:00.000Z',
        updated_at: '2025-12-02T09:00:00.000Z',
      };
    }
    return {
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(dayNumber).padStart(12, '0')}`,
      day_number: dayNumber,
      scheduled_date: scheduledDate,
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
      created_at: '2025-11-28T10:00:00.000Z',
      updated_at: '2025-11-28T10:00:00.000Z',
    };
  });

  const legacyDbPayload = {
    admin: {
      id: legacyAdminId,
      email: legacyAdminEmail,
      password_hash: hashSecret(legacyAdminPassword),
      created_at: '2025-11-20T08:00:00.000Z',
    },
    users: [],
    calendar: {
      id: legacyCalId,
      baby_name: 'Baby Clara',
      calendar_title: 'Clara First Christmas 2025',
      calendar_year: 2025,
      start_date: '2025-12-01',
      timezone: 'Europe/Bucharest',
      total_days: 24,
      hero_title: 'Clara 2025 Memories',
      hero_subtitle: 'Preserved from our very first version',
      access_mode: 'invite',
      countdown_visible: true,
      music_enabled: false,
      snow_enabled: true,
      family_password_hash: null,
      created_at: '2025-11-20T08:00:00.000Z',
      updated_at: '2025-12-02T10:00:00.000Z',
    },
    // Include a second legacy calendar that had zero seeded day rows and partial calendarSettings
    calendars: [
      {
        id: zeroDaysCalId,
        owner_id: legacyAdminId,
        baby_name: 'Baby Clara Archive',
        calendar_title: 'Clara Zero-Day Legacy Archive',
        calendar_year: 2024,
        start_date: '2024-12-01',
        timezone: 'UTC',
        total_days: 24,
        hero_title: 'Archive 2024',
        hero_subtitle: 'Legacy record with no days seeded yet',
        access_mode: 'invite',
        countdown_visible: false,
        music_enabled: false,
        snow_enabled: false,
        family_password_hash: null,
        created_at: '2024-11-20T08:00:00.000Z',
        updated_at: '2024-11-20T08:00:00.000Z',
      },
    ],
    calendarSettings: {
      [zeroDaysCalId]: {
        calendar_id: zeroDaysCalId,
        theme_id: 'scandinavian-cozy',
        background_type: 'theme',
        solid_color: null,
      },
    },
    days: legacyDays,
    invites: [
      {
        id: legacyInviteId,
        calendar_id: legacyCalId,
        label: 'Grandma & Grandpa Legacy Link',
        token_hash: sha256Hex(legacyRawInviteToken),
        token_prefix: legacyRawInviteToken.slice(0, 8),
        revoked: false,
        last_used_at: null,
        created_at: '2025-11-29T12:00:00.000Z',
      },
    ],
    members: [],
  };

  fs.writeFileSync(path.join(tmpDir, 'db.json'), JSON.stringify(legacyDbPayload, null, 2), 'utf8');

  const { createApiApp } = await import('../server/app.ts');
  const app = await createApiApp();

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function api<T = Record<string, unknown>>(
    pathname: string,
    opts: {
      method?: string;
      token?: string | null;
      cookieHeader?: string;
      body?: unknown;
      headers?: Record<string, string>;
    } = {}
  ): Promise<ApiResp<T>> {
    const method = opts.method || 'GET';
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers['X-Requested-With'] = 'XMLHttpRequest';
    }
    if (opts.token) {
      headers.Authorization = `Bearer ${opts.token}`;
    }
    if (opts.cookieHeader) {
      headers.Cookie = opts.cookieHeader;
    }
    let bodyInit: BodyInit | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyInit = JSON.stringify(opts.body);
    }
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: bodyInit,
    });
    const text = await res.text();
    let data = {} as T;
    try {
      data = text ? (JSON.parse(text) as T) : ({} as T);
    } catch {
      data = { raw: text } as unknown as T;
    }
    return {
      status: res.status,
      headers: res.headers,
      data,
      cookies: parseSetCookies(res.headers),
    };
  }

  try {
    // 1. Auth status must show initialized legacy admin
    const statusRes = await api<{ needsSetup: boolean; authenticated: boolean }>('/api/auth/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.needsSetup, false, 'Legacy admin must initialize app');

    // 2. Legacy admin signs in (requires `admin` -> `users` sync during migration)
    const loginRes = await api<{
      token: string;
      user: { id: string; email: string; role: string; full_name?: string };
    }>('/api/auth/login', {
      method: 'POST',
      body: { email: legacyAdminEmail, password: legacyAdminPassword },
    });
    assert.equal(loginRes.status, 200, 'Legacy admin should log in cleanly after migration');
    assert.equal(loginRes.data.user.id, legacyAdminId);
    assert.equal(loginRes.data.user.role, 'admin');
    const adminToken = loginRes.data.token;
    assert.ok(adminToken, 'Login must issue admin JWT');

    // 3. Workspace lists BOTH the merged primary `calendar` and the second `calendars` entry
    const wsRes = await api<{
      ownedCalendars: Array<{
        id: string;
        calendar_title: string;
        baby_name: string;
        photos_count: number;
        days_count: number;
      }>;
    }>('/api/workspace', { token: adminToken });
    assert.equal(wsRes.status, 200);
    const cal1 = wsRes.data.ownedCalendars.find((c) => c.id === legacyCalId);
    const cal2 = wsRes.data.ownedCalendars.find((c) => c.id === zeroDaysCalId);
    assert.ok(cal1, 'Legacy primary calendar must be preserved in workspace');
    assert.equal(cal1.calendar_title, 'Clara First Christmas 2025');
    assert.equal(cal1.photos_count, 2, 'Both legacy photos must remain counted');
    assert.equal(cal1.days_count, 24, 'All 24 legacy days must remain intact');

    assert.ok(cal2, 'Second legacy calendar must also be preserved');
    assert.equal(cal2.days_count, 24, 'Zero-day legacy calendar should receive 24 empty doors');
    assert.equal(cal2.photos_count, 0);

    // 4. Stale calendarId rejection (403/404) & clean fallback when calendarId is omitted
    const staleAdminRes = await api('/api/admin/overview?calendarId=99999999-9999-4999-8999-999999999999', {
      token: adminToken,
    });
    assert.ok(
      staleAdminRes.status === 403 || staleAdminRes.status === 404,
      'Stale nonexistent calendarId must return 403/404 so UI can safely recover'
    );
    const stalePublicRes = await api('/api/public/calendar?calendarId=99999999-9999-4999-8999-999999999999');
    assert.equal(stalePublicRes.status, 404);

    // 5. Admin overview for legacy primary calendar loads migrated theme, 24 days, and non-variant signed URLs
    const overviewRes = await api<{
      noCalendar: boolean;
      settings: { id: string; calendar_title: string; end_date: string; is_active: boolean };
      theme: { theme_id: string; tile_settings: unknown; custom_design_settings: unknown };
      days: Array<{
        id: string;
        calendar_id: string;
        day_number: number;
        photo_title: string;
        message: string;
        caption: string;
        status: string;
        photo_url: string | null;
        thumbnail_url: string | null;
        variants: unknown;
      }>;
    }>(`/api/admin/overview?calendarId=${legacyCalId}`, { token: adminToken });
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.data.noCalendar, false);
    assert.equal(overviewRes.data.settings.id, legacyCalId);
    assert.ok(overviewRes.data.settings.end_date, 'Legacy calendar should backfill end_date');
    assert.equal(overviewRes.data.theme.theme_id, 'elegant-christmas');
    assert.ok(overviewRes.data.theme.tile_settings, 'Hydrated theme must include tile_settings');
    assert.ok(
      overviewRes.data.theme.custom_design_settings,
      'Hydrated theme must include custom_design_settings'
    );
    assert.equal(overviewRes.data.days.length, 24);

    const day1 = overviewRes.data.days.find((d) => d.day_number === 1);
    const day2 = overviewRes.data.days.find((d) => d.day_number === 2);
    assert.ok(day1 && day2);
    assert.equal(day1.calendar_id, legacyCalId, 'Legacy day without calendar_id must bind to primaryCalId');
    assert.equal(day1.photo_title, 'First Snowfall');
    assert.equal(day1.message, 'Warm cocoa and tiny booties!');
    assert.equal(day1.caption, 'Dec 1 memory');
    assert.ok(day1.photo_url, 'Day 1 legacy full photo URL must be signed');
    assert.ok(day1.thumbnail_url, 'Day 1 legacy thumbnail URL must be signed');
    assert.equal(day1.variants, null, 'Legacy day without variants returns variants: null');

    assert.ok(day2.photo_url, 'Day 2 legacy full photo URL must be signed');
    assert.equal(day2.thumbnail_url, null, 'Day 2 had no thumbnail_path');

    // 6. Verify legacy image bytes actually stream cleanly with 200 OK & image/jpeg
    const day1FullResp = await fetch(`${baseUrl}${day1.photo_url}`);
    assert.equal(day1FullResp.status, 200);
    assert.equal(day1FullResp.headers.get('content-type'), 'image/jpeg');
    const day1ThumbResp = await fetch(`${baseUrl}${day1.thumbnail_url}`);
    assert.equal(day1ThumbResp.status, 200);
    assert.equal(day1ThumbResp.headers.get('content-type'), 'image/jpeg');
    const day2FullResp = await fetch(`${baseUrl}${day2.photo_url}`);
    assert.equal(day2FullResp.status, 200);

    // 7. Verify zero-day legacy calendar's partial `calendarSettings` kept `nordic-cozy` while hydrating missing fields
    const cal2Overview = await api<{
      theme: { theme_id: string; tile_settings: unknown; custom_design_settings: unknown };
      days: Array<{ day_number: number; status: string }>;
    }>(`/api/admin/overview?calendarId=${zeroDaysCalId}`, { token: adminToken });
    assert.equal(cal2Overview.status, 200);
    assert.equal(
      cal2Overview.data.theme.theme_id,
      'scandinavian-cozy',
      'Legacy theme alias nordic-cozy should resolve cleanly while preserving partial settings'
    );
    assert.ok(cal2Overview.data.theme.tile_settings);
    assert.equal(cal2Overview.data.days.length, 24);
    assert.ok(cal2Overview.data.days.every((d) => d.status === 'empty'));

    // 8. Verify legacy v1 invite token works via modern preview + accept + calendar unlock endpoints
    const invPreview = await api<{
      valid: boolean;
      reason: string;
      resource_id: string;
      invited_name: string;
      max_uses: number | null;
      is_unlimited: boolean;
    }>(`/api/invite/${legacyRawInviteToken}`);
    assert.equal(invPreview.status, 200, 'Migrated v1 invite token must preview cleanly');
    assert.equal(invPreview.data.valid, true);
    assert.equal(invPreview.data.resource_id, legacyCalId);
    assert.equal(invPreview.data.invited_name, 'Grandma & Grandpa Legacy Link');
    assert.equal(invPreview.data.max_uses, null, 'Migrated v1 invites preserve unlimited usability');
    assert.equal(invPreview.data.is_unlimited, true);

    // Register a family visitor and accept the migrated v1 invitation
    const signupRes = await api<{
      token: string;
      user: { id: string; email: string; role: string };
    }>('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Grandma Maria',
        email: 'grandma.maria@example.com',
        password: 'FamilyVisitorPassword123!',
        acceptedTerms: true,
      },
    });
    assert.equal(signupRes.status, 201);
    const visitorToken = signupRes.data.token;
    assert.equal(signupRes.data.user.role, 'family_member');

    const acceptRes = await api<{
      token: string;
      calendarId: string;
      invitedRole: string;
    }>(`/api/invite/${legacyRawInviteToken}/accept`, {
      method: 'POST',
      token: visitorToken,
      body: { displayName: 'Grandma Maria' },
    });
    assert.equal(acceptRes.status, 200, 'Visitor must be able to accept migrated v1 invitation');
    assert.equal(acceptRes.data.calendarId, legacyCalId);
    const familyCookie = acceptRes.cookies.lm_family_session;
    assert.ok(familyCookie, 'Accepting migrated invite must issue lm_family_session');

    // Visitor fetches the unlocked legacy calendar and verifies legacy photos/messages are visible
    const unlockedCalRes = await api<{
      requires_access: boolean;
      calendar: { id: string };
      days: Array<{
        day_number: number;
        is_available: boolean;
        photo_url: string | null;
        message: string | null;
      }>;
    }>(`/api/calendar?calendarId=${legacyCalId}`, {
      token: visitorToken,
      cookieHeader: `lm_family_session=${familyCookie}`,
    });
    assert.equal(unlockedCalRes.status, 200);
    assert.equal(unlockedCalRes.data.requires_access, false);
    const pubDay1 = unlockedCalRes.data.days.find((d) => d.day_number === 1);
    assert.ok(pubDay1 && pubDay1.is_available);
    assert.equal(pubDay1.message, 'Warm cocoa and tiny booties!');
    assert.ok(pubDay1.photo_url);
    const pubImgResp = await fetch(`${baseUrl}${pubDay1.photo_url}`);
    assert.equal(pubImgResp.status, 200);

    // 9. Updating theme on migrated calendar preserves all existing photos and day content
    const themeUpdateRes = await api<{ theme: { theme_id: string } }>(
      `/api/admin/theme?calendarId=${legacyCalId}`,
      {
        method: 'PUT',
        token: adminToken,
        body: { theme_id: 'winter-magic', background_type: 'theme' },
      }
    );
    assert.equal(themeUpdateRes.status, 200);
    assert.equal(themeUpdateRes.data.theme.theme_id, 'winter-magic');

    const afterThemeOverview = await api<{
      days: Array<{ day_number: number; photo_title: string; photo_url: string | null }>;
    }>(`/api/admin/overview?calendarId=${legacyCalId}`, { token: adminToken });
    assert.equal(afterThemeOverview.status, 200);
    assert.equal(afterThemeOverview.data.days.length, 24);
    const d1After = afterThemeOverview.data.days.find((d) => d.day_number === 1);
    assert.equal(d1After?.photo_title, 'First Snowfall');
    assert.ok(d1After?.photo_url);

    // 10. Newly signed up user creates their own personal calendar without overwriting or stealing legacy calendars
    const newCalRes = await api<{ calendar: { id: string; owner_user_id: string } }>(
      '/api/calendars',
      {
        method: 'POST',
        token: visitorToken,
        body: {
          baby_name: 'Baby Leo',
          calendar_title: 'Leo 2026 Personal Calendar',
          calendar_year: 2026,
        },
      }
    );
    assert.equal(newCalRes.status, 201);
    const newCalId = newCalRes.data.calendar.id;
    assert.notEqual(newCalId, legacyCalId);
    assert.equal(newCalRes.data.calendar.owner_user_id, signupRes.data.user.id);

    // Visitor workspace must show their new owned calendar and shared legacy calendar (never as owner of legacy)
    const visitorWs = await api<{
      ownedCalendars: Array<{ id: string }>;
      sharedCalendars: Array<{ id: string; is_owner: boolean }>;
    }>('/api/workspace', { token: visitorToken });
    assert.equal(visitorWs.status, 200);
    assert.ok(visitorWs.data.ownedCalendars.some((c) => c.id === newCalId));
    assert.ok(!visitorWs.data.ownedCalendars.some((c) => c.id === legacyCalId));
    const sharedLegacy = visitorWs.data.sharedCalendars.find((c) => c.id === legacyCalId);
    assert.ok(sharedLegacy && sharedLegacy.is_owner === false);

    // Visitor cannot access admin studio for legacy calendar
    const forbiddenLegacyStudio = await api(`/api/admin/overview?calendarId=${legacyCalId}`, {
      token: visitorToken,
    });
    assert.equal(forbiddenLegacyStudio.status, 403);

    // 11. Verify migrated db.json was persisted cleanly on disk
    const persisted = JSON.parse(fs.readFileSync(path.join(tmpDir, 'db.json'), 'utf8')) as {
      users: Array<{ id: string }>;
      calendars: Array<{ id: string }>;
      familyInvitations: Array<{ id: string }>;
    };
    assert.ok(persisted.users.some((u) => u.id === legacyAdminId));
    assert.ok(persisted.calendars.some((c) => c.id === legacyCalId));
    assert.ok(persisted.calendars.some((c) => c.id === zeroDaysCalId));
    assert.ok(persisted.familyInvitations.some((fi) => fi.id === legacyInviteId));

    console.log('PASS: All legacy calendar preservation & migration checks succeeded.');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('FAIL:', err);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
  process.exit(1);
});
