import {
  LayoutDashboard,
  CalendarDays,
  Upload,
  Images,
  MessageSquareHeart,
  MailPlus,
  Users,
  Settings,
  UserCog,
  LogOut,
  ExternalLink,
  Share2,
  Palette,
  Plus,
  X,
  Paintbrush,
} from 'lucide-react';
import type { CalendarSummary, UserProfile } from '../../types/calendar';

export type AdminTab =
  | 'overview'
  | 'calendar'
  | 'photos'
  | 'messages'
  | 'design'
  | 'brand-studio'
  | 'invitations'
  | 'family'
  | 'gallery'
  | 'settings'
  | 'account';

interface AdminSidebarProps {
  activeTab: AdminTab;
  user: UserProfile;
  mobileOpen: boolean;
  calendars: CalendarSummary[];
  selectedCalendarId: string;
  canCustomizeTheme: boolean;
  canCreateCalendar: boolean;
  onSelectCalendar: (calendarId: string) => void;
  onOpenCreateCalendar: () => void;
  onCloseMobile: () => void;
  onSelectTab: (tab: AdminTab) => void;
  onOpenShareModal: () => void;
  onViewCalendar: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: typeof LayoutDashboard;
  minAccess: 'all' | 'editor' | 'theme' | 'admin' | 'platform-admin';
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, minAccess: 'all' },
  { id: 'calendar', label: 'My Calendar', icon: CalendarDays, minAccess: 'all' },
  { id: 'photos', label: 'Manage Photos', icon: Upload, minAccess: 'editor' },
  { id: 'messages', label: 'Daily Messages', icon: MessageSquareHeart, minAccess: 'editor' },
  { id: 'design', label: 'Calendar Design', icon: Palette, minAccess: 'theme' },
  { id: 'invitations', label: 'Family Invitations', icon: MailPlus, minAccess: 'admin' },
  { id: 'family', label: 'Family Members', icon: Users, minAccess: 'admin' },
  { id: 'gallery', label: 'Memory Wall', icon: Images, minAccess: 'all' },
  { id: 'settings', label: 'Calendar Settings', icon: Settings, minAccess: 'admin' },
  {
    id: 'brand-studio',
    label: 'Appearance & Brand Studio',
    icon: Paintbrush,
    minAccess: 'platform-admin',
  },
  { id: 'account', label: 'Account Settings', icon: UserCog, minAccess: 'all' },
];

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'AD').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AdminSidebar({
  activeTab,
  user,
  mobileOpen,
  calendars,
  selectedCalendarId,
  canCustomizeTheme,
  canCreateCalendar,
  onSelectCalendar,
  onOpenCreateCalendar,
  onCloseMobile,
  onSelectTab,
  onOpenShareModal,
  onViewCalendar,
  onLogout,
}: AdminSidebarProps) {
  const activeSummary = calendars.find((c) => c.id === selectedCalendarId);
  const isPlatformAdmin = user.role === 'admin';
  const isCalendarAdmin = isPlatformAdmin || Boolean(activeSummary?.is_owner);
  const canEditContent =
    isCalendarAdmin || user.role === 'editor' || Boolean(activeSummary?.can_edit_content);

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.minAccess === 'all') return true;
    if (item.minAccess === 'editor') return canEditContent;
    if (item.minAccess === 'theme') return canCustomizeTheme || isCalendarAdmin;
    if (item.minAccess === 'platform-admin') return isPlatformAdmin;
    return isCalendarAdmin;
  });

  const calendarItems = visibleItems.filter((i) => i.minAccess !== 'platform-admin' && i.id !== 'account');
  const platformItems = visibleItems.filter((i) => i.minAccess === 'platform-admin' || i.id === 'account');

  const renderNavButton = (item: (typeof NAV_ITEMS)[number]) => {
    const Icon = item.icon;
    const active = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectTab(item.id);
          onCloseMobile();
        }}
        className="w-full min-h-[42px] px-3.5 py-2 text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap"
        style={{
          borderRadius: 'var(--app-btn-radius)',
          backgroundColor: active ? 'var(--app-primary-soft)' : 'transparent',
          color: active ? 'var(--app-primary)' : 'var(--app-muted)',
          border: active ? '1px solid var(--app-border)' : '1px solid transparent',
        }}
      >
        <Icon
          className="w-4 h-4 shrink-0"
          style={{ color: active ? 'var(--app-primary)' : 'var(--app-muted)' }}
        />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  const sidebarContent = (
    <div
      className="flex flex-col h-full border-r w-68"
      style={{
        backgroundColor: 'var(--app-surface)',
        borderColor: 'var(--app-border)',
      }}
    >
      {/* Brand + Mobile close */}
      <div
        className="px-5 py-5 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div className="min-w-0">
          <p
            className="font-serif-display text-xl font-medium leading-tight truncate"
            style={{ color: 'var(--app-text)' }}
          >
            24 Little Moments
          </p>
          <p className="mt-0.5 text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
            Parent Studio
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl"
          style={{ color: 'var(--app-muted)' }}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Multi-Calendar Switcher */}
      <div
        className="px-3.5 py-3 border-b space-y-2"
        style={{
          borderColor: 'var(--app-border)',
          backgroundColor: 'var(--app-surface-tint)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-medium uppercase tracking-wider"
            style={{ color: 'var(--app-muted)' }}
          >
            Active Calendar
          </span>
          {canCreateCalendar && (
            <button
              type="button"
              onClick={() => {
                onOpenCreateCalendar();
                onCloseMobile();
              }}
              className="text-[11px] font-medium flex items-center gap-0.5"
              style={{ color: 'var(--app-primary)' }}
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
          )}
        </div>
        <select
          aria-label="Select Advent Calendar"
          value={selectedCalendarId}
          onChange={(e) => {
            onSelectCalendar(e.target.value);
            onCloseMobile();
          }}
          className="app-input w-full min-h-[38px] px-3 py-1.5 text-xs font-medium"
          style={{ backgroundColor: 'var(--app-surface)' }}
        >
          {calendars.length === 0 ? (
            <option value={selectedCalendarId}>Primary Calendar</option>
          ) : (
            calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.calendar_title} ({c.calendar_year})
              </option>
            ))
          )}
        </select>
      </div>

      {/* Profile Summary Card */}
      <div
        className="px-4 py-3.5 border-b"
        style={{
          borderColor: 'var(--app-border)',
          backgroundColor: 'var(--app-background)',
        }}
      >
        <button
          type="button"
          onClick={() => {
            onSelectTab('account');
            onCloseMobile();
          }}
          className="w-full flex items-center gap-3 text-left group"
        >
          <div
            className="w-9 h-9 rounded-full font-serif-display text-sm font-medium flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: 'var(--app-primary-soft)',
              color: 'var(--app-primary)',
              borderColor: 'var(--app-border)',
            }}
          >
            {getInitials(user.full_name, user.email)}
          </div>
          <div className="min-w-0 flex-1">
            <p
              className="text-sm font-medium truncate transition-colors"
              style={{ color: 'var(--app-text)' }}
            >
              {user.full_name || 'Administrator'}
            </p>
            <p className="text-xs truncate" style={{ color: 'var(--app-muted)' }}>
              {user.email}
            </p>
            <p
              className="text-[11px] capitalize mt-0.5 font-medium"
              style={{ color: 'var(--app-primary)' }}
            >
              {user.role.replace('_', ' ')} · Account Settings
            </p>
          </div>
        </button>
      </div>

      {/* Share Primary CTA (Admins / Owners) */}
      {isCalendarAdmin && (
        <div className="px-3.5 pt-3.5">
          <button
            type="button"
            onClick={() => {
              onOpenShareModal();
              onCloseMobile();
            }}
            className="app-btn-primary w-full min-h-[42px] px-3.5 py-2 text-xs font-medium flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>Share My Advent Calendar</span>
          </button>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto">
        {calendarItems.map(renderNavButton)}

        <div
          className="pt-3 mt-3 border-t space-y-1"
          style={{ borderColor: 'var(--app-border)' }}
        >
          <p
            className="px-3.5 pb-1 text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--app-muted)' }}
          >
            {isPlatformAdmin ? 'Platform & Account' : 'Account'}
          </p>
          {platformItems.map(renderNavButton)}
        </div>
      </nav>

      {/* Bottom Actions */}
      <div
        className="p-3.5 border-t space-y-1"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <button
          type="button"
          onClick={() => {
            onViewCalendar();
            onCloseMobile();
          }}
          className="w-full min-h-[42px] px-3.5 py-2 text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap"
          style={{
            borderRadius: 'var(--app-btn-radius)',
            color: 'var(--app-primary)',
          }}
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>Preview Calendar</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[42px] px-3.5 py-2 text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap"
          style={{
            borderRadius: 'var(--app-btn-radius)',
            color: 'var(--app-muted)',
          }}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" onClick={onCloseMobile}>
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" />
          <div className="relative z-10 h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
