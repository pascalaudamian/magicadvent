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
  UserRole,
} from './types/calendar';
import {
  deleteAdminDayPhoto,
  fetchAdminOverview,
  fetchAuthStatus,
  fetchCalendars,
  fetchPublicCalendar,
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
  THEME_PRESETS,
  buildDefaultThemeConfig,
  mergeThemeConfig,
} from './lib/themes';
import { ToastProvider, useToast } from './components/ToastContext';
import { GlobalAppearanceProvider } from './components/GlobalAppearanceContext';
import { ThemeBackgroundLayer } from './components/ThemeBackgroundLayer';
import { ThemeEffectsCanvas } from './components/ThemeEffectsCanvas';
import { Header, type AppRoute } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { AdventCalendar } from './components/AdventCalendar';
import { PhotoModal } from './components/PhotoModal';
import { PhotoGallery } from './components/PhotoGallery';
import { FamilyAccessGate } from './components/FamilyAccessGate';
import { LoginPage, type AuthPageMode } from './components/LoginPage';
import { SignUpPage } from './components/SignUpPage';
import { InvitationLandingPage } from './components/InvitationLandingPage';
import { AccessDeniedPage } from './components/AccessDeniedPage';
import { AdminSidebar, type AdminTab } from './components/admin/AdminSidebar';
import { AdminDashboard } from './components/admin/AdminDashboard';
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

const OPENED_STORAGE_KEY = 'lm_opened_doors_v1';
const CALENDAR_STORAGE_KEY = 'lm_selected_calendar_id';
const PENDING_INVITE_STORAGE_KEY = 'lm_pending_invite_token';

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
}

const ADMIN_PATH_TO_TAB: Record<string, AdminTab> = {
  '': 'overview',
  overview: 'overview',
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

function canAccessStudio(role?: UserRole | null): boolean {
  return role === 'admin' || role === 'parent' || role === 'editor';
}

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
    return { route: 'login', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/signup') {
    return { route: 'signup', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/forgot-password') {
    return { route: 'forgot-password', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/reset-password') {
    return { route: 'reset-password', adminTab: 'overview', inviteToken: null };
  }
  if (clean.startsWith('/invite/')) {
    const tokenPart = clean.slice('/invite/'.length).split('/')[0] || '';
    return {
      route: 'invite',
      adminTab: 'overview',
      inviteToken: tokenPart ? decodeURIComponent(tokenPart) : null,
    };
  }
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    const sub = clean.slice('/admin'.length).replace(/^\/+/, '').split('/')[0] || '';
    const tab = ADMIN_PATH_TO_TAB[sub] || 'overview';
    return { route: 'admin', adminTab: tab, inviteToken: null };
  }
  if (clean === '/memories' || clean.startsWith('/memories/') || clean === '/gallery') {
    return { route: 'memories', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/calendar' || clean.startsWith('/calendar/')) {
    return { route: 'calendar', adminTab: 'overview', inviteToken: null };
  }
  return { route: 'home', adminTab: 'overview', inviteToken: null };
}

function buildPathForRoute(
  route: AppRoute,
  adminTab: AdminTab = 'overview',
  calendarId?: string,
  inviteToken?: string | null
): string {
  let base = '/';
  if (route === 'invite' && inviteToken && inviteToken.trim()) {
    return `/invite/${encodeURIComponent(inviteToken.trim())}`;
  }
  if (route === 'login') base = '/login';
  else if (route === 'signup') base = '/signup';
  else if (route === 'forgot-password') base = '/forgot-password';
  else if (route === 'reset-password') base = '/reset-password';
  else if (route === 'memories') base = '/memories';
  else if (route === 'calendar') base = '/calendar';
  else if (route === 'admin') {
    base = adminTab === 'overview' ? '/admin' : `/admin/${adminTab}`;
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
    (route === 'home' || route === 'calendar' || route === 'memories' || route === 'admin');

  if (preserveCal) {
    return `${base}?calendarId=${encodeURIComponent(calendarId.trim())}`;
  }
  return base;
}

function AppContent() {
  const { notify, confirm } = useToast();

  const initialLoc = useMemo(() => parseRoute(window.location.pathname), []);
  const [route, setRoute] = useState<AppRoute>(initialLoc.route);
  const [adminTab, setAdminTab] = useState<AdminTab>(initialLoc.adminTab);
  const [inviteToken, setInviteToken] = useState<string | null>(initialLoc.inviteToken);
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

  // Auth, Multi-Calendar & Admin state
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [intendedAdminTab, setIntendedAdminTab] = useState<AdminTab>(initialLoc.adminTab);
  const [adminMobileOpen, setAdminMobileOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [createCalendarModalOpen, setCreateCalendarModalOpen] = useState(false);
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
      inviteTokenOverride?: string | null
    ) => {
      if (
        route === 'admin' &&
        adminTab === 'design' &&
        (nextRoute !== 'admin' || nextAdminTab !== 'design')
      ) {
        const proceed = await confirmDiscardDesignIfDirty();
        if (!proceed) return;
      }

      const calForUrl =
        calendarIdOverride !== undefined ? calendarIdOverride : selectedCalendarId;
      const effectiveInvite =
        inviteTokenOverride !== undefined ? inviteTokenOverride : pendingInviteToken;
      if (nextRoute === 'invite' && effectiveInvite) {
        setInviteToken(effectiveInvite);
        savePendingInvite(effectiveInvite);
      }
      setRoute(nextRoute);
      if (nextRoute === 'admin') {
        setAdminTab(nextAdminTab);
        setEditingDay(null);
      }
      const targetPath = buildPathForRoute(nextRoute, nextAdminTab, calForUrl, effectiveInvite);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [
      adminTab,
      confirmDiscardDesignIfDirty,
      pendingInviteToken,
      route,
      savePendingInvite,
      selectedCalendarId,
    ]
  );

  const selectAdminTab = useCallback(
    async (tab: AdminTab) => {
      if (adminTab === 'design' && tab !== 'design') {
        const proceed = await confirmDiscardDesignIfDirty();
        if (!proceed) return;
      }
      setEditingDay(null);
      setAdminTab(tab);
      const targetPath = buildPathForRoute('admin', tab, selectedCalendarId);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    },
    [adminTab, confirmDiscardDesignIfDirty, selectedCalendarId]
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
      if (parsed.inviteToken || queryInvite) {
        savePendingInvite(parsed.inviteToken || queryInvite);
      }
      if (urlCal !== null) {
        persistSelectedCalendarId(urlCal);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [persistSelectedCalendarId, savePendingInvite]);

  const loadPublic = useCallback(
    async (calendarIdOverride?: string) => {
      const calId =
        calendarIdOverride !== undefined
          ? calendarIdOverride || undefined
          : selectedCalendarId || undefined;
      setPublicLoading(true);
      setPublicError(null);
      try {
        const data = await fetchPublicCalendar(calId);
        setPublicData(data);
        if (!selectedCalendarId && data.calendar?.id) {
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

  const loadAdminOverview = useCallback(
    async (calendarIdOverride?: string) => {
      const calId =
        calendarIdOverride !== undefined
          ? calendarIdOverride || undefined
          : selectedCalendarId || undefined;
      try {
        const [overview, listRes] = await Promise.all([
          fetchAdminOverview(calId),
          fetchCalendars().catch(() => ({ calendars: [] as CalendarSummary[] })),
        ]);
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
        setCalendars(listRes.calendars || []);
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
    async (nextCalendarId: string) => {
      if (!nextCalendarId || nextCalendarId === selectedCalendarId) return;
      const proceed = await confirmDiscardDesignIfDirty();
      if (!proceed) return;

      setEditingDay(null);
      persistSelectedCalendarId(nextCalendarId);
      const nextUrl = buildPathForRoute(route, adminTab, nextCalendarId);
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
              hasFamilyAccess: canAccessStudio(synced.user.role)
                ? true
                : status.hasFamilyAccess,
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
        if (status.authenticated && canAccessStudio(status.user?.role)) {
          await loadAdminOverview(calendarIdOverride);
        }
        return status;
      } catch (err) {
        setAuthError((err as Error).message || 'Unable to verify authentication session.');
        return null;
      } finally {
        setAuthChecking(false);
      }
    },
    [loadAdminOverview]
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
    void loadPublic();
    void checkAuthAndInit();
  }, [checkAuthAndInit, initialLoc.inviteToken, loadPublic, savePendingInvite]);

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

  // Loop-free authentication & role redirects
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

      if (canAccessStudio(authStatus.user.role)) {
        const targetTab = intendedAdminTab || 'overview';
        setAdminTab(targetTab);
        setRoute('admin');
        const targetPath = buildPathForRoute('admin', targetTab, selectedCalendarId);
        const currentFull = `${window.location.pathname}${window.location.search}`;
        if (currentFull !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
      } else {
        setRoute('calendar');
        const targetCalPath = buildPathForRoute('calendar', 'overview', selectedCalendarId);
        if (`${window.location.pathname}${window.location.search}` !== targetCalPath) {
          window.history.replaceState({}, '', targetCalPath);
        }
      }
      return;
    }

    if (route === 'admin' && (!authStatus?.authenticated || !authStatus.user)) {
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

  const handleLogout = async () => {
    savePendingInvite(null);
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    await logoutAdmin();
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : null
    );
    setAdminStats(null);
    setAdminDays([]);
    setCalendars([]);
    setAdminTheme(null);
    setDesignDirty(false);
    notify('Signed out.', 'info');
    await loadPublic();
    await navigate('login', 'overview', undefined, null);
  };

  const handlePostAuthRedirect = async (authenticatedUser?: UserProfile) => {
    const freshStatus = await checkAuthAndInit();
    await loadPublic();
    const queryInvite = new URLSearchParams(window.location.search).get('inviteToken');
    const activePendingInvite =
      pendingInviteToken || queryInvite || getStoredPendingInviteToken();
    if (activePendingInvite) {
      savePendingInvite(activePendingInvite);
      await navigate('invite', 'overview', undefined, activePendingInvite);
      return;
    }

    const role = freshStatus?.user?.role || authenticatedUser?.role;
    if (canAccessStudio(role)) {
      await navigate('admin', intendedAdminTab || 'overview');
    } else {
      await navigate('calendar');
    }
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
        onAccepted={async (invitedCalendarId) => {
          savePendingInvite(null);
          setInviteToken(null);
          const targetId = invitedCalendarId || selectedCalendarId || undefined;
          if (invitedCalendarId) {
            persistSelectedCalendarId(invitedCalendarId);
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
        onRegistered={async ({ user, requiresEmailVerification }) => {
          if (!requiresEmailVerification) {
            await handlePostAuthRedirect(user);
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
  // Admin & Parent Studio Routes (/admin/*)
  // ---------------------------------------------------------------------------
  if (route === 'admin') {
    if (authChecking) {
      return (
        <div
          className="min-h-screen flex items-center justify-center"
          style={{ backgroundColor: 'var(--app-background)' }}
        >
          <p className="font-serif-display text-2xl" style={{ color: 'var(--app-muted)' }}>
            Loading Parent Studio...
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

    // Strict RBAC check: family_member cannot enter Parent Studio
    if (!canAccessStudio(authStatus.user.role)) {
      return (
        <AccessDeniedPage
          variant="admin"
          isAuthenticated
          onNavigateLogin={() => void navigate('login')}
          onBackToCalendar={() => void navigate('calendar')}
        />
      );
    }

    const activeSummary = calendars.find((c) => c.id === activeStudioCalendarId);
    const isCalendarAdmin =
      authStatus.user.role === 'admin' || Boolean(activeSummary?.is_owner);
    const canEditContent =
      isCalendarAdmin ||
      authStatus.user.role === 'editor' ||
      Boolean(activeSummary?.can_edit_content);
    const canCustomizeTheme =
      isCalendarAdmin ||
      Boolean(adminCanCustomizeTheme || activeSummary?.can_customize_theme);
    const canCreateCalendar = canAccessStudio(authStatus.user.role);

    const activeThemePreset = adminTheme
      ? THEME_PRESETS.find((t) => t.id === adminTheme.theme_id)
      : undefined;

    const isAllowedTab = (tab: AdminTab): boolean => {
      if (tab === 'overview' || tab === 'calendar' || tab === 'gallery' || tab === 'account') {
        return true;
      }
      if (tab === 'brand-studio') return authStatus?.user?.role === 'admin';
      if (tab === 'photos' || tab === 'messages') return canEditContent;
      if (tab === 'design') return canCustomizeTheme || isCalendarAdmin;
      if (tab === 'invitations' || tab === 'family' || tab === 'settings') {
        return isCalendarAdmin;
      }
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
          canCustomizeTheme={canCustomizeTheme}
          canCreateCalendar={canCreateCalendar}
          onSelectCalendar={(calId) => void handleSelectCalendar(calId)}
          onOpenCreateCalendar={() => setCreateCalendarModalOpen(true)}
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
          {/* Mobile Admin Header */}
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
              aria-label="Open admin navigation"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center"
              style={{ color: 'var(--app-text)' }}
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-serif-display text-xl truncate" style={{ color: 'var(--app-text)' }}>
              {adminSettings?.calendar_title || 'Parent Studio'}
            </span>
            {isCalendarAdmin ? (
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
                onClick={() => void navigate('calendar', 'overview', activeStudioCalendarId || undefined)}
                className="text-xs font-medium min-h-[44px] px-2"
                style={{ color: 'var(--app-primary)' }}
              >
                Calendar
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
            ) : effectiveTab === 'overview' && adminStats && adminSettings ? (
              <AdminDashboard
                stats={adminStats}
                settings={adminSettings}
                days={adminDays}
                recentActivity={adminActivity}
                serverToday={adminServerToday}
                userRole={authStatus.user.role}
                isCalendarAdmin={isCalendarAdmin}
                canEditContent={canEditContent}
                canCustomizeTheme={canCustomizeTheme}
                activeThemeName={activeThemePreset?.name}
                onNavigateTab={(tab) => void selectAdminTab(tab)}
                onEditDay={(day) => {
                  if (canEditContent) setEditingDay(day);
                }}
                onOpenShareModal={() => setShareModalOpen(true)}
                onPreviewCalendar={() => {
                  void loadPublic(activeStudioCalendarId);
                  void navigate('calendar', 'overview', activeStudioCalendarId);
                }}
              />
            ) : effectiveTab === 'calendar' ? (
              <CalendarManager
                days={adminDays}
                onEditDay={(day) => {
                  if (canEditContent) setEditingDay(day);
                  else notify('Parent view-only access cannot edit days.', 'info');
                }}
                onDeleteDay={async (day) => {
                  if (!isCalendarAdmin) {
                    notify('Only calendar administrators can reset days.', 'error');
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
                    notify('Only calendar administrators can delete photos.', 'error');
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
            ) : effectiveTab === 'brand-studio' && authStatus.user.role === 'admin' ? (
              <AppearanceBrandStudioPanel />
            ) : effectiveTab === 'invitations' && isCalendarAdmin && adminSettings ? (
              <FamilyInvitationsManager
                calendarId={activeStudioCalendarId}
                calendarTitle={adminSettings.calendar_title}
                babyName={adminSettings.baby_name}
                onChanged={() => void loadAdminOverview(activeStudioCalendarId)}
              />
            ) : effectiveTab === 'family' && isCalendarAdmin ? (
              <FamilyMembersManager
                calendarId={activeStudioCalendarId}
                onChanged={() => void loadAdminOverview(activeStudioCalendarId)}
                onGoToInvitations={() => void selectAdminTab('invitations')}
              />
            ) : effectiveTab === 'settings' && isCalendarAdmin && adminSettings ? (
              <SettingsPanel
                calendarId={activeStudioCalendarId}
                settings={adminSettings}
                onSettingsSaved={async (updated) => {
                  setAdminSettings(updated);
                  await loadAdminOverview(activeStudioCalendarId);
                  await loadPublic(activeStudioCalendarId);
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
            const nextUrl = buildPathForRoute('admin', 'design', created.calendar.id);
            window.history.replaceState({}, '', nextUrl);
            setAdminTab('design');
            await Promise.all([
              loadAdminOverview(created.calendar.id),
              loadPublic(created.calendar.id),
            ]);
          }}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Protected Private Advent Calendar (/ , /calendar , /memories)
  // ---------------------------------------------------------------------------
  const calendarMeta = publicData?.calendar;
  const activePublicTheme = publicData?.theme;
  const isDarkTheme = Boolean(activePublicTheme?.custom_design_settings?.isDark);
  const titleFontFamily =
    FONT_FAMILY_MAP[activePublicTheme?.typography_settings?.titleFont || 'cormorant'];
  const bodyFontFamily =
    FONT_FAMILY_MAP[activePublicTheme?.typography_settings?.bodyFont || 'plus-jakarta'];

  const fallbackSnow = Boolean(calendarMeta?.snow_enabled ?? true);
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
      className="calendar-scope min-h-screen flex flex-col relative overflow-x-hidden"
      style={
        {
          fontFamily: bodyFontFamily,
          backgroundColor: activePublicTheme?.background_color || '#FAF8F3',
          color: activePublicTheme?.typography_settings?.titleColor || '#51483F',
          '--calendar-heading-font': titleFontFamily,
          '--calendar-body-font': bodyFontFamily,
        } as CSSProperties
      }
    >
      <ThemeBackgroundLayer theme={activePublicTheme} />
      <ThemeEffectsCanvas
        effects={effectiveEffects}
        accentColor={activePublicTheme?.typography_settings?.accentColor || '#C4A477'}
        isDark={isDarkTheme}
      />

      <Header
        title={calendarMeta?.calendar_title || '24 Little Moments'}
        activeRoute={route}
        onNavigate={(next) => void navigate(next)}
        musicEnabled={Boolean(calendarMeta?.music_enabled ?? true)}
        isMusicPlaying={isMusicPlaying}
        onToggleMusic={handleToggleMusic}
        isAuthenticated={Boolean(authStatus?.authenticated)}
        userRole={authStatus?.user?.role || null}
        onLogout={handleLogout}
        theme={activePublicTheme}
      />

      <main className="flex-1 relative z-20">
        {publicError ? (
          <div className="max-w-lg mx-auto my-16 px-4 text-center">
            <div
              className="border rounded-3xl p-8 backdrop-blur-md"
              style={{
                backgroundColor:
                  activePublicTheme?.tile_settings?.cardBg || '#FFFFFF',
                borderColor:
                  activePublicTheme?.tile_settings?.borderColor || '#E8DED0',
              }}
            >
              <h1
                className="font-serif-display text-3xl"
                style={{
                  color:
                    activePublicTheme?.typography_settings?.titleColor || '#51483F',
                }}
              >
                Unable to Load Calendar
              </h1>
              <p
                className="mt-2 text-sm"
                style={{
                  color:
                    activePublicTheme?.typography_settings?.subtitleColor || '#7B7065',
                }}
              >
                {publicError}
              </p>
              <button
                type="button"
                onClick={() => void loadPublic()}
                className="mt-5 min-h-[44px] px-5 py-2 rounded-xl text-white text-sm font-medium"
                style={{
                  backgroundColor:
                    activePublicTheme?.typography_settings?.accentColor || '#C4A477',
                }}
              >
                Try Again
              </button>
            </div>
          </div>
        ) : publicData?.requires_access ? (
          route === 'calendar' || route === 'memories' ? (
            <AccessDeniedPage
              variant="calendar"
              reason={publicData.access_reason}
              isAuthenticated={Boolean(authStatus?.authenticated)}
              onNavigateLogin={() => void navigate('login')}
              onNavigateSignUp={() => void navigate('signup')}
            />
          ) : (
            <FamilyAccessGate
              calendarTitle={calendarMeta?.calendar_title || '24 Little Moments'}
              babyName={calendarMeta?.baby_name || ''}
              accessMode={publicData.access_mode}
              publicEnabled={publicData.public_calendar_enabled}
              accessReason={publicData.access_reason}
              theme={activePublicTheme}
              onUnlockPassword={async (pw) => {
                await unlockWithFamilyPassword(pw, selectedCalendarId || undefined);
                await loadPublic();
              }}
              onGoToLogin={() => void navigate('login')}
              onGoToSignUp={() => void navigate('signup')}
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
          borderColor: activePublicTheme?.tile_settings?.borderColor || '#E8DED0',
          backgroundColor: isDarkTheme
            ? 'rgba(13, 30, 24, 0.86)'
            : 'rgba(250, 248, 243, 0.88)',
        }}
      >
        <div
          className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs"
          style={{
            color:
              activePublicTheme?.typography_settings?.subtitleColor || '#7B7065',
          }}
        >
          <p>
            {calendarMeta?.calendar_title || '24 Little Moments'} · Baby&apos;s First
            Christmas {calendarMeta?.calendar_year || 2026}
          </p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => void navigate('memories')}
              className="hover:opacity-80 transition-opacity"
            >
              Our Little Memories
            </button>
            <span aria-hidden="true">·</span>
            {authStatus?.authenticated && canAccessStudio(authStatus.user?.role) ? (
              <button
                type="button"
                onClick={() => void navigate('admin')}
                className="hover:opacity-80 transition-opacity"
              >
                Parent Studio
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
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <GlobalAppearanceProvider>
        <AppContent />
      </GlobalAppearanceProvider>
    </ToastProvider>
  );
}
