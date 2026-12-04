import {
  CalendarPlus,
  ExternalLink,
  ImagePlus,
  Images,
  CalendarDays,
  Users,
  ArrowRight,
  Sparkles,
  Paintbrush,
} from 'lucide-react';
import type {
  ActivityLogRecord,
  CalendarSettings,
  CalendarSummary,
  DashboardStats,
  MemoryWallSummary,
  UserProfile,
} from '../../types/calendar';
import type { AdminTab } from '../admin/AdminSidebar';
import { getThemePreset } from '../../lib/themes';

interface WorkspaceOverviewProps {
  user: UserProfile;
  ownedCalendars: CalendarSummary[];
  sharedCalendars: CalendarSummary[];
  ownedMemoryWalls: MemoryWallSummary[];
  sharedMemoryWalls: MemoryWallSummary[];
  recentActivity: ActivityLogRecord[];
  activeCalendarSettings: CalendarSettings | null;
  activeCalendarStats: DashboardStats | null;
  onCreateCalendar: () => void;
  onCreateMemoryWall: () => void;
  onNavigateTab: (tab: AdminTab) => void;
  onSelectCalendar: (calendarId: string, targetTab?: AdminTab) => void;
  onOpenCalendarViewer: (calendarId: string) => void;
  onManageMemoryWall: (wallId: string) => void;
  onOpenMemoryWallViewer: (wallId: string) => void;
}

function formatWorkspaceActivity(action: string, details: Record<string, unknown>): string {
  if (action === 'calendar_created') return `Created Advent Calendar "${String(details.title || '')}"`;
  if (action === 'memory_wall_created') return `Created Memory Wall "${String(details.title || '')}"`;
  if (action === 'memory_wall_entry_created') return `Added memory "${String(details.title || 'Photo')}"`;
  if (action === 'photo_uploaded') return `Uploaded photograph for Day ${details.dayNumber ?? ''}`;
  if (action === 'day_updated') return `Updated Day ${details.dayNumber ?? ''}`;
  if (action === 'invitation_created') return `Created invitation for ${String(details.invitedName || 'Family')}`;
  if (action === 'invitation_accepted') return `${String(details.invitedName || 'Guest')} accepted an invitation`;
  if (action === 'theme_updated') return `Updated theme design (${String(details.themeId || '')})`;
  if (action === 'calendar_ownership_transferred') return 'Transferred calendar ownership';
  if (action === 'memory_wall_ownership_transferred') return 'Transferred Memory Wall ownership';
  return action.replace(/_/g, ' ');
}

export function WorkspaceOverview({
  user,
  ownedCalendars,
  sharedCalendars,
  ownedMemoryWalls,
  sharedMemoryWalls,
  recentActivity,
  activeCalendarSettings,
  activeCalendarStats,
  onCreateCalendar,
  onCreateMemoryWall,
  onNavigateTab,
  onSelectCalendar,
  onOpenCalendarViewer,
  onManageMemoryWall,
  onOpenMemoryWallViewer,
}: WorkspaceOverviewProps) {
  const totalPhotosAndMemories =
    ownedCalendars.reduce((sum, c) => sum + (c.photos_count || 0), 0) +
    ownedMemoryWalls.reduce((sum, w) => sum + (w.entries_count || 0), 0);

  const totalShared = sharedCalendars.length + sharedMemoryWalls.length;
  const allCalendarsPreview = [...ownedCalendars, ...sharedCalendars].slice(0, 4);
  const allWallsPreview = [...ownedMemoryWalls, ...sharedMemoryWalls].slice(0, 4);

  return (
    <div className="space-y-8">
      {/* Header & Dual Primary Creation CTAs */}
      <div
        className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
            Personal Family Workspace · {user.full_name || user.email}
          </p>
          <h1
            className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Welcome to Your Studio
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Create and customize your own private Advent Calendars and Memory Walls, or explore keepsakes shared with you.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigateTab('brand-studio')}
              className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2"
            >
              <Paintbrush className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
              <span>Brand Studio</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCreateMemoryWall}
            className="app-btn-secondary min-h-[44px] px-4 py-2 text-xs font-medium flex items-center gap-2"
          >
            <ImagePlus className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
            <span>Create Memory Wall</span>
          </button>
          <button
            type="button"
            onClick={onCreateCalendar}
            className="app-btn-primary min-h-[44px] px-4 py-2 text-xs font-medium flex items-center gap-2"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>Create Advent Calendar</span>
          </button>
        </div>
      </div>

      {/* Workspace Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('my-calendars')}
          className="app-card p-5 text-left transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--app-muted)' }}>
              My Advent Calendars
            </span>
            <CalendarDays className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
          </div>
          <p
            className="mt-2 font-serif-display text-3xl font-medium tabular-nums"
            style={{ color: 'var(--app-text)' }}
          >
            {ownedCalendars.length}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--app-primary)' }}>
            Manage calendars →
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('my-memory-walls')}
          className="app-card p-5 text-left transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--app-muted)' }}>
              My Memory Walls
            </span>
            <Images className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
          </div>
          <p
            className="mt-2 font-serif-display text-3xl font-medium tabular-nums"
            style={{ color: 'var(--app-text)' }}
          >
            {ownedMemoryWalls.length}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--app-primary)' }}>
            Manage walls →
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('shared')}
          className="app-card p-5 text-left transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--app-muted)' }}>
              Shared With Me
            </span>
            <Users className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
          </div>
          <p
            className="mt-2 font-serif-display text-3xl font-medium tabular-nums"
            style={{ color: 'var(--app-text)' }}
          >
            {totalShared}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--app-primary)' }}>
            Open shared keepsakes →
          </p>
        </button>

        <div className="app-card p-5 text-left">
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--app-muted)' }}>
              My Saved Memories
            </span>
            <Sparkles className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
          </div>
          <p
            className="mt-2 font-serif-display text-3xl font-medium tabular-nums"
            style={{ color: 'var(--app-text)' }}
          >
            {totalPhotosAndMemories}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--app-muted)' }}>
            Across your own creations
          </p>
        </div>
      </div>

      {/* Active Selected Calendar Highlight Banner (if any calendar is open) */}
      {activeCalendarSettings && activeCalendarStats && (
        <div
          className="app-card p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
          style={{ backgroundColor: 'var(--app-surface-tint)' }}
        >
          <div className="space-y-1">
            <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Currently Selected Advent Calendar
            </p>
            <h2 className="font-serif-display text-2xl font-medium" style={{ color: 'var(--app-text)' }}>
              {activeCalendarSettings.calendar_title} ({activeCalendarSettings.calendar_year})
            </h2>
            <p className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
              {activeCalendarStats.uploadedPhotos} photos uploaded ·{' '}
              {activeCalendarStats.publishedDays} published ·{' '}
              {activeCalendarStats.completionPercent}% complete
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenCalendarViewer(activeCalendarSettings.id)}
              className="app-btn-secondary min-h-[40px] px-3.5 py-2 text-xs font-medium flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
              <span>Open Viewer</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('calendar')}
              className="app-btn-primary min-h-[40px] px-4 py-2 text-xs font-medium flex items-center gap-1.5"
            >
              <span>Manage Doors &amp; Photos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Dual Previews: Calendars + Memory Walls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Advent Calendars Preview */}
        <div className="lg:col-span-6 app-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Advent Calendars
              </h2>
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                Your personal calendars and calendars shared with you
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('my-calendars')}
              className="text-xs font-medium shrink-0"
              style={{ color: 'var(--app-primary)' }}
            >
              View All →
            </button>
          </div>

          {allCalendarsPreview.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center space-y-3"
              style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
            >
              <CalendarDays className="w-8 h-8 mx-auto" style={{ color: 'var(--app-primary)' }} />
              <p className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Create your first Advent Calendar
              </p>
              <p className="text-xs max-w-sm mx-auto" style={{ color: 'var(--app-muted)' }}>
                Wrap 24 daily photographs and heartfelt messages for your family to unwrap every day in December.
              </p>
              <button
                type="button"
                onClick={onCreateCalendar}
                className="app-btn-primary min-h-[40px] px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>Create Advent Calendar</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {allCalendarsPreview.map((cal) => {
                const preset = getThemePreset(cal.theme_id);
                return (
                  <div
                    key={cal.id}
                    className="rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{
                      borderColor: 'var(--app-border)',
                      backgroundColor: 'var(--app-background)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-xl border shrink-0 flex items-center justify-center overflow-hidden"
                        style={{
                          borderColor: 'var(--app-border)',
                          background: `linear-gradient(135deg, ${preset.swatches[0]}, ${preset.swatches[1]})`,
                        }}
                      >
                        {cal.cover_url ? (
                          <img
                            src={cal.cover_url}
                            alt={cal.calendar_title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <CalendarDays className="w-5 h-5" style={{ color: preset.swatches[2] }} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-medium truncate" style={{ color: 'var(--app-text)' }}>
                            {cal.calendar_title}
                          </p>
                          <span
                            className="text-[10px] font-medium px-2 py-0.5 rounded-md border capitalize"
                            style={{
                              borderColor: 'var(--app-border)',
                              backgroundColor: 'var(--app-surface)',
                              color: cal.is_owner ? 'var(--app-primary)' : 'var(--app-muted)',
                            }}
                          >
                            {cal.resource_role}
                          </span>
                        </div>
                        <p className="text-xs truncate" style={{ color: 'var(--app-muted)' }}>
                          {cal.calendar_year} · {cal.photos_count ?? 0} photos
                          {!cal.is_owner && cal.owner_name ? ` · By ${cal.owner_name}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenCalendarViewer(cal.id)}
                        className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium"
                      >
                        View
                      </button>
                      {cal.can_edit_content && (
                        <button
                          type="button"
                          onClick={() => onSelectCalendar(cal.id, 'calendar')}
                          className="app-btn-primary min-h-[36px] px-3 py-1.5 text-xs font-medium"
                        >
                          Manage
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Memory Walls Preview */}
        <div className="lg:col-span-6 app-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Memory Walls
              </h2>
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                Standalone photo &amp; story keepsake boards
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('my-memory-walls')}
              className="text-xs font-medium shrink-0"
              style={{ color: 'var(--app-primary)' }}
            >
              View All →
            </button>
          </div>

          {allWallsPreview.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center space-y-3"
              style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
            >
              <Images className="w-8 h-8 mx-auto" style={{ color: 'var(--app-primary)' }} />
              <p className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Start a Standalone Memory Wall
              </p>
              <p className="text-xs max-w-sm mx-auto" style={{ color: 'var(--app-muted)' }}>
                Build year-round milestone galleries, customize layouts and themes, and invite loved ones to contribute or view.
              </p>
              <button
                type="button"
                onClick={onCreateMemoryWall}
                className="app-btn-primary min-h-[40px] px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Create Memory Wall</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {allWallsPreview.map((wall) => {
                const preset = getThemePreset(wall.theme_id);
                return (
                  <div
                    key={wall.id}
                    className="rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{
                      borderColor: 'var(--app-border)',
                      backgroundColor: 'var(--app-background)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-xl border shrink-0 flex items-center justify-center overflow-hidden"
                        style={{
                          borderColor: 'var(--app-border)',
                          background: `linear-gradient(135deg, ${preset.swatches[0]}, ${preset.swatches[1]})`,
                        }}
                      >
                        {wall.cover_url ? (
                          <img
                            src={wall.cover_url}
                            alt={wall.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Images className="w-5 h-5" style={{ color: preset.swatches[2] }} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-medium truncate" style={{ color: 'var(--app-text)' }}>
                            {wall.title}
                          </p>
                          <span
                            className="text-[10px] font-medium px-2 py-0.5 rounded-md border capitalize"
                            style={{
                              borderColor: 'var(--app-border)',
                              backgroundColor: 'var(--app-surface)',
                              color: wall.is_owner ? 'var(--app-primary)' : 'var(--app-muted)',
                            }}
                          >
                            {wall.resource_role}
                          </span>
                        </div>
                        <p className="text-xs truncate" style={{ color: 'var(--app-muted)' }}>
                          {wall.entries_count} memories · {wall.layout_style} layout
                          {!wall.is_owner && wall.owner_name ? ` · By ${wall.owner_name}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenMemoryWallViewer(wall.id)}
                        className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium"
                      >
                        View
                      </button>
                      {(wall.is_owner || wall.can_upload_photos || wall.can_customize_theme) && (
                        <button
                          type="button"
                          onClick={() => onManageMemoryWall(wall.id)}
                          className="app-btn-primary min-h-[36px] px-3 py-1.5 text-xs font-medium"
                        >
                          Manage
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Workspace Activity */}
      <div className="app-card p-5 sm:p-6 space-y-3">
        <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
          Recent Workspace Activity
        </h2>
        {recentActivity.length === 0 ? (
          <p className="py-4 text-xs" style={{ color: 'var(--app-muted)' }}>
            Activity will appear here as you create calendars, build Memory Walls, upload photos, and invite loved ones.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
            {recentActivity.slice(0, 8).map((act) => (
              <div
                key={act.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                style={{ borderColor: 'var(--app-border)' }}
              >
                <p className="text-xs" style={{ color: 'var(--app-text)' }}>
                  {formatWorkspaceActivity(act.action, act.details)}
                </p>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--app-muted)' }}>
                  {act.created_at.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
