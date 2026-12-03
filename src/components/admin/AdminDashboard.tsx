import {
  Upload,
  MessageSquareHeart,
  MailPlus,
  ExternalLink,
  Settings,
  Share2,
  Image as ImageIcon,
  CalendarDays,
  Palette,
  Paintbrush,
} from 'lucide-react';
import type {
  ActivityLogRecord,
  CalendarDayAdmin,
  CalendarSettings,
  DashboardStats,
  UserRole,
} from '../../types/calendar';
import type { AdminTab } from './AdminSidebar';

interface AdminDashboardProps {
  stats: DashboardStats;
  settings: CalendarSettings;
  days: CalendarDayAdmin[];
  recentActivity: ActivityLogRecord[];
  serverToday: string;
  userRole: UserRole;
  isCalendarAdmin: boolean;
  canEditContent: boolean;
  canCustomizeTheme: boolean;
  activeThemeName?: string;
  onNavigateTab: (tab: AdminTab) => void;
  onEditDay: (day: CalendarDayAdmin) => void;
  onOpenShareModal: () => void;
  onPreviewCalendar: () => void;
}

function formatActionLabel(action: string, details: Record<string, unknown>): string {
  if (action === 'photo_uploaded') return `Uploaded photograph for Day ${details.dayNumber ?? ''}`;
  if (action === 'photo_deleted') return `Removed photograph from Day ${details.dayNumber ?? ''}`;
  if (action === 'day_updated') return `Updated Day ${details.dayNumber ?? ''} (${String(details.status || '')})`;
  if (action === 'theme_updated') return `Updated visual theme (${String(details.themeId || '')})`;
  if (action === 'theme_reset') return `Reset theme to preset defaults (${String(details.themeId || '')})`;
  if (action === 'theme_background_uploaded') return `Uploaded ${String(details.device || '')} custom background`;
  if (action === 'calendar_created') return `Created new calendar "${String(details.title || '')}"`;
  if (action === 'invitation_created') return `Created invitation for ${String(details.invitedName || 'Family')}`;
  if (action === 'invitation_accepted') return `${String(details.invitedName || 'Family guest')} accepted an invitation`;
  if (action === 'invitation_revoked') return 'Revoked a family invitation link';
  if (action === 'invitation_resent') return `Generated fresh link for ${String(details.invitedName || 'recipient')}`;
  if (action === 'member_access_revoked') return `Revoked access for ${String(details.memberName || 'member')}`;
  if (action === 'settings_updated') return `Updated calendar settings (${String(details.accessMode || '')})`;
  if (action === 'family_account_registered') return `New family account registered (${String(details.email || '')})`;
  return action.replace(/_/g, ' ');
}

export function AdminDashboard({
  stats,
  settings,
  days,
  recentActivity,
  serverToday,
  userRole,
  isCalendarAdmin,
  canEditContent,
  canCustomizeTheme,
  activeThemeName,
  onNavigateTab,
  onEditDay,
  onOpenShareModal,
  onPreviewCalendar,
}: AdminDashboardProps) {
  const isAdmin = isCalendarAdmin;
  const isPlatformAdmin = userRole === 'admin';

  const metrics = [
    { label: 'Total Calendar Days', value: stats.totalDays },
    { label: 'Uploaded Photos', value: stats.uploadedPhotos },
    { label: 'Published Days', value: stats.publishedDays },
    { label: 'Scheduled Days', value: stats.scheduledDays },
    { label: 'Draft Days', value: stats.draftDays },
    { label: 'Empty Days', value: stats.emptyDays },
    { label: 'Invited Members', value: stats.invitedMembersCount },
    { label: 'Accepted Invites', value: stats.acceptedInvitationsCount },
  ];

  const recentPhotos = days
    .filter((d) => Boolean(d.storage_path && (d.thumbnail_url || d.photo_url)))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 4);

  const upcomingDays = days
    .filter((d) => d.scheduled_date >= serverToday)
    .slice(0, 5);

  const totalDenominator = Math.max(1, stats.totalDays);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div
        className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
            {settings.calendar_title} · {settings.calendar_year}
            {activeThemeName ? ` · Calendar Theme: ${activeThemeName}` : ''}
          </p>
          <h1
            className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Parent Studio Overview
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Server date: {serverToday} · Timezone: {settings.timezone} · Privacy:{' '}
            {settings.access_mode === 'invite'
              ? 'Private Invitation Only'
              : settings.access_mode === 'password'
              ? 'Family Passphrase'
              : 'Public'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
          {isPlatformAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('brand-studio')}
              className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2 whitespace-nowrap"
            >
              <Paintbrush className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
              <span>Brand Studio</span>
            </button>
          )}

          <button
            type="button"
            onClick={onPreviewCalendar}
            className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
            <span>Preview Calendar</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenShareModal}
              className="app-btn-primary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2 whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share My Advent Calendar</span>
            </button>
          )}
        </div>
      </div>

      {/* Real-Time Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        {metrics.map((m) => (
          <div key={m.label} className="app-card p-4 sm:p-5">
            <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
              {m.label}
            </p>
            <p
              className="mt-2 font-serif-display text-3xl font-medium tabular-nums"
              style={{ color: 'var(--app-text)' }}
            >
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Completion Progress + Status Breakdown Visualization */}
      <div className="app-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2
              className="font-serif-display text-2xl font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              Calendar Completion Progress
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--app-muted)' }}>
              Published &amp; scheduled doors ready across all {stats.totalDays} days
            </p>
          </div>
          <span
            className="font-serif-display text-3xl font-medium tabular-nums"
            style={{ color: 'var(--app-primary)' }}
          >
            {stats.completionPercent}%
          </span>
        </div>

        <div
          className="h-3 w-full rounded-full border overflow-hidden flex"
          style={{
            backgroundColor: 'var(--app-background)',
            borderColor: 'var(--app-border)',
          }}
        >
          <div
            title={`Published: ${stats.publishedDays}`}
            className="h-full transition-all duration-300"
            style={{
              backgroundColor: 'var(--app-success)',
              width: `${(stats.publishedDays / totalDenominator) * 100}%`,
            }}
          />
          <div
            title={`Scheduled: ${stats.scheduledDays}`}
            className="h-full transition-all duration-300"
            style={{
              backgroundColor: 'var(--app-primary)',
              width: `${(stats.scheduledDays / totalDenominator) * 100}%`,
            }}
          />
          <div
            title={`Draft: ${stats.draftDays}`}
            className="h-full transition-all duration-300"
            style={{
              backgroundColor: 'var(--app-highlight)',
              width: `${(stats.draftDays / totalDenominator) * 100}%`,
            }}
          />
        </div>

        <div
          className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs tabular-nums"
          style={{ color: 'var(--app-muted)' }}
        >
          <span>Published: {stats.publishedDays}</span>
          <span>·</span>
          <span>Scheduled: {stats.scheduledDays}</span>
          <span>·</span>
          <span>Draft: {stats.draftDays}</span>
          <span>·</span>
          <span>Empty: {stats.emptyDays}</span>
        </div>
      </div>

      {/* Quick Actions */}
      {(canEditContent || canCustomizeTheme || isPlatformAdmin) && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {canEditContent && (
            <button
              type="button"
              onClick={() => onNavigateTab('photos')}
              className="app-card p-4 text-left transition-colors hover:opacity-95"
            >
              <Upload className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
              <p className="mt-2.5 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                Upload Photo
              </p>
            </button>
          )}

          {canEditContent && (
            <button
              type="button"
              onClick={() => onNavigateTab('messages')}
              className="app-card p-4 text-left transition-colors hover:opacity-95"
            >
              <MessageSquareHeart className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
              <p className="mt-2.5 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                Daily Messages
              </p>
            </button>
          )}

          {(canCustomizeTheme || isAdmin) && (
            <button
              type="button"
              onClick={() => onNavigateTab('design')}
              className="app-card p-4 text-left transition-colors hover:opacity-95"
            >
              <Palette className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
              <p className="mt-2.5 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                Calendar Design
              </p>
            </button>
          )}

          {isPlatformAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('brand-studio')}
              className="app-card p-4 text-left transition-colors hover:opacity-95"
            >
              <Paintbrush className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
              <p className="mt-2.5 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                Brand Studio
              </p>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('invitations')}
              className="app-card p-4 text-left transition-colors hover:opacity-95"
            >
              <MailPlus className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
              <p className="mt-2.5 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                Invite Family
              </p>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="app-card p-4 text-left transition-colors hover:opacity-95"
            >
              <Settings className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
              <p className="mt-2.5 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                Settings
              </p>
            </button>
          )}
        </div>
      )}

      {/* Content Grid: Recently Uploaded Photos + Upcoming Calendar Days + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recently Uploaded Photographs */}
        <div className="lg:col-span-5 app-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Recently Uploaded
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('gallery')}
              className="text-xs font-medium"
              style={{ color: 'var(--app-primary)' }}
            >
              View All
            </button>
          </div>

          {recentPhotos.length === 0 ? (
            <div className="py-8 text-center">
              <ImageIcon className="w-7 h-7 mx-auto mb-2" style={{ color: 'var(--app-primary)' }} />
              <p className="text-sm" style={{ color: 'var(--app-muted)' }}>
                No photographs uploaded yet.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {recentPhotos.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => (isAdmin ? onEditDay(day) : onNavigateTab('gallery'))}
                  className="text-left group"
                >
                  <div
                    className="aspect-[4/3] rounded-xl overflow-hidden border"
                    style={{
                      backgroundColor: 'var(--app-background)',
                      borderColor: 'var(--app-border)',
                    }}
                  >
                    <img
                      src={day.thumbnail_url || day.photo_url || ''}
                      alt={day.photo_title || `Day ${day.day_number}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                    />
                  </div>
                  <p
                    className="mt-1.5 text-xs font-medium truncate"
                    style={{ color: 'var(--app-text)' }}
                  >
                    Day {String(day.day_number).padStart(2, '0')} · {day.photo_title || 'Memory'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming Calendar Days */}
        <div className="lg:col-span-4 app-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Upcoming Days
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('calendar')}
              className="text-xs font-medium"
              style={{ color: 'var(--app-primary)' }}
            >
              All {stats.totalDays}
            </button>
          </div>

          {upcomingDays.length === 0 ? (
            <div className="py-8 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
              All scheduled dates have passed.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
              {upcomingDays.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => (isAdmin ? onEditDay(day) : onNavigateTab('calendar'))}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left px-1.5 rounded-lg transition-colors"
                  style={{ borderColor: 'var(--app-border)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CalendarDays
                      className="w-4 h-4 shrink-0"
                      style={{ color: 'var(--app-primary)' }}
                    />
                    <div className="min-w-0">
                      <p
                        className="text-sm font-medium tabular-nums"
                        style={{ color: 'var(--app-text)' }}
                      >
                        Day {String(day.day_number).padStart(2, '0')}
                      </p>
                      <p className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                        {day.scheduled_date}
                      </p>
                    </div>
                  </div>
                  <span
                    className="text-xs capitalize shrink-0"
                    style={{ color: 'var(--app-muted)' }}
                  >
                    {day.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="lg:col-span-3 app-card p-5 space-y-3">
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Recent Activity
          </h2>
          {recentActivity.length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: 'var(--app-muted)' }}>
              Activity will appear as you upload photos and invite family.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
              {recentActivity.slice(0, 6).map((act) => (
                <div
                  key={act.id}
                  className="py-2.5"
                  style={{ borderColor: 'var(--app-border)' }}
                >
                  <p className="text-xs leading-snug" style={{ color: 'var(--app-text)' }}>
                    {formatActionLabel(act.action, act.details)}
                  </p>
                  <p
                    className="mt-0.5 text-[11px] tabular-nums"
                    style={{ color: 'var(--app-muted)' }}
                  >
                    {act.created_at.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
