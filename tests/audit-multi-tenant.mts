import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import sharp from 'sharp';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-audit-'));

// Force isolated local persistence in /tmp and ensure dotenv does not bind live Supabase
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

function createTinyBmpBuffer(): Buffer {
  // Valid 2x2 24-bit uncompressed BMP (14-byte file header + 40-byte DIB + 16 bytes pixels)
  const pixelRowSize = 8; // 2 px * 3 bytes = 6, padded to 4-byte boundary = 8
  const pixelDataSize = pixelRowSize * 2;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(2, 18);
  buf.writeInt32LE(2, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(pixelDataSize, 34);
  // Fill red/green pixels
  buf.fill(0x80, 54);
  return buf;
}

async function createAnimatedGifBuffer(): Promise<Buffer> {
  // 2-frame stacked raw RGBA image -> sharp animated GIF
  const frameHeight = 16;
  const width = 16;
  const raw = Buffer.alloc(width * frameHeight * 2 * 4);
  for (let i = 0; i < width * frameHeight; i++) {
    raw[i * 4] = 220;
    raw[i * 4 + 1] = 40;
    raw[i * 4 + 2] = 40;
    raw[i * 4 + 3] = 255;
  }
  for (let i = width * frameHeight; i < width * frameHeight * 2; i++) {
    raw[i * 4] = 40;
    raw[i * 4 + 1] = 180;
    raw[i * 4 + 2] = 80;
    raw[i * 4 + 3] = 255;
  }
  return sharp(raw, {
    raw: { width, height: frameHeight * 2, channels: 4, pageHeight: frameHeight },
  })
    .gif({ loop: 0, delay: [100, 100] })
    .toBuffer();
}

async function main() {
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
      origin?: string | null;
      csrf?: boolean;
      body?: unknown;
      formData?: FormData;
      headers?: Record<string, string>;
    } = {}
  ): Promise<ApiResp<T>> {
    const method = opts.method || 'GET';
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.csrf !== false && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers['X-Requested-With'] = 'XMLHttpRequest';
    }
    if (opts.origin) {
      headers.Origin = opts.origin;
    }
    if (opts.token) {
      headers.Authorization = `Bearer ${opts.token}`;
    }
    if (opts.cookieHeader) {
      headers.Cookie = opts.cookieHeader;
    }

    let payloadBody: string | FormData | undefined;
    if (opts.formData) {
      payloadBody = opts.formData;
    } else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payloadBody = JSON.stringify(opts.body);
    }

    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: payloadBody,
    });
    const cookies = parseSetCookies(res.headers);
    const text = await res.text();
    let data = {} as T;
    try {
      data = text ? (JSON.parse(text) as T) : ({} as T);
    } catch {
      data = { raw: text } as unknown as T;
    }
    return { status: res.status, headers: res.headers, data, cookies };
  }

  try {
    console.log('1. Checking health, unauthenticated protection, and strict CSRF...');
    const health = await api<{ ok: boolean; storage: string }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.storage, 'local');

    // Claim initial platform admin
    const adminSetup = await api<{ token: string; user: { id: string; role: string } }>(
      '/api/auth/setup',
      {
        method: 'POST',
        body: {
          fullName: 'Platform Owner',
          email: 'platform@example.test',
          password: 'Password123!',
        },
      }
    );
    assert.equal(adminSetup.status, 201);
    assert.equal(adminSetup.data.user.role, 'admin');
    const platformToken = adminSetup.data.token;

    // CSRF rejection without X-Requested-With and spoofed host-prefix Origin
    const csrfMissing = await api('/api/calendars', {
      method: 'POST',
      token: platformToken,
      csrf: false,
      body: { calendar_title: 'Bad' },
    });
    assert.equal(csrfMissing.status, 403);

    const csrfSpoof = await api('/api/calendars', {
      method: 'POST',
      token: platformToken,
      csrf: false,
      origin: `http://127.0.0.1:${addr.port}.evil.example`,
      body: { calendar_title: 'Spoofed' },
    });
    assert.equal(csrfSpoof.status, 403);

    console.log('2. Registering independent users A, B, C, D, E & verifying zero-resource bootstrap...');
    async function signupUser(name: string, email: string) {
      const r = await api<{ token: string; user: { id: string; email: string; role: string } }>(
        '/api/auth/signup',
        {
          method: 'POST',
          body: {
            fullName: name,
            email,
            password: 'Password123!',
            acceptedTerms: true,
          },
        }
      );
      assert.equal(r.status, 201, `Signup failed for ${email}: ${JSON.stringify(r.data)}`);
      assert.equal(r.data.user.role, 'family_member');
      return { token: r.data.token, user: r.data.user };
    }

    const userA = await signupUser('Alice Parent', 'alice@example.test');
    const userB = await signupUser('Bob Parent', 'bob@example.test');
    const userC = await signupUser('Carol Relative', 'carol@example.test');
    const userD = await signupUser('Dan Relative', 'dan@example.test');
    const userE = await signupUser('Eve Relative', 'eve@example.test');
    const userF = await signupUser('Frank Relative', 'frank@example.test');

    // Empty workspace check -> User A sees NO admin/other resources and get 200 { noCalendar: true }
    const emptyOverviewA = await api<{ noCalendar: boolean; settings: unknown }>(
      '/api/admin/overview',
      { token: userA.token }
    );
    assert.equal(emptyOverviewA.status, 200);
    assert.equal(emptyOverviewA.data.noCalendar, true);
    assert.equal(emptyOverviewA.data.settings, null);

    // Regular user CANNOT access Platform Brand Studio
    const nonAdminGlobal = await api('/api/admin/global-appearance', { token: userA.token });
    assert.equal(nonAdminGlobal.status, 403);

    const adminGlobalApply = await api<{ appearance: { active_theme_id: string } }>(
      '/api/admin/global-appearance/apply-theme',
      {
        method: 'POST',
        token: platformToken,
        body: { theme_id: 'candy-christmas' },
      }
    );
    assert.equal(adminGlobalApply.status, 200);
    assert.equal(adminGlobalApply.data.appearance.active_theme_id, 'candy-christmas');

    console.log('3. Testing multi-calendar, multi-wall ownership, theme separation & UUID validation...');
    const createCalA = await api<{
      calendar: { id: string; calendar_title: string };
      theme: { theme_id: string };
    }>('/api/calendars', {
      method: 'POST',
      token: userA.token,
      body: {
        calendar_title: 'Alice Baby Advent',
        baby_name: 'Clara',
        calendar_year: 2026,
        start_date: '2026-12-01',
        total_days: 24,
        theme_id: 'scandinavian-cozy',
      },
    });
    assert.equal(createCalA.status, 201);
    const calAId = createCalA.data.calendar.id;
    assert.equal(createCalA.data.theme.theme_id, 'scandinavian-cozy');

    const createCalB = await api<{
      calendar: { id: string; calendar_title: string };
      theme: { theme_id: string };
    }>('/api/calendars', {
      method: 'POST',
      token: userB.token,
      body: {
        calendar_title: 'Bob Winter Advent',
        baby_name: 'Leo',
        calendar_year: 2026,
        start_date: '2026-12-01',
        total_days: 24,
        theme_id: 'midnight-christmas',
      },
    });
    assert.equal(createCalB.status, 201);
    const calBId = createCalB.data.calendar.id;
    assert.equal(createCalB.data.theme.theme_id, 'midnight-christmas');

    const createWallA = await api<{ memoryWall: { id: string; title: string; theme_id: string } }>(
      '/api/memory-walls',
      {
        method: 'POST',
        token: userA.token,
        body: {
          title: 'Clara First Year Wall',
          layout_style: 'masonry',
          access_mode: 'invite',
          theme_id: 'winter-magic',
        },
      }
    );
    assert.equal(createWallA.status, 201);
    const wallAId = createWallA.data.memoryWall.id;

    // Strict Cross-Tenant Isolation: User B cannot touch Alice's calendar or Memory Wall
    assert.equal(
      (
        await api(`/api/calendars/${calAId}`, {
          method: 'PATCH',
          token: userB.token,
          body: { calendar_title: 'Hijacked' },
        })
      ).status,
      403
    );
    assert.equal(
      (await api(`/api/calendars/${calAId}`, { method: 'DELETE', token: userB.token })).status,
      403
    );
    assert.equal(
      (await api(`/api/admin/overview?calendarId=${calAId}`, { token: userB.token })).status,
      403
    );
    assert.equal(
      (
        await api(`/api/memory-walls/${wallAId}`, {
          method: 'PATCH',
          token: userB.token,
          body: { title: 'Hijacked Wall' },
        })
      ).status,
      403
    );
    assert.equal(
      (await api(`/api/memory-walls/${wallAId}`, { token: userB.token })).status === 200
        ? (
            (await api<{ requires_access?: boolean }>(`/api/memory-walls/${wallAId}`, {
              token: userB.token,
            })).data.requires_access
              ? 403
              : 200
          )
        : 403,
      403
    );

    // Invalid UUIDs return 404 (never 500)
    assert.equal((await api('/api/public/calendar?calendarId=not-a-uuid')).status, 404);
    assert.equal((await api('/api/memory-walls/not-a-uuid')).status, 404);
    assert.equal(
      (
        await api(`/api/admin/overview?calendarId=not-a-uuid`, {
          token: userA.token,
        })
      ).status,
      404
    );

    // Invalid day number check pre-multer
    const badDayForm = new FormData();
    badDayForm.append('photo', new Blob([Buffer.from('test')], { type: 'image/png' }), 't.png');
    const badDayRes = await api(`/api/admin/days/NaN/photo?calendarId=${calAId}`, {
      method: 'POST',
      token: userA.token,
      formData: badDayForm,
    });
    assert.equal(badDayRes.status, 400);

    // Global theme change did NOT clobber per-calendar custom themes
    const calAThemeRes = await api<{ theme: { theme_id: string } }>(
      `/api/admin/theme?calendarId=${calAId}`,
      { token: userA.token }
    );
    assert.equal(calAThemeRes.status, 200);
    assert.equal(calAThemeRes.data.theme.theme_id, 'scandinavian-cozy');
    const calBThemeRes = await api<{ theme: { theme_id: string } }>(
      `/api/admin/theme?calendarId=${calBId}`,
      { token: userB.token }
    );
    assert.equal(calBThemeRes.status, 200);
    assert.equal(calBThemeRes.data.theme.theme_id, 'midnight-christmas');

    console.log('4. Testing RBAC (Viewer, Editor, Theme Toggle, Re-accept Downgrade, Revoke & Ownership Transfer)...');
    // Viewer invite
    const viewerInv = await api<{ rawToken: string }>(`/api/admin/invitations?calendarId=${calAId}`, {
      method: 'POST',
      token: userA.token,
      body: {
        invited_name: 'Carol Viewer',
        invited_email: 'carol@example.test',
        invited_role: 'viewer',
        max_uses: 5,
      },
    });
    assert.equal(viewerInv.status, 201);

    // Carol accepts with blank displayName -> optional displayName fallback
    const carolAccept = await api<{ ok: boolean; invitedName: string; invitedRole: string; token: string }>(
      `/api/invite/${encodeURIComponent(viewerInv.data.rawToken)}/accept`,
      { method: 'POST', token: userC.token, body: { displayName: '   ' } }
    );
    assert.equal(carolAccept.status, 200);
    assert.equal(carolAccept.data.invitedRole, 'viewer');
    assert.ok(carolAccept.data.invitedName.length > 0);
    const carolFamilyCookie = `lm_family_session=${carolAccept.cookies.lm_family_session || carolAccept.data.token}`;

    // Viewer cannot edit day content or customize theme or update settings
    assert.equal(
      (
        await api(`/api/admin/days/1?calendarId=${calAId}`, {
          method: 'PUT',
          token: userC.token,
          body: { photo_title: 'Nope' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(`/api/admin/theme?calendarId=${calAId}`, {
          method: 'PUT',
          token: userC.token,
          body: { theme_id: 'winter-magic' },
        })
      ).status,
      403
    );

    // Editor invite
    const editorInv = await api<{ rawToken: string }>(`/api/admin/invitations?calendarId=${calAId}`, {
      method: 'POST',
      token: userA.token,
      body: {
        invited_name: 'Dan Editor',
        invited_email: 'dan@example.test',
        invited_role: 'editor',
        max_uses: 5,
      },
    });
    assert.equal(editorInv.status, 201);
    const danAccept = await api<{ invitedRole: string }>(
      `/api/invite/${encodeURIComponent(editorInv.data.rawToken)}/accept`,
      { method: 'POST', token: userD.token, body: { displayName: 'Uncle Dan' } }
    );
    assert.equal(danAccept.status, 200);
    assert.equal(danAccept.data.invitedRole, 'editor');

    // Editor can edit day content, cannot edit theme until toggled, cannot edit calendar settings
    assert.equal(
      (
        await api(`/api/admin/days/1?calendarId=${calAId}`, {
          method: 'PUT',
          token: userD.token,
          body: { photo_title: 'Dan Edited Day 1', scheduled_date: '2020-12-01', status: 'published' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await api(`/api/admin/theme?calendarId=${calAId}`, {
          method: 'PUT',
          token: userD.token,
          body: { theme_id: 'baby-wonderland' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(`/api/admin/settings?calendarId=${calAId}`, {
          method: 'PUT',
          token: userD.token,
          body: { calendar_title: 'Changed by Editor' },
        })
      ).status,
      403
    );

    // Owner enables theme customization for Dan
    const membersRes = await api<{ members: Array<{ id: string; user_id: string }> }>(
      `/api/admin/members?calendarId=${calAId}`,
      { token: userA.token }
    );
    const danMember = membersRes.data.members.find((m) => m.user_id === userD.user.id);
    const carolMember = membersRes.data.members.find((m) => m.user_id === userC.user.id);
    assert.ok(danMember && carolMember);

    assert.equal(
      (
        await api(`/api/admin/members/${danMember.id}/permissions?calendarId=${calAId}`, {
          method: 'PATCH',
          token: userA.token,
          body: { can_customize_theme: true },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await api(`/api/admin/theme?calendarId=${calAId}`, {
          method: 'PUT',
          token: userD.token,
          body: { theme_id: 'baby-wonderland' },
        })
      ).status,
      200
    );

    // Downgrade Dan by re-accepting viewer invitation -> theme customization MUST be revoked!
    const danReacceptViewer = await api<{ invitedRole: string }>(
      `/api/invite/${encodeURIComponent(viewerInv.data.rawToken)}/accept`,
      { method: 'POST', token: userD.token, body: { displayName: 'Uncle Dan' } }
    );
    assert.equal(danReacceptViewer.status, 200);
    assert.equal(danReacceptViewer.data.invitedRole, 'viewer');
    assert.equal(
      (
        await api(`/api/admin/theme?calendarId=${calAId}`, {
          method: 'PUT',
          token: userD.token,
          body: { theme_id: 'nordic-cozy' },
        })
      ).status,
      403
    );

    // Revoke Carol -> both studio and family-session access fail immediately
    assert.equal(
      (
        await api(`/api/admin/members/${carolMember.id}/revoke?calendarId=${calAId}`, {
          method: 'POST',
          token: userA.token,
        })
      ).status,
      200
    );
    const carolAfterRevokePublic = await api<{ requires_access?: boolean }>(
      `/api/public/calendar?calendarId=${calAId}`,
      { cookieHeader: carolFamilyCookie }
    );
    assert.equal(carolAfterRevokePublic.data.requires_access, true);

    // Ownership transfer by email (regression test for previous .or UUID crash)
    assert.equal(
      (
        await api(`/api/calendars/${calAId}/transfer-ownership`, {
          method: 'POST',
          token: userA.token,
          body: { targetIdentifier: 'dan@example.test' },
        })
      ).status,
      200
    );
    // Dan is now owner (can edit settings); Alice is demoted to collaborator editor
    assert.equal(
      (
        await api(`/api/admin/settings?calendarId=${calAId}`, {
          method: 'PUT',
          token: userD.token,
          body: { calendar_title: 'Transferred To Dan' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await api(`/api/admin/settings?calendarId=${calAId}`, {
          method: 'PUT',
          token: userA.token,
          body: { calendar_title: 'Alice No Longer Owner' },
        })
      ).status,
      403
    );
    // Transfer back to Alice for media tests
    assert.equal(
      (
        await api(`/api/calendars/${calAId}/transfer-ownership`, {
          method: 'POST',
          token: userD.token,
          body: { targetIdentifier: userA.user.id },
        })
      ).status,
      200
    );

    console.log('5. Testing invitation concurrency (max_uses=2), Unlimited (null), expiration, revocation...');
    const limitedInv = await api<{ rawToken: string; invitation: { id: string } }>(
      `/api/admin/invitations?calendarId=${calAId}`,
      {
        method: 'POST',
        token: userA.token,
        body: { invited_name: 'Limited Duo', max_uses: 2, invited_role: 'viewer' },
      }
    );
    assert.equal(limitedInv.status, 201);

    const concurrentResults = await Promise.all([
      api(`/api/invite/${encodeURIComponent(limitedInv.data.rawToken)}/accept`, {
        method: 'POST',
        token: userC.token,
        body: {},
      }),
      api(`/api/invite/${encodeURIComponent(limitedInv.data.rawToken)}/accept`, {
        method: 'POST',
        token: userD.token,
        body: {},
      }),
      api(`/api/invite/${encodeURIComponent(limitedInv.data.rawToken)}/accept`, {
        method: 'POST',
        token: userE.token,
        body: {},
      }),
      api(`/api/invite/${encodeURIComponent(limitedInv.data.rawToken)}/accept`, {
        method: 'POST',
        token: userF.token,
        body: {},
      }),
    ]);
    const okCount = concurrentResults.filter((r) => r.status === 200).length;
    const capFailCount = concurrentResults.filter((r) => r.status === 409).length;
    assert.equal(okCount, 2, `Expected exactly 2 concurrent accepts to succeed, got ${okCount}`);
    assert.equal(capFailCount, 2, `Expected 2 concurrent accepts to get 409, got ${capFailCount}`);

    // Unlimited invitation (max_uses: null)
    const unlimitedInv = await api<{ rawToken: string; invitation: { id: string; max_uses: number | null } }>(
      `/api/admin/invitations?calendarId=${calAId}`,
      {
        method: 'POST',
        token: userA.token,
        body: { invited_name: 'Open Family', max_uses: null, invited_role: 'viewer' },
      }
    );
    assert.equal(unlimitedInv.status, 201);
    assert.equal(unlimitedInv.data.invitation.max_uses, null);
    for (const u of [userC, userE, userF]) {
      const r = await api(`/api/invite/${encodeURIComponent(unlimitedInv.data.rawToken)}/accept`, {
        method: 'POST',
        token: u.token,
        body: {},
      });
      assert.equal(r.status, 200);
    }

    // Revoke Unlimited link -> immediately rejected with 403
    assert.equal(
      (
        await api(
          `/api/admin/invitations/${unlimitedInv.data.invitation.id}/revoke?calendarId=${calAId}`,
          { method: 'POST', token: userA.token }
        )
      ).status,
      200
    );
    assert.equal(
      (
        await api(`/api/invite/${encodeURIComponent(unlimitedInv.data.rawToken)}/accept`, {
          method: 'POST',
          token: userB.token,
          body: {},
        })
      ).status,
      403
    );

    // Expired invitation returns 410
    const expInv = await api<{ rawToken: string; invitation: { id: string } }>(
      `/api/admin/invitations?calendarId=${calAId}`,
      {
        method: 'POST',
        token: userA.token,
        body: { invited_name: 'Expired Link', expires_in_days: 7, invited_role: 'viewer' },
      }
    );
    assert.equal(expInv.status, 201);
    const dbPath = path.join(tmpDir, 'db.json');
    const dbJson = JSON.parse(fs.readFileSync(dbPath, 'utf-8')) as {
      familyInvitations?: Array<{ id: string; expires_at: string | null }>;
    };
    const expRec = dbJson.familyInvitations?.find((i) => i.id === expInv.data.invitation.id);
    if (expRec) {
      expRec.expires_at = '2020-01-01T00:00:00.000Z';
      fs.writeFileSync(dbPath, JSON.stringify(dbJson, null, 2));
    }
    assert.equal(
      (
        await api(`/api/invite/${encodeURIComponent(expInv.data.rawToken)}/accept`, {
          method: 'POST',
          token: userB.token,
          body: {},
        })
      ).status,
      410
    );

    console.log('6. Testing Memory Wall RBAC, entry upload, ownership transfer & multi-wall isolation...');
    const wallInv = await api<{ rawToken: string }>('/api/admin/invitations', {
      method: 'POST',
      token: userA.token,
      body: {
        memoryWallId: wallAId,
        resource_type: 'memory_wall',
        invited_name: 'Dan Wall Editor',
        invited_role: 'editor',
        max_uses: 2,
      },
    });
    assert.equal(wallInv.status, 201);
    const wallAccept = await api<{ resourceType: string; memoryWallId: string; invitedRole: string }>(
      `/api/invite/${encodeURIComponent(wallInv.data.rawToken)}/accept`,
      { method: 'POST', token: userD.token, body: { displayName: 'Dan Co-Curator' } }
    );
    assert.equal(wallAccept.status, 200);
    assert.equal(wallAccept.data.resourceType, 'memory_wall');
    assert.equal(wallAccept.data.memoryWallId, wallAId);
    assert.equal(wallAccept.data.invitedRole, 'editor');

    const wallEntryBuf = await sharp({
      create: { width: 40, height: 40, channels: 3, background: { r: 80, g: 140, b: 190 } },
    })
      .webp()
      .toBuffer();
    const wallEntryForm = new FormData();
    wallEntryForm.append(
      'photo',
      new Blob([new Uint8Array(wallEntryBuf)], { type: 'image/webp' }),
      'wall.webp'
    );
    wallEntryForm.append('title', 'First Snow');
    const wallEntryCreate = await api<{ entry: { id: string; photo_url: string } }>(
      `/api/memory-walls/${wallAId}/entries`,
      { method: 'POST', token: userD.token, formData: wallEntryForm }
    );
    assert.equal(wallEntryCreate.status, 201);
    assert.ok(wallEntryCreate.data.entry.photo_url.includes('/api/media/memory-wall/'));

    // Editor cannot change wall settings (owner-only), can after ownership transfer by email
    assert.equal(
      (
        await api(`/api/memory-walls/${wallAId}`, {
          method: 'PATCH',
          token: userD.token,
          body: { title: 'Renamed by Editor' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(`/api/memory-walls/${wallAId}/transfer-ownership`, {
          method: 'POST',
          token: userA.token,
          body: { targetIdentifier: 'dan@example.test' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await api(`/api/memory-walls/${wallAId}`, {
          method: 'PATCH',
          token: userD.token,
          body: { title: 'Renamed by New Owner' },
        })
      ).status,
      200
    );

    console.log('7. Testing upload security (magic bytes, 20MB cap, PNG/GIF/BMP variants, signed URLs, locked days)...');
    // Spoofed text/plain claiming image/jpeg must be rejected 400
    const spoofForm = new FormData();
    spoofForm.append(
      'photo',
      new Blob([Buffer.from('not really a jpeg file at all')], { type: 'image/jpeg' }),
      'evil.jpg'
    );
    const spoofUpload = await api(`/api/admin/days/1/photo?calendarId=${calAId}`, {
      method: 'POST',
      token: userA.token,
      formData: spoofForm,
    });
    assert.equal(spoofUpload.status, 400);

    // Oversized (>20 MB) rejected 413
    const hugeBuf = Buffer.alloc(20 * 1024 * 1024 + 1024);
    hugeBuf.write('\x89PNG\r\n\x1a\n', 0, 'binary');
    const hugeForm = new FormData();
    hugeForm.append('photo', new Blob([hugeBuf], { type: 'image/png' }), 'huge.png');
    const hugeRes = await api(`/api/admin/days/1/photo?calendarId=${calAId}`, {
      method: 'POST',
      token: userA.token,
      formData: hugeForm,
    });
    assert.equal(hugeRes.status, 413);

    // Real PNG upload on Day 1 (unlocked)
    const pngBuf = await sharp({
      create: { width: 1200, height: 900, channels: 4, background: { r: 210, g: 120, b: 90, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const pngForm = new FormData();
    pngForm.append('photo', new Blob([new Uint8Array(pngBuf)], { type: 'image/png' }), 'day1.png');
    pngForm.append('status', 'published');
    const day1Up = await api<{
      day: {
        id: string;
        photo_url: string;
        variants: Record<string, { avif_url?: string | null; webp_url?: string | null; fallback_url: string }>;
      };
    }>(`/api/admin/days/1/photo?calendarId=${calAId}`, {
      method: 'POST',
      token: userA.token,
      formData: pngForm,
    });
    assert.equal(day1Up.status, 201);
    assert.ok(day1Up.data.day.photo_url.includes('/api/media/'));
    assert.ok(day1Up.data.day.variants?.thumb_320?.webp_url);
    assert.ok(day1Up.data.day.variants?.mobile_1080?.webp_url && day1Up.data.day.variants?.mobile_1080?.avif_url);

    // Animated GIF upload on Day 2 (unlocked)
    await api(`/api/admin/days/2?calendarId=${calAId}`, {
      method: 'PUT',
      token: userA.token,
      body: { scheduled_date: '2020-12-02', status: 'published' },
    });
    const gifBuf = await createAnimatedGifBuffer();
    const gifForm = new FormData();
    gifForm.append('photo', new Blob([new Uint8Array(gifBuf)], { type: 'image/gif' }), 'anim.gif');
    gifForm.append('status', 'published');
    const day2Up = await api<{ day: { id: string; photo_url: string; is_animated?: boolean } }>(
      `/api/admin/days/2/photo?calendarId=${calAId}`,
      { method: 'POST', token: userA.token, formData: gifForm }
    );
    assert.equal(day2Up.status, 201);

    // Revoking unlimitedInv cascades revocation to members who accepted it
    const revokedCascadeRes = await api<{ requires_access?: boolean }>(
      `/api/public/calendar?calendarId=${calAId}`,
      { token: userC.token }
    );
    assert.equal(revokedCascadeRes.data.requires_access, true);

    // Issue fresh active viewer invite for Carol so she can view unlocked Day 1 & Day 2 (and not Day 24)
    const activeViewerInv = await api<{ rawToken: string }>(
      `/api/admin/invitations?calendarId=${calAId}`,
      {
        method: 'POST',
        token: userA.token,
        body: { invited_name: 'Carol Active Viewer', invited_role: 'viewer', max_uses: 2 },
      }
    );
    assert.equal(activeViewerInv.status, 201);
    assert.equal(
      (
        await api(`/api/invite/${encodeURIComponent(activeViewerInv.data.rawToken)}/accept`, {
          method: 'POST',
          token: userC.token,
          body: {},
        })
      ).status,
      200
    );

    // Check public endpoint as Carol (active viewer)
    const publicCalRes = await api<{
      requires_access?: boolean;
      days: Array<{
        day_number: number;
        is_available: boolean;
        photo_url: string | null;
        variants: Record<string, { webp_url?: string | null; fallback_url: string }> | null;
      }>;
    }>(`/api/public/calendar?calendarId=${calAId}`, { token: userC.token });
    assert.equal(publicCalRes.status, 200);
    assert.equal(
      publicCalRes.data.requires_access,
      false,
      `Expected Carol to have access, got: ${JSON.stringify(publicCalRes.data)}`
    );
    const pubDay1 = publicCalRes.data.days.find((d) => d.day_number === 1);
    const pubDay2 = publicCalRes.data.days.find((d) => d.day_number === 2);
    assert.ok(pubDay1, 'pubDay1 missing');
    assert.equal(pubDay1.is_available, true, `pubDay1 not available: ${JSON.stringify(pubDay1)}`);
    assert.ok(pubDay1.photo_url, `pubDay1 missing photo_url: ${JSON.stringify(pubDay1)}`);
    assert.ok(pubDay1.variants, `pubDay1 missing variants: ${JSON.stringify(pubDay1)}`);
    assert.ok(pubDay2?.is_available && pubDay2.photo_url);

    // Signed media variant returns 200 and accurate Content-Type; tampered signature returns 403
    const mediaResp = await fetch(`${baseUrl}${pubDay1.photo_url}`);
    assert.equal(mediaResp.status, 200);

    const gifResp = await fetch(`${baseUrl}${pubDay2.photo_url}`);
    assert.equal(gifResp.status, 200);
    assert.equal(gifResp.headers.get('content-type'), 'image/gif');

    const variantUrl = pubDay1.variants?.mobile_1080?.webp_url;
    assert.ok(variantUrl && variantUrl.includes('/api/media-variant/'));
    const varResp = await fetch(`${baseUrl}${variantUrl}`);
    assert.equal(varResp.status, 200);
    assert.equal(varResp.headers.get('content-type'), 'image/webp');

    const tamperedVarResp = await fetch(`${baseUrl}${variantUrl}tamper`);
    assert.equal(tamperedVarResp.status, 403);

    // Future-locked Day 24 leaks ZERO URLs or variants on public endpoint
    await api(`/api/admin/days/24?calendarId=${calAId}`, {
      method: 'PUT',
      token: userA.token,
      body: { scheduled_date: '2099-12-24', status: 'scheduled' },
    });
    const bmpBuf = createTinyBmpBuffer();
    const bmpForm = new FormData();
    bmpForm.append('photo', new Blob([new Uint8Array(bmpBuf)], { type: 'image/bmp' }), 'future.bmp');
    bmpForm.append('status', 'scheduled');
    const day24AdminUp = await api<{ day: { id: string; photo_url: string } }>(
      `/api/admin/days/24/photo?calendarId=${calAId}`,
      { method: 'POST', token: userA.token, formData: bmpForm }
    );
    assert.equal(day24AdminUp.status, 201);

    const lockedPublicRes = await api<{
      days: Array<{ day_number: number; is_available: boolean; photo_url: string | null; variants: unknown }>;
    }>(`/api/public/calendar?calendarId=${calAId}`, { token: userC.token });
    const pubDay24 = lockedPublicRes.data.days.find((d) => d.day_number === 24);
    assert.equal(pubDay24?.is_available, false);
    assert.equal(pubDay24?.photo_url, null);
    assert.equal(pubDay24?.variants, null);

    // Even direct request with public scope on future Day 24 fails 403
    const forcedPublicUrl = day24AdminUp.data.day.photo_url.replace('scope=admin', 'scope=public');
    const forcedFetch = await fetch(`${baseUrl}${forcedPublicUrl}`);
    assert.equal(forcedFetch.status, 403);

    // BMP custom background upload succeeds; spoofed text background upload fails 400
    const bgForm = new FormData();
    bgForm.append('image', new Blob([new Uint8Array(bmpBuf)], { type: 'image/bmp' }), 'bg.bmp');
    const bgOk = await api(`/api/admin/theme/background?calendarId=${calAId}&device=desktop`, {
      method: 'POST',
      token: userA.token,
      formData: bgForm,
    });
    assert.equal(bgOk.status, 201);

    const bgBadForm = new FormData();
    bgBadForm.append('image', new Blob([Buffer.from('fake image')], { type: 'image/png' }), 'bg.png');
    const bgBad = await api(`/api/admin/theme/background?calendarId=${calAId}&device=desktop`, {
      method: 'POST',
      token: userA.token,
      formData: bgBadForm,
    });
    assert.equal(bgBad.status, 400);

    console.log('ALL MULTI-TENANT, SECURITY, RBAC, INVITATION, THEME & MEDIA CHECKS PASSED!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('AUDIT SUITE FAILED:', err);
  process.exit(1);
});
