import type {
  AccessMode,
  ActivityLogRecord,
  AuthStatusResponse,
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
  GlobalThemeId,
  InvitationPreviewResponse,
  MemoryWallDetailResponse,
  MemoryWallEntryRecord,
  MemoryWallLayout,
  MemoryWallMemberRecord,
  MemoryWallRecord,
  MemoryWallSummary,
  PublicCalendarResponse,
  ResourceType,
  ThemeId,
  UserProfile,
  WorkspaceOverviewResponse,
} from '../types/calendar';

let adminTokenInMemory: string | null = null;
let familyTokenInMemory: string | null = null;

export function setAdminToken(token: string | null): void {
  adminTokenInMemory = token;
}

export function getAdminToken(): string | null {
  return adminTokenInMemory;
}

export function setFamilyToken(token: string | null): void {
  familyTokenInMemory = token;
}

export function getFamilyToken(): string | null {
  return familyTokenInMemory;
}

function withCalendarId(path: string, calendarId?: string): string {
  if (!calendarId) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}calendarId=${encodeURIComponent(calendarId)}`;
}

function withResourceQuery(
  path: string,
  calendarId?: string,
  memoryWallId?: string
): string {
  const params: string[] = [];
  if (calendarId) params.push(`calendarId=${encodeURIComponent(calendarId)}`);
  if (memoryWallId) params.push(`memoryWallId=${encodeURIComponent(memoryWallId)}`);
  if (params.length === 0) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}${params.join('&')}`;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (adminTokenInMemory) {
    headers.set('Authorization', `Bearer ${adminTokenInMemory}`);
  }
  if (familyTokenInMemory) {
    headers.set('X-Family-Token', familyTokenInMemory);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

// -----------------------------------------------------------------------------
// Private Calendar & Invitation Access APIs
// -----------------------------------------------------------------------------
export function fetchPublicCalendar(calendarId?: string): Promise<PublicCalendarResponse> {
  return apiFetch<PublicCalendarResponse>(withCalendarId('/api/public/calendar', calendarId));
}

export function fetchInvitationPreview(token: string): Promise<InvitationPreviewResponse> {
  return apiFetch<InvitationPreviewResponse>(`/api/invite/${encodeURIComponent(token)}`);
}

export async function acceptInvitationToken(
  token: string,
  displayName?: string
): Promise<{
  ok: boolean;
  token: string;
  resourceType?: ResourceType;
  calendarId: string | null;
  memoryWallId?: string | null;
  invitedName: string;
  invitedRole?: 'viewer' | 'editor';
}> {
  const res = await apiFetch<{
    ok: boolean;
    token: string;
    resourceType?: ResourceType;
    calendarId: string | null;
    memoryWallId?: string | null;
    invitedName: string;
    invitedRole?: 'viewer' | 'editor';
  }>(`/api/invite/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: JSON.stringify({ displayName: displayName ?? '' }),
  });
  setFamilyToken(res.token);
  return res;
}

export async function unlockWithFamilyPassword(
  password: string,
  calendarId?: string
): Promise<string> {
  const res = await apiFetch<{ token: string }>('/api/family/unlock', {
    method: 'POST',
    body: JSON.stringify({ password, calendarId }),
  });
  setFamilyToken(res.token);
  return res.token;
}

export async function verifyFamilyInvite(inviteToken: string): Promise<string> {
  const res = await apiFetch<{ token: string }>('/api/family/verify-invite', {
    method: 'POST',
    body: JSON.stringify({ inviteToken }),
  });
  setFamilyToken(res.token);
  return res.token;
}

// -----------------------------------------------------------------------------
// Personal Workspace, Multi-Calendar Lifecycle & Ownership Transfer
// -----------------------------------------------------------------------------
export function fetchWorkspaceOverview(): Promise<WorkspaceOverviewResponse> {
  return apiFetch('/api/workspace');
}

export function fetchCalendars(): Promise<{ calendars: CalendarSummary[] }> {
  return apiFetch('/api/calendars');
}

export function createCalendar(payload: {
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
}): Promise<{ calendar: CalendarSettings; theme: CalendarThemeConfig }> {
  return apiFetch('/api/calendars', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateCalendarLifecycle(
  calendarId: string,
  payload: { calendar_title?: string; description?: string; is_archived?: boolean }
): Promise<{ calendar: CalendarSettings }> {
  return apiFetch(`/api/calendars/${encodeURIComponent(calendarId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteCalendar(calendarId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/calendars/${encodeURIComponent(calendarId)}`, {
    method: 'DELETE',
  });
}

export function transferCalendarOwnership(
  calendarId: string,
  targetIdentifier: string
): Promise<{ calendar: CalendarSettings }> {
  return apiFetch(`/api/calendars/${encodeURIComponent(calendarId)}/transfer-ownership`, {
    method: 'POST',
    body: JSON.stringify({ targetIdentifier }),
  });
}

// -----------------------------------------------------------------------------
// Standalone Multi-Tenant Memory Walls APIs
// -----------------------------------------------------------------------------
export function fetchMemoryWalls(): Promise<{
  owned: MemoryWallSummary[];
  shared: MemoryWallSummary[];
}> {
  return apiFetch('/api/memory-walls');
}

export function createMemoryWall(payload: {
  title: string;
  description?: string;
  theme_id?: ThemeId;
  layout_style?: MemoryWallLayout;
  access_mode?: AccessMode;
}): Promise<{ memoryWall: MemoryWallRecord }> {
  return apiFetch('/api/memory-walls', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMemoryWallDetail(wallId: string): Promise<MemoryWallDetailResponse> {
  return apiFetch(`/api/memory-walls/${encodeURIComponent(wallId)}`);
}

export function updateMemoryWall(
  wallId: string,
  payload: Partial<MemoryWallRecord>
): Promise<{ memoryWall: MemoryWallRecord }> {
  return apiFetch(`/api/memory-walls/${encodeURIComponent(wallId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteMemoryWall(wallId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/memory-walls/${encodeURIComponent(wallId)}`, {
    method: 'DELETE',
  });
}

export function transferMemoryWallOwnership(
  wallId: string,
  targetIdentifier: string
): Promise<{ memoryWall: MemoryWallRecord }> {
  return apiFetch(`/api/memory-walls/${encodeURIComponent(wallId)}/transfer-ownership`, {
    method: 'POST',
    body: JSON.stringify({ targetIdentifier }),
  });
}

export function uploadMemoryWallEntry(
  wallId: string,
  file: File | null,
  metadata: {
    title?: string;
    caption?: string;
    description?: string;
    entry_date?: string | null;
  },
  onProgress?: (percent: number) => void
): Promise<{ entry: MemoryWallEntryRecord }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    if (file) formData.append('photo', file);
    if (metadata.title !== undefined) formData.append('title', metadata.title);
    if (metadata.caption !== undefined) formData.append('caption', metadata.caption);
    if (metadata.description !== undefined) formData.append('description', metadata.description);
    if (metadata.entry_date) formData.append('entry_date', metadata.entry_date);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/memory-walls/${encodeURIComponent(wallId)}/entries`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (adminTokenInMemory) {
      xhr.setRequestHeader('Authorization', `Bearer ${adminTokenInMemory}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || 'Failed to upload memory'));
        }
      } catch {
        reject(new Error('Unexpected server response during memory upload'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during memory upload'));
    xhr.send(formData);
  });
}

export function updateMemoryWallEntry(
  wallId: string,
  entryId: string,
  payload: {
    title?: string;
    caption?: string;
    description?: string;
    entry_date?: string | null;
  }
): Promise<{ entry: MemoryWallEntryRecord }> {
  return apiFetch(
    `/api/memory-walls/${encodeURIComponent(wallId)}/entries/${encodeURIComponent(entryId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function deleteMemoryWallEntry(
  wallId: string,
  entryId: string
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/api/memory-walls/${encodeURIComponent(wallId)}/entries/${encodeURIComponent(entryId)}`,
    {
      method: 'DELETE',
    }
  );
}

export function uploadMemoryWallBackground(
  wallId: string,
  file: File,
  device: 'desktop' | 'mobile',
  onProgress?: (percent: number) => void
): Promise<{ memoryWall: MemoryWallRecord }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('image', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/memory-walls/${encodeURIComponent(wallId)}/background?device=${device}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (adminTokenInMemory) {
      xhr.setRequestHeader('Authorization', `Bearer ${adminTokenInMemory}`);
    }
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || 'Background upload failed'));
        }
      } catch {
        reject(new Error('Unexpected server response during background upload'));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during background upload'));
    xhr.send(formData);
  });
}

export function deleteMemoryWallBackground(
  wallId: string,
  device: 'desktop' | 'mobile'
): Promise<{ memoryWall: MemoryWallRecord }> {
  return apiFetch(
    `/api/memory-walls/${encodeURIComponent(wallId)}/background?device=${device}`,
    { method: 'DELETE' }
  );
}

export function fetchMemoryWallMembers(
  wallId: string
): Promise<{ members: MemoryWallMemberRecord[] }> {
  return apiFetch(`/api/memory-walls/${encodeURIComponent(wallId)}/members`);
}

export function updateMemoryWallMemberPermissions(
  wallId: string,
  memberId: string,
  payload: {
    resource_role?: 'editor' | 'viewer';
    can_upload_photos?: boolean;
    can_customize_theme?: boolean;
  }
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/api/memory-walls/${encodeURIComponent(wallId)}/members/${encodeURIComponent(memberId)}/permissions`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function revokeMemoryWallMember(
  wallId: string,
  memberId: string
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/api/memory-walls/${encodeURIComponent(wallId)}/members/${encodeURIComponent(memberId)}/revoke`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function removeMemoryWallMember(
  wallId: string,
  memberId: string
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/api/memory-walls/${encodeURIComponent(wallId)}/members/${encodeURIComponent(memberId)}`,
    { method: 'DELETE' }
  );
}

// -----------------------------------------------------------------------------
// Authentication & Account APIs
// -----------------------------------------------------------------------------
export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiFetch<AuthStatusResponse>('/api/auth/status');
}

export async function setupInitialAdmin(
  email: string,
  password: string,
  fullName?: string
): Promise<{ token: string; user: UserProfile }> {
  const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ email, password, fullName }),
  });
  setAdminToken(res.token);
  return res;
}

export async function signUpFamilyAccount(payload: {
  fullName: string;
  email: string;
  password: string;
  acceptedTerms: boolean;
  inviteToken?: string;
  deferInviteAccept?: boolean;
}): Promise<{
  token: string | null;
  user: UserProfile;
  requiresEmailVerification: boolean;
  linkedToCalendar: boolean;
}> {
  const res = await apiFetch<{
    token: string | null;
    user: UserProfile;
    requiresEmailVerification: boolean;
    linkedToCalendar: boolean;
  }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.token) setAdminToken(res.token);
  return res;
}

export async function syncSupabaseSessionCookie(
  accessToken: string,
  rememberMe = true
): Promise<{ token: string; user: UserProfile }> {
  const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/session', {
    method: 'POST',
    body: JSON.stringify({ accessToken, rememberMe }),
  });
  setAdminToken(res.token);
  return res;
}

export async function loginAdmin(
  email: string,
  password: string,
  rememberMe = true
): Promise<{ token: string; user: UserProfile }> {
  const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, rememberMe }),
  });
  setAdminToken(res.token);
  return res;
}

export async function logoutAdmin(): Promise<void> {
  try {
    await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  } finally {
    setAdminToken(null);
  }
}

export function resetAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function fetchAccountDetails(): Promise<{
  user: UserProfile;
  hasCalendarAccess: boolean;
  calendarTitle: string;
  sessionInfo: { cookieProtected: boolean; csrfProtected: boolean; timezone: string };
}> {
  return apiFetch('/api/account');
}

export async function updateAccountProfile(payload: {
  full_name?: string;
  email?: string;
}): Promise<{ user: UserProfile; token: string }> {
  const res = await apiFetch<{ user: UserProfile; token: string }>('/api/account', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.token) setAdminToken(res.token);
  return res;
}

// -----------------------------------------------------------------------------
// Admin Management APIs
// -----------------------------------------------------------------------------
export function fetchAdminOverview(calendarId?: string): Promise<{
  noCalendar?: boolean;
  stats: DashboardStats | null;
  settings: CalendarSettings | null;
  days: CalendarDayAdmin[];
  recentActivity: ActivityLogRecord[];
  theme?: CalendarThemeConfig | null;
  canCustomizeTheme?: boolean;
  serverToday: string;
}> {
  return apiFetch(withCalendarId('/api/admin/overview', calendarId));
}

export function updateAdminDay(
  dayNumber: number,
  payload: {
    photo_title?: string;
    message?: string;
    caption?: string;
    scheduled_date?: string;
    status?: DayStatus;
  },
  calendarId?: string
): Promise<{ day: CalendarDayAdmin }> {
  return apiFetch(withCalendarId(`/api/admin/days/${dayNumber}`, calendarId), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminDayPhoto(
  dayNumber: number,
  calendarId?: string
): Promise<{ day: CalendarDayAdmin }> {
  return apiFetch(withCalendarId(`/api/admin/days/${dayNumber}/photo`, calendarId), {
    method: 'DELETE',
  });
}

export function resetAdminDay(
  dayNumber: number,
  calendarId?: string
): Promise<{ day: CalendarDayAdmin }> {
  return apiFetch(withCalendarId(`/api/admin/days/${dayNumber}`, calendarId), {
    method: 'DELETE',
  });
}

export function uploadAdminDayPhoto(
  dayNumber: number,
  file: File,
  metadata: {
    photo_title?: string;
    message?: string;
    caption?: string;
    status?: DayStatus;
    allowDuplicate?: boolean;
  },
  onProgress?: (percent: number) => void,
  calendarId?: string
): Promise<{ day: CalendarDayAdmin; duplicateOfDay: number | null }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('photo', file);
    if (metadata.photo_title !== undefined) formData.append('photo_title', metadata.photo_title);
    if (metadata.message !== undefined) formData.append('message', metadata.message);
    if (metadata.caption !== undefined) formData.append('caption', metadata.caption);
    if (metadata.status !== undefined) formData.append('status', metadata.status);
    if (metadata.allowDuplicate) formData.append('allowDuplicate', 'true');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', withCalendarId(`/api/admin/days/${dayNumber}/photo`, calendarId));
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (adminTokenInMemory) {
      xhr.setRequestHeader('Authorization', `Bearer ${adminTokenInMemory}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve(parsed);
        } else {
          const err = new Error(parsed.error || 'Upload failed') as Error & {
            status?: number;
            code?: string;
          };
          err.status = xhr.status;
          err.code = parsed.code;
          reject(err);
        }
      } catch {
        reject(new Error('Unexpected server response during upload'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during photo upload'));
    xhr.send(formData);
  });
}

export function updateAdminSettings(
  payload: {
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
  calendarId?: string
): Promise<{ settings: CalendarSettings }> {
  return apiFetch(withCalendarId('/api/admin/settings', calendarId), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

// -----------------------------------------------------------------------------
// Theme & Custom Background Builder APIs
// -----------------------------------------------------------------------------
export function fetchAdminTheme(
  calendarId?: string
): Promise<{ theme: CalendarThemeConfig; canCustomize: boolean }> {
  return apiFetch(withCalendarId('/api/admin/theme', calendarId));
}

export function updateAdminTheme(
  payload: Partial<CalendarThemeConfig>,
  calendarId?: string
): Promise<{ theme: CalendarThemeConfig }> {
  return apiFetch(withCalendarId('/api/admin/theme', calendarId), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function resetAdminTheme(
  themeId?: ThemeId,
  calendarId?: string
): Promise<{ theme: CalendarThemeConfig }> {
  return apiFetch(withCalendarId('/api/admin/theme/reset', calendarId), {
    method: 'POST',
    body: JSON.stringify({ theme_id: themeId }),
  });
}

export function uploadThemeBackground(
  file: File,
  device: 'desktop' | 'mobile',
  calendarId?: string,
  onProgress?: (percent: number) => void
): Promise<{ theme: CalendarThemeConfig }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('image', file);

    const url = withCalendarId(`/api/admin/theme/background?device=${device}`, calendarId);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (adminTokenInMemory) {
      xhr.setRequestHeader('Authorization', `Bearer ${adminTokenInMemory}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || 'Background upload failed'));
        }
      } catch {
        reject(new Error('Unexpected server response during background upload'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during background upload'));
    xhr.send(formData);
  });
}

export function deleteThemeBackground(
  device: 'desktop' | 'mobile',
  calendarId?: string
): Promise<{ theme: CalendarThemeConfig }> {
  return apiFetch(withCalendarId(`/api/admin/theme/background?device=${device}`, calendarId), {
    method: 'DELETE',
  });
}

// Family Invitations Management (Calendars & Memory Walls)
export function fetchFamilyInvitations(
  calendarId?: string,
  memoryWallId?: string
): Promise<{ invitations: FamilyInvitationRecord[] }> {
  return apiFetch(withResourceQuery('/api/admin/invitations', calendarId, memoryWallId));
}

export function createFamilyInvitation(
  payload: {
    invited_name?: string;
    invited_email?: string;
    expires_in_days?: number | null;
    max_uses?: number | null;
    resource_type?: ResourceType;
    invited_role?: 'viewer' | 'editor';
  },
  calendarId?: string,
  memoryWallId?: string
): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
  return apiFetch(withResourceQuery('/api/admin/invitations', calendarId, memoryWallId), {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      ...(memoryWallId ? { memoryWallId, resource_type: 'memory_wall' } : {}),
    }),
  });
}

export function resendFamilyInvitation(
  id: string,
  calendarId?: string,
  memoryWallId?: string
): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
  return apiFetch(
    withResourceQuery(
      `/api/admin/invitations/${encodeURIComponent(id)}/resend`,
      calendarId,
      memoryWallId
    ),
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function revokeFamilyInvitation(
  id: string,
  calendarId?: string,
  memoryWallId?: string
): Promise<{ ok: boolean }> {
  return apiFetch(
    withResourceQuery(
      `/api/admin/invitations/${encodeURIComponent(id)}/revoke`,
      calendarId,
      memoryWallId
    ),
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

// Family Members Management
export function fetchCalendarMembers(
  calendarId?: string
): Promise<{ members: CalendarMemberRecord[] }> {
  return apiFetch(withCalendarId('/api/admin/members', calendarId));
}

export function revokeCalendarMember(
  id: string,
  calendarId?: string
): Promise<{ ok: boolean }> {
  return apiFetch(withCalendarId(`/api/admin/members/${encodeURIComponent(id)}/revoke`, calendarId), {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function updateCalendarMemberRole(
  id: string,
  role: 'parent' | 'editor' | 'family_member',
  calendarId?: string
): Promise<{ ok: boolean }> {
  return apiFetch(withCalendarId(`/api/admin/members/${encodeURIComponent(id)}/role`, calendarId), {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function updateCalendarMemberPermissions(
  id: string,
  payload: {
    role?: 'parent' | 'editor' | 'family_member';
    resource_role?: 'editor' | 'viewer';
    can_customize_theme?: boolean;
    can_edit_content?: boolean;
  },
  calendarId?: string
): Promise<{ ok: boolean }> {
  return apiFetch(withCalendarId(`/api/admin/members/${encodeURIComponent(id)}/permissions`, calendarId), {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function removeCalendarMember(
  id: string,
  calendarId?: string
): Promise<{ ok: boolean }> {
  return apiFetch(withCalendarId(`/api/admin/members/${encodeURIComponent(id)}`, calendarId), {
    method: 'DELETE',
  });
}

// -----------------------------------------------------------------------------
// Global Appearance & Brand Studio APIs
// -----------------------------------------------------------------------------
export function fetchGlobalAppearance(): Promise<{
  appearance: GlobalAppearanceConfig;
  hasPrevious: boolean;
}> {
  return apiFetch('/api/global-appearance');
}

export function fetchAdminGlobalAppearance(): Promise<{
  appearance: GlobalAppearanceConfig;
  history: GlobalAppearanceHistoryRecord[];
  hasPrevious: boolean;
}> {
  return apiFetch('/api/admin/global-appearance');
}

export function updateAdminGlobalAppearance(
  payload: Partial<GlobalAppearanceConfig>
): Promise<{
  appearance: GlobalAppearanceConfig;
  history: GlobalAppearanceHistoryRecord[];
  hasPrevious: boolean;
}> {
  return apiFetch('/api/admin/global-appearance', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function applyGlobalAppearanceTheme(themeId: GlobalThemeId): Promise<{
  appearance: GlobalAppearanceConfig;
  history: GlobalAppearanceHistoryRecord[];
  hasPrevious: boolean;
}> {
  return apiFetch('/api/admin/global-appearance/apply-theme', {
    method: 'POST',
    body: JSON.stringify({ theme_id: themeId }),
  });
}

export function restorePreviousGlobalAppearance(): Promise<{
  appearance: GlobalAppearanceConfig;
  history: GlobalAppearanceHistoryRecord[];
  hasPrevious: boolean;
}> {
  return apiFetch('/api/admin/global-appearance/restore-previous', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function resetGlobalAppearance(
  scope: 'theme' | 'all',
  themeId?: GlobalThemeId
): Promise<{
  appearance: GlobalAppearanceConfig;
  history: GlobalAppearanceHistoryRecord[];
  hasPrevious: boolean;
}> {
  return apiFetch('/api/admin/global-appearance/reset', {
    method: 'POST',
    body: JSON.stringify({ scope, theme_id: themeId }),
  });
}

