import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Menu, Share2 } from 'lucide-react';
import type {
  ActivityLogRecord,
  AuthStatusResponse,
  BackgroundEffectsSettings,
  CalendarDayAdmin,
  CalendarSettings,
  CalendarSummary,
  CalendarThemeConfig,
  DashboardStats,
  PublicCalendarDay,
  PublicCalendarResponse,
  UserProfile,
  WorkspaceOverviewResponse,
} from './types/calendar';
import {
  deleteAdminDayPhoto,
  fetchAdminOverview,
  fetchAuthStatus,
  fetchCalendars,
  fetchPublicCalendar,
  fetchWorkspaceOverview,
  logoutAdmin,
  resetAdminDay,
  setAdminToken,
  syncSupabaseSessionCookie,
  unlockWithFamilyPassword,
} from './lib/api';
import { ensureSupabaseClient, getSupabaseClient } from './lib/supabase';
import { musicBox } from './lib/audio';
import {
  FONT_FAMILY_MAP,
  buildDefaultThemeConfig,
  mergeThemeConfig,
} from './lib/themes';
import { ToastProvider, useToast } from './components/ToastContext';
import { OverlayHistoryProvider, useOverlayHistoryNavigation } from './lib/overlayHistory';
import { GlobalAppearanceProvider } from './components/GlobalAppearanceContext';
import { ThemeBackgroundLayer } from './components/ThemeBackgroundLayer';
import { ThemeEffectsCanvas } from './components/ThemeEffectsCanvas';
import { Header, type AppRoute } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { AdventCalendar } from './components/AdventCalendar';
import { PhotoModal } from './components/PhotoModal';
import { PhotoGallery } from './components/PhotoGallery';
import { FamilyAccessGate } from './components/FamilyAccessGate';
import { PlatformLandingPage } from './components/PlatformLandingPage';
import { LoginPage, type AuthPageMode } from './components/LoginPage';
import { SignUpPage } from './components/SignUpPage';
import { InvitationLandingPage } from './components/InvitationLandingPage';
import { AccessDeniedPage } from './components/AccessDeniedPage';
import { AdminSidebar, type AdminTab } from './components/admin/AdminSidebar';
import { CalendarManager } from './components/admin/CalendarManager';
import { DailyContentEditor } from './components/admin/DailyContentEditor';
import { PhotoUploader } from './components/admin/PhotoUploader';
import { AdminGalleryView } from './components/admin/AdminGalleryView';
import { MessagesManager } from './components/admin/MessagesManager';
import { DesignThemesPanel } from './components/admin/DesignThemesPanel';
import { AppearanceBrandStudioPanel } from './components/admin/AppearanceBrandStudioPanel';
import { SettingsPanel } from './components/admin/SettingsPanel';
import { FamilyInvitationsManager } from './components/admin/FamilyInvitationsManager';
import { FamilyMembersManager } from './components/admin/FamilyMembersManager';
import { AccountSettingsPanel } from './components/admin/AccountSettingsPanel';
import { ShareCalendarModal } from './components/admin/ShareCalendarModal';
import { CreateCalendarModal } from './components/admin/CreateCalendarModal';
import { CreateMemoryWallModal } from './components/workspace/CreateMemoryWallModal';
import { WorkspaceOverview } from './components/workspace/WorkspaceOverview';
import { WorkspaceResourcesView } from './components/workspace/WorkspaceResourcesView';
import { MemoryWallStudio, type MemoryWallStudioSection } from './components/workspace/MemoryWallStudio';
import { MemoryWallViewerPage } from './components/workspace/MemoryWallViewerPage';

const OPENED_STORAGE_KEY = 'lm_opened_doors_v1';
const CALENDAR_STORAGE_KEY = 'lm_selected_calendar_id';
const LAST_USER_STORAGE_KEY = 'lm_last_auth_user_id';
const PENDING_INVITE_STORAGE_KEY = 'lm_pending_invite_token';
const DEFAULT_DOCUMENT_TITLE = '24 Little Moments – Family Advent Calendars & Memory Walls';

function getStoredPendingInviteToken(): string | null {
  try {
    const val = sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function setStoredPendingInviteToken(token: string | null): void {
  try {
    if (token && token.trim()) {
      sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, token.trim());
    } else {
      sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface ParsedLocation {
  route: AppRoute;
  adminTab: AdminTab;
  inviteToken: string | null;
  memoryWallId: string | null;
}

const ADMIN_PATH_TO_TAB: Record<string, AdminTab> = {
  '': 'overview',
  overview: 'overview',
  'my-calendars': 'my-calendars',
  'my-memory-walls': 'my-memory-walls',
  shared: 'shared',
  'memory-wall': 'memory-wall-studio',
  'memory-wall-studio': 'memory-wall-studio',
  calendar: 'calendar',
  photos: 'photos',
  messages: 'messages',
  design: 'design',
  'brand-studio': 'brand-studio',
  appearance: 'brand-studio',
  'global-themes': 'brand-studio',
  invitations: 'invitations',
  family: 'family',
  gallery: 'gallery',
  settings: 'settings',
  account: 'account',
};

function getInitialCalendarId(): string {
  try {
    const urlCal = new URLSearchParams(window.location.search).get('calendarId');
    if (urlCal && urlCal.trim()) return urlCal.trim();
    return localStorage.getItem(CALENDAR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function parseRoute(pathname: string): ParsedLocation {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login') {
    return { route: 'login', adminTab: 'overview', inviteToken: null, memoryWallId: null };
  }
  if (clean === '/signup') {
    return { route: 'signup', adminTab: 'overview', inviteToken: null, memoryWallId: null };
  }
  if (clean === '/forgot-password') {
    return { route: 'forgot-password', adminTab: 'overview', inviteToken: null, memoryWallId: null };
  }
  if (clean === '/reset-password') {
    return { route: 'reset-password', adminTab: 'overview', inviteToken: null, memoryWallId: null };
  }
  if (clean.startsWith('/invite/')) {
    const tokenPart = clean.slice('/invite/'.length).split('/')[0] || '';
    return {
      route: 'invite',
      adminTab: 'overview',
      inviteToken: tokenPart ? decodeURIComponent(tokenPart) : null,
      memoryWallId: null,
    };
  }
  if (clean.startsWith('/memory-wall/')) {
    const wallPart = clean.slice('/memory-wall/'.length).split('/')[0] || '';
    return {
      route: 'memory-wall',
      adminTab: 'overview',
      inviteToken: null,
      memoryWallId: wallPart ? decodeURIComponent(wallPart) : null,
    };
  }
  if (clean === '/workspace' || clean.startsWith('/workspace/')) {
    const parts = clean.slice('/workspace'.length).replace(/^\/+/, '').split('/').filter(Boolean);
    const sub = parts[0] || '';
    const tab = ADMIN_PATH_TO_TAB[sub] || 'overview';
    const memoryWallId =
      (sub === 'memory-wall' || sub === 'memory-wall-studio') && parts[1]
        ? decodeURIComponent(parts[1])
        : null;
    return { route: 'workspace', adminTab: tab, inviteToken: null, memoryWallId };
  }
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    const parts = clean.slice('/admin'.length).replace(/^\/+/, '').split('/').filter(Boolean);
    const sub = parts[0] || '';
    const tab = ADMIN_PATH_TO_TAB[sub] || 'overview';
    const memoryWallId =
      (sub === 'memory-wall' || sub === 'memory-wall-studio') && parts[1]
        ? decodeURIComponent(parts[1])
        : null;
    return { route: 'admin', adminTab: tab, inviteToken: null, memoryWallId };
  }
  if (clean === '/memories' || clean.startsWith('/memories/') || clean === '/gallery') {
    return { route: 'memories', adminTab: 'overview', inviteToken: null, memoryWallId: null };
  }
  if (clean === '/calendar' || clean.startsWith('/calendar/')) {
    return { route: 'calendar', adminTab: 'overview', inviteToken: null, memoryWallId: null };
  }
  return { route: 'home', adminTab: 'overview', inviteToken: null, memoryWallId: null };
}

function buildPathForRoute(
  route: AppRoute,
  adminTab: AdminTab = 'overview',
  calendarId?: string,
  inviteToken?: string | null,
  memoryWallId?: string | null
): string {
  let base = '/';
  if (route === 'invite' && inviteToken && inviteToken.trim()) {
    return `/invite/${encodeURIComponent(inviteToken.trim())}`;
  }
  if (route === 'memory-wall' && memoryWallId && memoryWallId.trim()) {
    return `/memory-wall/${encodeURIComponent(memoryWallId.trim())}`;
  }
  if (route === 'login') base = '/login';
  else if (route === 'signup') base = '/signup';
  else if (route === 'forgot-password') base = '/forgot-password';
  else if (route === 'reset-password') base = '/reset-password';
  else if (route === 'memories') base = '/memories';
  else if (route === 'calendar') base = '/calendar';
  else if (route === 'workspace' || route === 'admin') {
    const prefix = route === 'workspace' ? '/workspace' : '/admin';
    if (adminTab === 'memory-wall-studio' && memoryWallId) {
      base = `${prefix}/memory-wall/${encodeURIComponent(memoryWallId)}`;
    } else {
      base = adminTab === 'overview' ? prefix : `${prefix}/${adminTab}`;
    }
  }

  const isAuthRoute =
    route === 'login' ||
    route === 'signup' ||
    route === 'forgot-password' ||
    route === 'reset-password';

  if (isAuthRoute && inviteToken && inviteToken.trim()) {
    return `${base}?inviteToken=${encodeURIComponent(inviteToken.trim())}`;
  }

  const preserveCal =
    calendarId &&
    calendarId.trim().length > 0 &&
    (route === 'calendar' ||
      route === 'memories' ||
      route === 'admin' ||
      route === 'workspace');

  if (preserveCal) {
    return `${base}?calendarId=${encodeURIComponent(calendarId.trim())}`;
  }
  return base;
}

function AppContent() {
  const { notify, confirm } = useToast();
  const { pushRouteHistory, setRoutePopStateHandler } = useOverlayHistoryNavigation();

  const initialLoc = useMemo(() => parseRoute(window.location.pathname), []);
  const [route, setRoute] = useState<AppRoute>(initialLoc.route);
  const [adminTab, setAdminTab] = useState<AdminTab>(initialLoc.adminTab);
  const [inviteToken, setInviteToken] = useState<string | null>(initialLoc.inviteToken);
  const [selectedMemoryWallId, setSelectedMemoryWallId] = useState<string | null>(
    initialLoc.memoryWallId
  );
  const [memoryWallStudioSection, setMemoryWallStudioSection] =
    useState<MemoryWallStudioSection>('entries');
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('inviteToken') || params.get('invite');
    const resolved = initialLoc.inviteToken || (fromQuery && fromQuery.trim()) || getStoredPendingInviteToken();
    if (resolved) {
      setStoredPendingInviteToken(resolved);
    }
    return resolved || null;
  });
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>(() =>
    getInitialCalendarId()
  );

  const [publicData, setPublicData] = useState<PublicCalendarResponse | null>(null);
  const [publicLoading, setPublicLoading] = useState(true);
  const [publicError, setPublicError] = useState<string | null>(null);

  // Modal & Music state
  const [selectedDay, setSelectedDay] = useState<PublicCalendarDay | null>(null);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const [openedDoors, setOpenedDoors] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(OPENED_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as number[]) : [];
    } catch {
      return [];
    }
  });

  // Auth, Workspace, Multi-Calendar & Admin state
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [intendedAdminTab, setIntendedAdminTab] = useState<AdminTab>(initialLoc.adminTab);
  const [adminMobileOpen, setAdminMobileOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [createCalendarModalOpen, setCreateCalendarModalOpen] = useState(false);
  const [createMemoryWallModalOpen, setCreateMemoryWallModalOpen] = useState(false);
  const [workspaceData, setWorkspaceData] = useState<WorkspaceOverviewResponse | null>(null);
  const [calendars, setCalendars] = useState<CalendarSummary[]>([]);
  const [adminStats, setAdminStats] = useState<DashboardStats | null>(null);
  const [adminSettings, setAdminSettings] = useState<CalendarSettings | null>(null);
  const [adminDays, setAdminDays] = useState<CalendarDayAdmin[]>([]);
  const [adminActivity, setAdminActivity] = useState<ActivityLogRecord[]>([]);
  const [adminTheme, setAdminTheme] = useState<CalendarThemeConfig | null>(null);
  const [adminCanCustomizeTheme, setAdminCanCustomizeTheme] = useState<boolean>(true);
  const [adminServerToday, setAdminServerToday] = useState<string>('');
  const [editingDay, setEditingDay] = useState<CalendarDayAdmin | null>(null);
  const [designDirty, setDesignDirty] = useState(false);

  const persistSelectedCalendarId = useCallback((calId: string) => {
    setSelectedCalendarId(calId);
    try {
      if (calId) {
        localStorage.setItem(CALENDAR_STORAGE_KEY, calId);
      } else {
        localStorage.removeItem(CALENDAR_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const confirmDiscardDesignIfDirty = useCallback(async (): Promise<boolean> => {
    if (!designDirty) return true;
    const ok = await confirm({
      title: 'Discard unsaved theme changes?',
      description:
        'You have unsaved customizations in Design & Themes. Leaving now will discard your unapplied changes.',
      confirmLabel: 'Discard Changes',
      destructive: true,
    });
    if (ok) {
      setDesignDirty(false);
    }
    return ok;
  }, [confirm, designDirty]);

  const savePendingInvite = useCallback((token: string | null) => {
    const clean = token && token.trim() ? token.trim() : null;
    setPendingInviteToken(clean);
    setStoredPendingInviteToken(clean);
  }, []);

  const navigate = useCallback(
    async (
      nextRoute: AppRoute,
      nextAdminTab: AdminTab = 'overview',
      calendarIdOverride?: string,
      inviteTokenOverride?: string | null,
      memoryWallIdOverride?: string | null
    ) => {
      const isStudioRoute = route === 'admin' || route === 'workspace';
      const isNextStudioRoute = nextRoute === 'admin' || nextRoute === 'workspace';
      if (
        isStudioRoute &&
        adminTab === 'design' &&
        (!isNextStudioRoute || nextAdminTab !== 'design')
      ) {
        const proceed = await confirmDiscardDesignIfDirty();
        if (!proceed) return;
      }

      const calForUrl =
        calendarIdOverride !== undefined ? calendarIdOverride : selectedCalendarId;
      const effectiveInvite =
        inviteTokenOverride !== undefined ? inviteTokenOverride : pendingInviteToken;
      const effectiveWall =
        memoryWallIdOverride !== undefined ? memoryWallIdOverride : selectedMemoryWallId;

      if (nextRoute === 'invite' && effectiveInvite) {
        setInviteToken(effectiveInvite);
        savePendingInvite(effectiveInvite);
      }
      if (memoryWallIdOverride !== undefined) {
        setSelectedMemoryWallId(memoryWallIdOverride);
      }
      setRoute(nextRoute);
      if (isNextStudioRoute) {
        setAdminTab(nextAdminTab);
        setEditingDay(null);
      }
      const targetPath = buildPathForRoute(
        nextRoute,
        nextAdminTab,
        calForUrl,
        effectiveInvite,
        effectiveWall
      );
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== targetPath) {
        pushRouteHistory(targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [
      adminTab,
      confirmDiscardDesignIfDirty,
      pendingInviteToken,
      pushRouteHistory,
      route,
      savePendingInvite,
      selectedCalendarId,
      selectedMemoryWallId,
    ]
  );

  const selectAdminTab = useCallback(
    async (tab: AdminTab, wallIdOverride?: string | null) => {
      if (adminTab === 'design' && tab !== 'design') {
        const proceed = await confirmDiscardDesignIfDirty();
        if (!proceed) return;
      }
      if (wallIdOverride !== undefined) {
        setSelectedMemoryWallId(wallIdOverride);
      }
      setEditingDay(null);
      setAdminTab(tab);
      const studioRoute: AppRoute = route === 'admin' ? 'admin' : 'workspace';
      const targetPath = buildPathForRoute(
        studioRoute,
        tab,
        selectedCalendarId,
        null,
        wallIdOverride !== undefined ? wallIdOverride : selectedMemoryWallId
      );
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== targetPath) {
        pushRouteHistory(targetPath);
      }
    },
    [
      adminTab,
      confirmDiscardDesignIfDirty,
      pushRouteHistory,
      route,
      selectedCalendarId,
      selectedMemoryWallId,
    ]
  );

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname);
      const params = new URLSearchParams(window.location.search);
      const urlCal = params.get('calendarId');
      const queryInvite = params.get('inviteToken') || params.get('invite');
      setRoute(parsed.route);
      setAdminTab(parsed.adminTab);
      setInviteToken(parsed.inviteToken);
      setSelectedMemoryWallId(parsed.memoryWallId);
      if (parsed.inviteToken || queryInvite) {
        savePendingInvite(parsed.inviteToken || queryInvite);
      }
      if (urlCal !== null) {
        persistSelectedCalendarId(urlCal);
      }
    };
    setRoutePopStateHandler(onPopState);
    return () => setRoutePopStateHandler(null);
  }, [persistSelectedCalendarId, savePendingInvite, setRoutePopStateHandler]);

  const loadPublic = useCallback(
    async (calendarIdOverride?: string) => {
      const calId =
        calendarIdOverride !== undefined
          ? calendarIdOverride || undefined
          : selectedCalendarId || undefined;
      setPublicLoading(true);
      setPublicError(null);
      try {
        let data: PublicCalendarResponse;
        try {
          data = await fetchPublicCalendar(calId);
        } catch (err) {
          const msg = (err as Error).message || '';
          if (calendarIdOverride === undefined && selectedCalendarId && msg === 'Calendar not found.') {
            persistSelectedCalendarId('');
            data = await fetchPublicCalendar(undefined);
          } else {
            throw err;
          }
        }
        setPublicData(data);
        if (!data.requires_access && !selectedCalendarId && data.calendar?.id) {
          persistSelectedCalendarId(data.calendar.id);
        }
      } catch (err) {
        setPublicError((err as Error).message);
      } finally {
        setPublicLoading(false);
      }
    },
    [persistSelectedCalendarId, selectedCalendarId]
  );

  const loadWorkspaceOnly = useCallback(async () => {
    try {
      const [ws, listRes] = await Promise.all([
        fetchWorkspaceOverview(),
        fetchCalendars().catch(() => ({ calendars: [] as CalendarSummary[] })),
      ]);
      setWorkspaceData(ws);
      setCalendars(listRes.calendars || []);
    } catch {
      // Ignore silent workspace refresh failures when unauthenticated
    }
  }, []);

  const loadAdminOverview = useCallback(
    async (calendarIdOverride?: string) => {
      const calId =
        calendarIdOverride !== undefined
          ? calendarIdOverride || undefined
          : selectedCalendarId || undefined;
      try {
        const [overviewResult, listRes, ws] = await Promise.all([
          fetchAdminOverview(calId).catch(async (err) => {
            if (calendarIdOverride === undefined && selectedCalendarId) {
              persistSelectedCalendarId('');
              return fetchAdminOverview(undefined);
            }
            throw err;
          }),
          fetchCalendars().catch(() => ({ calendars: [] as CalendarSummary[] })),
          fetchWorkspaceOverview().catch(() => null),
        ]);
        const overview = overviewResult;
        if (ws) {
          setWorkspaceData(ws);
        }
        setCalendars(listRes.calendars || []);

        if (overview.noCalendar || !overview.settings) {
          setAdminStats(null);
          setAdminSettings(null);
          setAdminDays([]);
          setAdminTheme(null);
          setAdminActivity(overview.recentActivity || []);
          setAdminServerToday(overview.serverToday);
          if (selectedCalendarId && (!listRes.calendars || !listRes.calendars.some((c) => c.id === selectedCalendarId))) {
            persistSelectedCalendarId(listRes.calendars?.[0]?.id || '');
          }
          return;
        }

        setAdminStats(overview.stats);
        setAdminSettings(overview.settings);
        setAdminDays(overview.days);
        setAdminActivity(overview.recentActivity || []);
        setAdminTheme(
          overview.theme
            ? mergeThemeConfig(overview.theme, overview.settings.id)
            : buildDefaultThemeConfig('elegant-christmas', overview.settings.id)
        );
        setAdminCanCustomizeTheme(overview.canCustomizeTheme ?? true);
        setAdminServerToday(overview.serverToday);
        if ((!selectedCalendarId || calendarIdOverride === '') && overview.settings?.id) {
          persistSelectedCalendarId(overview.settings.id);
        }
      } catch (err) {
        notify((err as Error).message, 'error');
      }
    },
    [notify, persistSelectedCalendarId, selectedCalendarId]
  );

  const handleSelectCalendar = useCallback(
    async (nextCalendarId: string, nextTabOverride?: AdminTab) => {
      const isSame = nextCalendarId === selectedCalendarId;
      if (!nextCalendarId || (isSame && !nextTabOverride)) return;
      if (!isSame) {
        const proceed = await confirmDiscardDesignIfDirty();
        if (!proceed) return;
      }

      const targetTab = nextTabOverride || adminTab;
      setEditingDay(null);
      if (nextTabOverride) setAdminTab(nextTabOverride);
      persistSelectedCalendarId(nextCalendarId);
      const studioRoute: AppRoute = route === 'admin' ? 'admin' : 'workspace';
      const nextUrl = buildPathForRoute(
        route === 'admin' || route === 'workspace' ? studioRoute : route,
        targetTab,
        nextCalendarId
      );
      window.history.replaceState({}, '', nextUrl);
      await Promise.all([loadAdminOverview(nextCalendarId), loadPublic(nextCalendarId)]);
    },
    [
      adminTab,
      confirmDiscardDesignIfDirty,
      loadAdminOverview,
      loadPublic,
      persistSelectedCalendarId,
      route,
      selectedCalendarId,
    ]
  );

  const checkAuthAndInit = useCallback(
    async (calendarIdOverride?: string) => {
      setAuthChecking(true);
      setAuthError(null);
      try {
        const sb = await ensureSupabaseClient();
        let sbAccessToken: string | null = null;
        if (sb) {
          const { data } = await sb.auth.getSession();
          sbAccessToken = data.session?.access_token || null;
          if (sbAccessToken) {
            setAdminToken(sbAccessToken);
          }
        }

        let status = await fetchAuthStatus();
        if (status.authError) {
          setAuthError(status.authError);
        }

        // If browser Supabase session exists but HTTP-only cookie is missing or expired, sync cookie
        if (sbAccessToken && (!status.authenticated || !status.hasAuthCookie)) {
          try {
            const synced = await syncSupabaseSessionCookie(sbAccessToken, true);
            status = {
              ...status,
              authenticated: true,
              hasAuthCookie: true,
              hasFamilyAccess: true,
              user: synced.user,
              authError: undefined,
            };
            setAuthError(null);
          } catch (syncErr) {
            if (!status.authenticated) {
              setAuthError((syncErr as Error).message);
            }
          }
        }

        setAuthStatus(status);
        const urlCal = new URLSearchParams(window.location.search).get('calendarId')?.trim() || '';

        if (status.authenticated && status.user) {
          let prevUserId: string | null = null;
          try {
            prevUserId = localStorage.getItem(LAST_USER_STORAGE_KEY);
            localStorage.setItem(LAST_USER_STORAGE_KEY, status.user.id);
          } catch {
            // ignore storage errors
          }

          let effectiveCal = calendarIdOverride !== undefined ? calendarIdOverride : urlCal;
          if (prevUserId && prevUserId !== status.user.id) {
            // Clear prior user's cached calendar state on account switch
            setPublicData(null);
            setSelectedDay(null);
            setOpenedDoors([]);
            try {
              localStorage.removeItem(OPENED_STORAGE_KEY);
            } catch {
              // ignore
            }
            if (!effectiveCal) {
              persistSelectedCalendarId('');
            }
          } else if (calendarIdOverride === undefined && !effectiveCal) {
            effectiveCal = selectedCalendarId || '';
          }

          await loadAdminOverview(effectiveCal);
          if (route === 'calendar' || route === 'memories') {
            await loadPublic(effectiveCal || undefined);
          } else {
            setPublicLoading(false);
          }
        } else {
          // Clear stale selected calendar and cached opened doors when unauthenticated
          setPublicData(null);
          setSelectedDay(null);
          setOpenedDoors([]);
          try {
            localStorage.removeItem(LAST_USER_STORAGE_KEY);
            localStorage.removeItem(OPENED_STORAGE_KEY);
          } catch {
            // ignore
          }
          if (!urlCal) {
            persistSelectedCalendarId('');
          }
          if (route === 'calendar' || route === 'memories') {
            await loadPublic(urlCal || undefined);
          } else {
            setPublicLoading(false);
          }
        }
        return status;
      } catch (err) {
        setAuthError((err as Error).message || 'Unable to verify authentication session.');
        return null;
      } finally {
        setAuthChecking(false);
      }
    },
    [loadAdminOverview, loadPublic, persistSelectedCalendarId, route, selectedCalendarId]
  );

  // Route legacy ?invite= query links to the authenticated InvitationLandingPage
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteQuery = params.get('invite');
    if (inviteQuery && inviteQuery.trim()) {
      const cleanToken = inviteQuery.trim();
      savePendingInvite(cleanToken);
      setInviteToken(cleanToken);
      setRoute('invite');
      window.history.replaceState({}, '', `/invite/${encodeURIComponent(cleanToken)}`);
    } else if (initialLoc.inviteToken) {
      savePendingInvite(initialLoc.inviteToken);
    }
    void checkAuthAndInit();
    // Run initial session & route bootstrap once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to Supabase auth token refreshes, sign-outs, and password recovery links
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    void ensureSupabaseClient().then((sb) => {
      if (!active || !sb) return;
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          void navigate('reset-password');
          return;
        }
        if (event === 'TOKEN_REFRESHED' && session?.access_token) {
          void syncSupabaseSessionCookie(session.access_token, true)
            .then(() => fetchAuthStatus())
            .then((status) => {
              if (active) {
                setAuthStatus(status);
                setAuthError(status.authError || null);
              }
            })
            .catch(() => {});
        } else if (event === 'SIGNED_OUT') {
          setAdminToken(null);
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [navigate]);

  // Loop-free authentication & workspace redirects
  useEffect(() => {
    if (authChecking || authError) return;

    if ((route === 'login' || route === 'signup') && authStatus?.authenticated && authStatus.user) {
      const queryInvite = new URLSearchParams(window.location.search).get('inviteToken');
      const activePendingInvite =
        pendingInviteToken || queryInvite || getStoredPendingInviteToken();
      if (activePendingInvite) {
        setInviteToken(activePendingInvite);
        setRoute('invite');
        const targetInvitePath = `/invite/${encodeURIComponent(activePendingInvite)}`;
        if (window.location.pathname !== targetInvitePath) {
          window.history.replaceState({}, '', targetInvitePath);
        }
        return;
      }

      const targetTab = intendedAdminTab || 'overview';
      setAdminTab(targetTab);
      setRoute('workspace');
      const targetPath = buildPathForRoute('workspace', targetTab, selectedCalendarId);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== targetPath) {
        window.history.replaceState({}, '', targetPath);
      }
      return;
    }

    if ((route === 'admin' || route === 'workspace') && (!authStatus?.authenticated || !authStatus.user)) {
      setIntendedAdminTab(adminTab);
      setRoute('login');
      if (window.location.pathname !== '/login') {
        window.history.replaceState({}, '', '/login');
      }
    }
  }, [
    adminTab,
    authChecking,
    authError,
    authStatus,
    intendedAdminTab,
    pendingInviteToken,
    route,
    selectedCalendarId,
  ]);

  const markDoorOpened = (dayNumber: number) => {
    setOpenedDoors((prev) => {
      if (prev.includes(dayNumber)) return prev;
      const next = [...prev, dayNumber];
      try {
        localStorage.setItem(OPENED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const handleSelectPublicDay = (day: PublicCalendarDay) => {
    if (!day.is_unlocked) {
      notify(`Door ${day.day_number} opens on ${day.scheduled_date}.`, 'info');
      return;
    }
    if (!day.is_available) {
      notify(`Today's memory for Day ${day.day_number} is still being wrapped.`, 'info');
      return;
    }
    markDoorOpened(day.day_number);
    setSelectedDay(day);
  };

  const availableDays = useMemo(
    () => (publicData?.days || []).filter((d) => d.is_available),
    [publicData]
  );

  const todayAvailableDay = useMemo(
    () => availableDays.find((d) => d.is_today) || null,
    [availableDays]
  );

  const handleToggleMusic = () => {
    const next = musicBox.toggle();
    setIsMusicPlaying(next);
  };

  // Refresh public calendar view when switching into /calendar or /memories
  useEffect(() => {
    if (route === 'calendar' || route === 'memories') {
      void loadPublic(selectedCalendarId || undefined);
    }
  }, [loadPublic, route, selectedCalendarId]);

  // Keep HTML document title strictly private unless an authorized calendar is open
  useEffect(() => {
    const isAuthorizedCal =
      (route === 'calendar' || route === 'memories') &&
      Boolean(publicData && !publicData.requires_access && publicData.calendar?.calendar_title);
    if (isAuthorizedCal && publicData?.calendar?.calendar_title) {
      document.title = `${publicData.calendar.calendar_title} · 24 Little Moments`;
    } else if (route !== 'memory-wall') {
      document.title = DEFAULT_DOCUMENT_TITLE;
    }
  }, [publicData, route]);

  const handleLogout = async () => {
    savePendingInvite(null);
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    await logoutAdmin();
    persistSelectedCalendarId('');
    setOpenedDoors([]);
    setPublicData(null);
    setPublicError(null);
    setSelectedDay(null);
    try {
      localStorage.removeItem(OPENED_STORAGE_KEY);
      localStorage.removeItem(LAST_USER_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : null
    );
    setAdminStats(null);
    setAdminSettings(null);
    setAdminDays([]);
    setCalendars([]);
    setWorkspaceData(null);
    setAdminTheme(null);
    setDesignDirty(false);
    notify('Signed out.', 'info');
    await navigate('login', 'overview', '', null, null);
  };

  const handlePostAuthRedirect = async () => {
    const urlCal = new URLSearchParams(window.location.search).get('calendarId')?.trim() || '';
    await checkAuthAndInit(urlCal || '');
    const queryInvite = new URLSearchParams(window.location.search).get('inviteToken');
    const activePendingInvite =
      pendingInviteToken || queryInvite || getStoredPendingInviteToken();
    if (activePendingInvite) {
      savePendingInvite(activePendingInvite);
      await navigate('invite', 'overview', undefined, activePendingInvite);
      return;
    }

    await navigate('workspace', intendedAdminTab || 'overview');
  };

  const activeStudioCalendarId =
    selectedCalendarId || adminSettings?.id || calendars[0]?.id || '';

  const handleAdminDeleteDay = async (day: CalendarDayAdmin) => {
    const ok = await confirm({
      title: `Reset Day ${day.day_number}?`,
      description:
        'This deletes the uploaded photograph and clears the daily message for this door.',
      confirmLabel: 'Delete Content',
      destructive: true,
    });
    if (!ok) return;
    try {
      await resetAdminDay(day.day_number, activeStudioCalendarId || undefined);
      await loadAdminOverview(activeStudioCalendarId || undefined);
      await loadPublic(activeStudioCalendarId || undefined);
      notify(`Day ${day.day_number} cleared.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleAdminDeletePhoto = async (day: CalendarDayAdmin) => {
    const ok = await confirm({
      title: `Delete Photo from Day ${day.day_number}?`,
      description: 'This removes the stored image file permanently.',
      confirmLabel: 'Delete Photo',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteAdminDayPhoto(day.day_number, activeStudioCalendarId || undefined);
      await loadAdminOverview(activeStudioCalendarId || undefined);
      await loadPublic(activeStudioCalendarId || undefined);
      notify(`Day ${day.day_number} photograph removed.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Standalone Memory Wall Viewer (/memory-wall/:id)
  // ---------------------------------------------------------------------------
  if (route === 'memory-wall' && selectedMemoryWallId) {
    return (
      <MemoryWallViewerPage
        wallId={selectedMemoryWallId}
        isAuthenticated={Boolean(authStatus?.authenticated && authStatus?.user)}
        onBackWorkspace={() => {
          if (authStatus?.authenticated && authStatus?.user) {
            void navigate('workspace', 'my-memory-walls');
          } else {
            void navigate('home');
          }
        }}
        onManageWall={(wallId) => {
          setMemoryWallStudioSection('entries');
          void navigate('workspace', 'memory-wall-studio', undefined, null, wallId);
        }}
        onNavigateLogin={() => void navigate('login')}
        onNavigateSignUp={() => void navigate('signup')}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Invitation Landing Route (/invite/:token)
  // ---------------------------------------------------------------------------
  if (route === 'invite') {
    const activeToken = inviteToken || pendingInviteToken || '';
    const goInviteAuth = async (target: 'login' | 'signup') => {
      if (activeToken) {
        savePendingInvite(activeToken);
      }
      if (authStatus?.authenticated) {
        const sb = getSupabaseClient();
        if (sb) await sb.auth.signOut().catch(() => null);
        await logoutAdmin().catch(() => null);
        setAuthStatus((prev) =>
          prev ? { ...prev, authenticated: false, user: null } : null
        );
      }
      await navigate(target, 'overview', undefined, activeToken || null);
    };

    return (
      <InvitationLandingPage
        token={activeToken}
        authChecking={authChecking}
        isAuthenticated={Boolean(authStatus?.authenticated && authStatus?.user)}
        user={authStatus?.user || null}
        onAccepted={async (accepted) => {
          savePendingInvite(null);
          setInviteToken(null);
          if (accepted.resourceType === 'memory_wall' && accepted.memoryWallId) {
            await checkAuthAndInit();
            await navigate('memory-wall', 'overview', undefined, null, accepted.memoryWallId);
            return;
          }
          const targetId = accepted.calendarId || selectedCalendarId || undefined;
          if (accepted.calendarId) {
            persistSelectedCalendarId(accepted.calendarId);
          }
          await checkAuthAndInit(targetId);
          await loadPublic(targetId);
          await navigate('calendar', 'overview', targetId, null);
        }}
        onNavigateLogin={() => void goInviteAuth('login')}
        onNavigateSignUp={() => void goInviteAuth('signup')}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Authentication Routes (/login, /forgot-password, /reset-password, /signup)
  // ---------------------------------------------------------------------------
  if (
    route === 'login' ||
    route === 'forgot-password' ||
    route === 'reset-password'
  ) {
    if (authChecking && route === 'login') {
      return (
        <div
          className="min-h-screen flex items-center justify-center px-4"
          style={{ backgroundColor: 'var(--app-background)' }}
        >
          <p className="font-serif-display text-2xl" style={{ color: 'var(--app-muted)' }}>
            Checking session...
          </p>
        </div>
      );
    }
    const authMode: AuthPageMode =
      route === 'forgot-password'
        ? 'forgot'
        : route === 'reset-password'
        ? 'reset'
        : 'login';
    return (
      <LoginPage
        mode={authMode}
        needsSetup={Boolean(authStatus?.needsSetup)}
        supabaseConfigured={Boolean(authStatus?.supabaseConfigured)}
        hasPendingInvite={Boolean(pendingInviteToken)}
        onAuthenticated={handlePostAuthRedirect}
        onNavigateSignUp={() => void navigate('signup')}
        onNavigateMode={(nextMode) => {
          if (nextMode === 'forgot') void navigate('forgot-password');
          else if (nextMode === 'reset') void navigate('reset-password');
          else void navigate('login');
        }}
        onBackHome={() => {
          savePendingInvite(null);
          void navigate('home', 'overview', undefined, null);
        }}
      />
    );
  }

  if (route === 'signup') {
    const queryInvite =
      new URLSearchParams(window.location.search).get('inviteToken') ||
      new URLSearchParams(window.location.search).get('invite') ||
      undefined;
    const effectiveSignUpInvite =
      queryInvite || pendingInviteToken || getStoredPendingInviteToken() || undefined;
    return (
      <SignUpPage
        inviteToken={effectiveSignUpInvite}
        onRegistered={async ({ requiresEmailVerification }) => {
          if (!requiresEmailVerification) {
            await handlePostAuthRedirect();
          }
        }}
        onNavigateLogin={() => void navigate('login')}
        onBackHome={() => {
          savePendingInvite(null);
          void navigate('home', 'overview', undefined, null);
        }}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Personal Workspace & Studio Routes (/workspace/*, /admin/*)
  // ---------------------------------------------------------------------------
  if (route === 'admin' || route === 'workspace') {
    if (authChecking) {
      return (
        <div
          className="min-h-screen flex items-center justify-center"
          style={{ backgroundColor: 'var(--app-background)' }}
        >
          <p className="font-serif-display text-2xl" style={{ color: 'var(--app-muted)' }}>
            Loading Personal Workspace...
          </p>
        </div>
      );
    }

    if (authError) {
      return (
        <div
          className="min-h-screen flex items-center justify-center px-4"
          style={{ backgroundColor: 'var(--app-background)' }}
        >
          <div className="max-w-md w-full app-surface p-8 text-center">
            <h1 className="font-serif-display text-3xl" style={{ color: 'var(--app-text)' }}>
              Unable to Verify Session
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--app-muted)' }}>
              {authError}
            </p>
            <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={() => void checkAuthAndInit()}
                className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium"
              >
                Retry Verification
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  void navigate('login');
                }}
                className="app-btn-secondary min-h-[44px] px-5 py-2.5 text-sm font-medium"
              >
                Go to Sign In
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (!authStatus?.authenticated || !authStatus.user) {
      return (
        <LoginPage
          mode="login"
          needsSetup={Boolean(authStatus?.needsSetup)}
          supabaseConfigured={Boolean(authStatus?.supabaseConfigured)}
          onAuthenticated={handlePostAuthRedirect}
          onNavigateSignUp={() => void navigate('signup')}
          onNavigateMode={(nextMode) => {
            if (nextMode === 'forgot') void navigate('forgot-password');
            else if (nextMode === 'reset') void navigate('reset-password');
            else void navigate('login');
          }}
          onBackHome={() => void navigate('home')}
        />
      );
    }

    const activeSummary = calendars.find((c) => c.id === activeStudioCalendarId);
    const hasActiveCalendar = Boolean(activeStudioCalendarId && activeSummary && adminSettings);
    const isPlatformAdmin = authStatus.user.role === 'admin';
    const isCalendarAdmin = Boolean(activeSummary?.is_owner);
    const canEditContent = Boolean(activeSummary?.is_owner || activeSummary?.can_edit_content);
    const canCustomizeTheme = Boolean(
      activeSummary?.is_owner || adminCanCustomizeTheme || activeSummary?.can_customize_theme
    );

    const ownedCalendars = workspaceData?.ownedCalendars || calendars.filter((c) => c.is_owner);
    const sharedCalendars = workspaceData?.sharedCalendars || calendars.filter((c) => !c.is_owner);
    const ownedMemoryWalls = workspaceData?.ownedMemoryWalls || [];
    const sharedMemoryWalls = workspaceData?.sharedMemoryWalls || [];
    const hasOwnedResources = ownedCalendars.length > 0 || ownedMemoryWalls.length > 0;

    const isAllowedTab = (tab: AdminTab): boolean => {
      if (
        tab === 'overview' ||
        tab === 'my-calendars' ||
        tab === 'my-memory-walls' ||
        tab === 'shared' ||
        tab === 'account'
      ) {
        return true;
      }
      if (tab === 'memory-wall-studio') return Boolean(selectedMemoryWallId);
      if (tab === 'brand-studio') return isPlatformAdmin;
      if (tab === 'invitations') return hasOwnedResources || isCalendarAdmin;
      if (!hasActiveCalendar) return false;
      if (tab === 'calendar' || tab === 'gallery') return true;
      if (tab === 'photos' || tab === 'messages') return canEditContent;
      if (tab === 'design') return canCustomizeTheme || isCalendarAdmin;
      if (tab === 'family' || tab === 'settings') return isCalendarAdmin;
      return false;
    };

    const effectiveTab: AdminTab = isAllowedTab(adminTab) ? adminTab : 'overview';

    return (
      <div
        className="min-h-screen flex flex-col lg:flex-row"
        style={{ backgroundColor: 'var(--app-background)', color: 'var(--app-text)' }}
      >
        <AdminSidebar
          activeTab={effectiveTab}
          user={authStatus.user}
          mobileOpen={adminMobileOpen}
          calendars={calendars}
          selectedCalendarId={activeStudioCalendarId}
          hasOwnedResources={hasOwnedResources}
          canCustomizeTheme={canCustomizeTheme}
          canCreateCalendar
          onSelectCalendar={(calId) => void handleSelectCalendar(calId, 'calendar')}
          onOpenCreateCalendar={() => setCreateCalendarModalOpen(true)}
          onOpenCreateMemoryWall={() => setCreateMemoryWallModalOpen(true)}
          onCloseMobile={() => setAdminMobileOpen(false)}
          onSelectTab={(tab) => void selectAdminTab(tab)}
          onOpenShareModal={() => setShareModalOpen(true)}
          onViewCalendar={() => {
            void loadPublic(activeStudioCalendarId || undefined);
            void navigate('calendar', 'overview', activeStudioCalendarId || undefined);
          }}
          onLogout={handleLogout}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Mobile Workspace Header */}
          <div
            className="lg:hidden sticky top-0 z-30 h-14 backdrop-blur-md border-b px-4 flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--app-surface)',
              borderColor: 'var(--app-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setAdminMobileOpen(true)}
              aria-label="Open workspace navigation"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center"
              style={{ color: 'var(--app-text)' }}
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-serif-display text-xl truncate" style={{ color: 'var(--app-text)' }}>
              {adminSettings?.calendar_title || 'My Workspace'}
            </span>
            {isCalendarAdmin && hasActiveCalendar ? (
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                aria-label="Share My Advent Calendar"
                className="app-btn-primary min-h-[40px] px-3 text-xs font-medium flex items-center gap-1.5 shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void selectAdminTab('overview')}
                className="text-xs font-medium min-h-[44px] px-2"
                style={{ color: 'var(--app-primary)' }}
              >
                Workspace
              </button>
            )}
          </div>

          <main className="flex-1 p-5 sm:p-8 lg:p-10 max-w-7xl w-full mx-auto">
            {editingDay && canEditContent ? (
              <DailyContentEditor
                calendarId={activeStudioCalendarId}
                day={editingDay}
                onBack={() => setEditingDay(null)}
                onSaved={async () => {
                  await loadAdminOverview(activeStudioCalendarId);
                  await loadPublic(activeStudioCalendarId);
                }}
              />
            ) : effectiveTab === 'overview' ? (
              <WorkspaceOverview
                user={authStatus.user}
                ownedCalendars={ownedCalendars}
                sharedCalendars={sharedCalendars}
                ownedMemoryWalls={ownedMemoryWalls}
                sharedMemoryWalls={sharedMemoryWalls}
                recentActivity={workspaceData?.recentActivity || adminActivity}
                activeCalendarSettings={adminSettings}
                activeCalendarStats={adminStats}
                onCreateCalendar={() => setCreateCalendarModalOpen(true)}
                onCreateMemoryWall={() => setCreateMemoryWallModalOpen(true)}
                onNavigateTab={(tab) => void selectAdminTab(tab)}
                onSelectCalendar={(calId, tab) => void handleSelectCalendar(calId, tab)}
                onOpenCalendarViewer={(calId) => {
                  persistSelectedCalendarId(calId);
                  void loadPublic(calId);
                  void navigate('calendar', 'overview', calId);
                }}
                onManageMemoryWall={(wallId) => {
                  setMemoryWallStudioSection('entries');
                  void selectAdminTab('memory-wall-studio', wallId);
                }}
                onOpenMemoryWallViewer={(wallId) =>
                  void navigate('memory-wall', 'overview', undefined, null, wallId)
                }
              />
            ) : effectiveTab === 'my-calendars' ||
              effectiveTab === 'my-memory-walls' ||
              effectiveTab === 'shared' ? (
              <WorkspaceResourcesView
                mode={effectiveTab}
                ownedCalendars={ownedCalendars}
                sharedCalendars={sharedCalendars}
                ownedMemoryWalls={ownedMemoryWalls}
                sharedMemoryWalls={sharedMemoryWalls}
                onCreateCalendar={() => setCreateCalendarModalOpen(true)}
                onCreateMemoryWall={() => setCreateMemoryWallModalOpen(true)}
                onOpenCalendarViewer={(calId) => {
                  persistSelectedCalendarId(calId);
                  void loadPublic(calId);
                  void navigate('calendar', 'overview', calId);
                }}
                onSelectCalendar={(calId, tab) => void handleSelectCalendar(calId, tab)}
                onOpenMemoryWallViewer={(wallId) =>
                  void navigate('memory-wall', 'overview', undefined, null, wallId)
                }
                onManageMemoryWall={(wallId, sec = 'entries') => {
                  setMemoryWallStudioSection(sec);
                  void selectAdminTab('memory-wall-studio', wallId);
                }}
                onRefreshWorkspace={async () => {
                  await Promise.all([loadWorkspaceOnly(), loadAdminOverview(activeStudioCalendarId || '')]);
                }}
              />
            ) : effectiveTab === 'memory-wall-studio' && selectedMemoryWallId ? (
              <MemoryWallStudio
                wallId={selectedMemoryWallId}
                initialSection={memoryWallStudioSection}
                onBack={() => void selectAdminTab('my-memory-walls')}
                onOpenViewer={(wallId) =>
                  void navigate('memory-wall', 'overview', undefined, null, wallId)
                }
                onDeleted={async () => {
                  setSelectedMemoryWallId(null);
                  await loadWorkspaceOnly();
                  await selectAdminTab('my-memory-walls', null);
                }}
                onWorkspaceChanged={loadWorkspaceOnly}
              />
            ) : effectiveTab === 'calendar' ? (
              <CalendarManager
                days={adminDays}
                onEditDay={(day) => {
                  if (canEditContent) setEditingDay(day);
                  else notify('Viewer access cannot edit days.', 'info');
                }}
                onDeleteDay={async (day) => {
                  if (!isCalendarAdmin) {
                    notify('Only the calendar owner can reset days.', 'error');
                    return;
                  }
                  await handleAdminDeleteDay(day);
                }}
              />
            ) : effectiveTab === 'photos' && canEditContent ? (
              <PhotoUploader
                calendarId={activeStudioCalendarId}
                days={adminDays}
                onUploaded={async () => {
                  await loadAdminOverview(activeStudioCalendarId);
                  await loadPublic(activeStudioCalendarId);
                }}
              />
            ) : effectiveTab === 'gallery' ? (
              <AdminGalleryView
                days={adminDays}
                onEditDay={(day) => {
                  if (canEditContent) setEditingDay(day);
                }}
                onDeletePhoto={async (day) => {
                  if (!isCalendarAdmin) {
                    notify('Only the calendar owner can delete photos.', 'error');
                    return;
                  }
                  await handleAdminDeletePhoto(day);
                }}
                onGoToUpload={() => void selectAdminTab(canEditContent ? 'photos' : 'calendar')}
              />
            ) : effectiveTab === 'messages' && canEditContent ? (
              <MessagesManager
                calendarId={activeStudioCalendarId}
                days={adminDays}
                onDayUpdated={async () => {
                  await loadAdminOverview(activeStudioCalendarId);
                  await loadPublic(activeStudioCalendarId);
                }}
              />
            ) : effectiveTab === 'design' && adminSettings ? (
              <DesignThemesPanel
                calendarId={activeStudioCalendarId}
                settings={adminSettings}
                savedTheme={
                  adminTheme ||
                  buildDefaultThemeConfig('elegant-christmas', activeStudioCalendarId)
                }
                canCustomize={canCustomizeTheme}
                onDirtyChange={setDesignDirty}
                onThemeSaved={async (updated) => {
                  setAdminTheme(updated);
                  setDesignDirty(false);
                  await loadAdminOverview(activeStudioCalendarId);
                  await loadPublic(activeStudioCalendarId);
                }}
              />
            ) : effectiveTab === 'brand-studio' && isPlatformAdmin ? (
              <AppearanceBrandStudioPanel />
            ) : effectiveTab === 'invitations' && (hasOwnedResources || isCalendarAdmin) ? (
              <FamilyInvitationsManager
                calendarId={isCalendarAdmin ? activeStudioCalendarId : undefined}
                calendarTitle={adminSettings?.calendar_title}
                babyName={adminSettings?.baby_name}
                ownedCalendars={ownedCalendars}
                ownedMemoryWalls={ownedMemoryWalls}
                onChanged={() => void loadAdminOverview(activeStudioCalendarId || '')}
              />
            ) : effectiveTab === 'family' && isCalendarAdmin && hasActiveCalendar ? (
              <FamilyMembersManager
                calendarId={activeStudioCalendarId}
                isOwner={isCalendarAdmin}
                onChanged={() => void loadAdminOverview(activeStudioCalendarId)}
                onOwnershipTransferred={async () => {
                  await loadAdminOverview('');
                  await selectAdminTab('my-calendars');
                }}
                onGoToInvitations={() => void selectAdminTab('invitations')}
              />
            ) : effectiveTab === 'settings' && isCalendarAdmin && adminSettings ? (
              <SettingsPanel
                calendarId={activeStudioCalendarId}
                settings={adminSettings}
                isOwner={isCalendarAdmin}
                onSettingsSaved={async (updated) => {
                  setAdminSettings(updated);
                  await loadAdminOverview(activeStudioCalendarId);
                  await loadPublic(activeStudioCalendarId);
                }}
                onCalendarDeleted={async () => {
                  persistSelectedCalendarId('');
                  await loadAdminOverview('');
                  await selectAdminTab('my-calendars');
                }}
                onOpenDesignThemes={() => void selectAdminTab('design')}
                onOpenInvitations={() => void selectAdminTab('invitations')}
                onOpenAccountSettings={() => void selectAdminTab('account')}
              />
            ) : effectiveTab === 'account' ? (
              <AccountSettingsPanel
                user={authStatus.user}
                onUserUpdated={(updatedUser) => {
                  setAuthStatus((prev) =>
                    prev ? { ...prev, user: updatedUser } : prev
                  );
                }}
                onLogout={handleLogout}
              />
            ) : (
              <div className="py-12 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
                Loading workspace...
              </div>
            )}
          </main>
        </div>

        <ShareCalendarModal
          open={shareModalOpen}
          calendarId={activeStudioCalendarId}
          calendarTitle={adminSettings?.calendar_title || '24 Little Moments'}
          babyName={adminSettings?.baby_name || ''}
          onClose={() => setShareModalOpen(false)}
          onInvitationCreated={() => void loadAdminOverview(activeStudioCalendarId)}
        />

        <CreateCalendarModal
          open={createCalendarModalOpen}
          onClose={() => setCreateCalendarModalOpen(false)}
          onCreated={async (created) => {
            setDesignDirty(false);
            setEditingDay(null);
            persistSelectedCalendarId(created.calendar.id);
            const studioRoute: AppRoute = route === 'admin' ? 'admin' : 'workspace';
            const nextUrl = buildPathForRoute(studioRoute, 'design', created.calendar.id);
            window.history.replaceState({}, '', nextUrl);
            setAdminTab('design');
            await Promise.all([
              loadAdminOverview(created.calendar.id),
              loadPublic(created.calendar.id),
            ]);
          }}
        />

        <CreateMemoryWallModal
          open={createMemoryWallModalOpen}
          onClose={() => setCreateMemoryWallModalOpen(false)}
          onCreated={async (createdWall) => {
            setMemoryWallStudioSection('entries');
            await loadWorkspaceOnly();
            await selectAdminTab('memory-wall-studio', createdWall.id);
          }}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Generic Platform Landing (/) & Authorized Calendar / Memory Views
  // ---------------------------------------------------------------------------
  const isHomeRoute = route === 'home';
  const isAuthorizedCalendarView =
    !isHomeRoute &&
    Boolean(publicData && !publicData.requires_access && publicData.calendar?.id);

  const calendarMeta = isAuthorizedCalendarView ? publicData?.calendar : undefined;
  const activePublicTheme = isAuthorizedCalendarView ? publicData?.theme : undefined;
  const isDarkTheme = Boolean(activePublicTheme?.custom_design_settings?.isDark);
  const titleFontFamily = activePublicTheme
    ? FONT_FAMILY_MAP[activePublicTheme.typography_settings?.titleFont || 'cormorant']
    : 'var(--app-heading-font)';
  const bodyFontFamily = activePublicTheme
    ? FONT_FAMILY_MAP[activePublicTheme.typography_settings?.bodyFont || 'plus-jakarta']
    : 'var(--app-body-font)';

  const fallbackSnow = isAuthorizedCalendarView ? Boolean(calendarMeta?.snow_enabled ?? true) : true;
  const effectiveEffects: BackgroundEffectsSettings = activePublicTheme?.background_effects
    ? activePublicTheme.background_effects
    : {
        enabled: fallbackSnow,
        snow: fallbackSnow,
        stars: false,
        bokeh: false,
        particles: false,
        intensity: 'subtle',
        pattern: 'none',
        patternOpacity: 0,
      };

  return (
    <div
      className={`${isAuthorizedCalendarView ? 'calendar-scope ' : ''}min-h-screen flex flex-col relative overflow-x-hidden`}
      style={
        {
          fontFamily: bodyFontFamily,
          backgroundColor: activePublicTheme?.background_color || 'var(--app-background)',
          color: activePublicTheme?.typography_settings?.titleColor || 'var(--app-text)',
          '--calendar-heading-font': titleFontFamily,
          '--calendar-body-font': bodyFontFamily,
        } as CSSProperties
      }
    >
      {isAuthorizedCalendarView && <ThemeBackgroundLayer theme={activePublicTheme} />}
      <ThemeEffectsCanvas
        effects={effectiveEffects}
        accentColor={activePublicTheme?.typography_settings?.accentColor || '#C4A477'}
        isDark={isDarkTheme}
      />

      <Header
        title={
          isAuthorizedCalendarView
            ? calendarMeta?.calendar_title || '24 Little Moments'
            : '24 Little Moments'
        }
        activeRoute={route}
        onNavigate={(next) => void navigate(next)}
        musicEnabled={isAuthorizedCalendarView ? Boolean(calendarMeta?.music_enabled ?? true) : true}
        isMusicPlaying={isMusicPlaying}
        onToggleMusic={handleToggleMusic}
        isAuthenticated={Boolean(authStatus?.authenticated)}
        userRole={authStatus?.user?.role || null}
        onLogout={handleLogout}
        theme={activePublicTheme}
      />

      <main className="flex-1 relative z-20">
        {isHomeRoute ? (
          <PlatformLandingPage
            isAuthenticated={Boolean(authStatus?.authenticated && authStatus?.user)}
            onSignIn={() => void navigate('login')}
            onSignUp={() => void navigate('signup')}
            onOpenWorkspace={() => void navigate('workspace', 'overview')}
          />
        ) : publicError ? (
          <div className="max-w-lg mx-auto my-16 px-4 text-center">
            <div className="app-surface p-8 backdrop-blur-md">
              <h1 className="font-serif-display text-3xl" style={{ color: 'var(--app-text)' }}>
                Unable to Load Calendar
              </h1>
              <p className="mt-2 text-sm" style={{ color: 'var(--app-muted)' }}>
                {publicError}
              </p>
              <button
                type="button"
                onClick={() => void loadPublic()}
                className="app-btn-primary mt-5 min-h-[44px] px-5 py-2 text-sm font-medium"
              >
                Try Again
              </button>
            </div>
          </div>
        ) : publicLoading && !publicData ? (
          <div className="min-h-[65vh] flex items-center justify-center px-4">
            <p className="font-serif-display text-2xl" style={{ color: 'var(--app-muted)' }}>
              Loading...
            </p>
          </div>
        ) : !isAuthorizedCalendarView ? (
          publicData?.requires_access &&
          publicData.access_mode === 'password' &&
          Boolean(publicData.calendar?.id || selectedCalendarId) ? (
            <FamilyAccessGate
              calendarTitle="Private Advent Calendar"
              babyName=""
              accessMode={publicData.access_mode}
              publicEnabled={publicData.public_calendar_enabled}
              accessReason={publicData.access_reason}
              onUnlockPassword={async (pw) => {
                const targetId = publicData.calendar?.id || selectedCalendarId;
                await unlockWithFamilyPassword(pw, targetId || undefined);
                await loadPublic(targetId || undefined);
              }}
              onGoToLogin={() => void navigate('login')}
              onGoToSignUp={() => void navigate('signup')}
            />
          ) : (
            <AccessDeniedPage
              variant="calendar"
              reason={
                publicData?.access_reason ||
                (authStatus?.authenticated ? 'no_calendar' : 'invite_required')
              }
              isAuthenticated={Boolean(authStatus?.authenticated && authStatus?.user)}
              onNavigateLogin={() =>
                authStatus?.authenticated
                  ? void navigate('workspace', 'overview')
                  : void navigate('login')
              }
              onNavigateSignUp={() => void navigate('signup')}
              onBackHome={() => void navigate('home')}
            />
          )
        ) : route === 'memories' ? (
          <PhotoGallery
            days={publicData?.days || []}
            babyName={calendarMeta?.baby_name}
            loading={publicLoading}
            theme={activePublicTheme}
            onOpenMemory={(day) => setSelectedDay(day)}
            onBackToCalendar={() => void navigate('calendar')}
          />
        ) : (
          <>
            <HeroSection
              babyName={calendarMeta?.baby_name || ''}
              calendarYear={calendarMeta?.calendar_year || 2026}
              heroTitle={calendarMeta?.hero_title || 'A Little Surprise Every Day'}
              heroSubtitle={
                calendarMeta?.hero_subtitle ||
                '24 days. 24 little memories. One beautiful story.'
              }
              timezone={calendarMeta?.timezone || 'Europe/Bucharest'}
              countdownVisible={Boolean(calendarMeta?.countdown_visible ?? true)}
              todayAvailableNumber={todayAvailableDay?.day_number || null}
              theme={activePublicTheme}
              onOpenToday={() =>
                todayAvailableDay && handleSelectPublicDay(todayAvailableDay)
              }
              onExploreCalendar={() => {
                document
                  .getElementById('advent-grid')
                  ?.scrollIntoView({ behavior: 'smooth' });
              }}
            />

            <AdventCalendar
              days={publicData?.days || []}
              openedDayNumbers={openedDoors}
              loading={publicLoading}
              theme={activePublicTheme}
              onSelectDay={handleSelectPublicDay}
            />
          </>
        )}
      </main>

      <footer
        className="relative z-20 border-t backdrop-blur-md py-6 px-4 sm:px-6 transition-colors"
        style={{
          borderColor: activePublicTheme?.tile_settings?.borderColor || 'var(--app-border)',
          backgroundColor: activePublicTheme
            ? isDarkTheme
              ? 'rgba(13, 30, 24, 0.86)'
              : 'rgba(250, 248, 243, 0.88)'
            : 'var(--app-surface-tint)',
        }}
      >
        <div
          className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs"
          style={{
            color:
              activePublicTheme?.typography_settings?.subtitleColor || 'var(--app-muted)',
          }}
        >
          <p>
            {isAuthorizedCalendarView
              ? `${calendarMeta?.calendar_title || '24 Little Moments'} · ${calendarMeta?.calendar_year || 2026}`
              : '24 Little Moments · Private Family Advent Calendars & Memory Walls'}
          </p>
          <div className="flex items-center gap-4">
            {isAuthorizedCalendarView ? (
              <button
                type="button"
                onClick={() => void navigate('memories')}
                className="hover:opacity-80 transition-opacity"
              >
                Our Little Memories
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void navigate('home')}
                className="hover:opacity-80 transition-opacity"
              >
                Home
              </button>
            )}
            <span aria-hidden="true">·</span>
            {authStatus?.authenticated ? (
              <button
                type="button"
                onClick={() => void navigate('workspace')}
                className="hover:opacity-80 transition-opacity"
              >
                My Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void navigate('login')}
                className="hover:opacity-80 transition-opacity"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </footer>

      {isAuthorizedCalendarView && (
        <PhotoModal
          day={selectedDay}
          availableDays={availableDays}
          babyName={calendarMeta?.baby_name}
          theme={activePublicTheme}
          onClose={() => setSelectedDay(null)}
          onNavigateDay={(d) => {
            markDoorOpened(d.day_number);
            setSelectedDay(d);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <OverlayHistoryProvider>
        <GlobalAppearanceProvider>
          <AppContent />
        </GlobalAppearanceProvider>
      </OverlayHistoryProvider>
    </ToastProvider>
  );
}
