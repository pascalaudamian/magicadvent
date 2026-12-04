import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  CalendarPlus,
  ExternalLink,
  ImagePlus,
  Images,
  MailPlus,
  Settings,
  Trash2,
  Users,
} from 'lucide-react';
import type { CalendarSummary, MemoryWallSummary } from '../../types/calendar';
import { getThemePreset } from '../../lib/themes';
import { useToast } from '../ToastContext';
import {
  deleteCalendar,
  deleteMemoryWall,
  updateCalendarLifecycle,
  updateMemoryWall,
} from '../../lib/api';
import type { AdminTab } from '../admin/AdminSidebar';

interface WorkspaceResourcesViewProps {
  mode: 'my-calendars' | 'my-memory-walls' | 'shared';
  ownedCalendars: CalendarSummary[];
  sharedCalendars: CalendarSummary[];
  ownedMemoryWalls: MemoryWallSummary[];
  sharedMemoryWalls: MemoryWallSummary[];
  onCreateCalendar: () => void;
  onCreateMemoryWall: () => void;
  onOpenCalendarViewer: (calendarId: string) => void;
  onSelectCalendar: (calendarId: string, targetTab: AdminTab) => void;
  onOpenMemoryWallViewer: (wallId: string) => void;
  onManageMemoryWall: (wallId: string, initialSection?: 'entries' | 'design' | 'sharing' | 'settings') => void;
  onRefreshWorkspace: () => Promise<void> | void;
}

export function WorkspaceResourcesView({
  mode,
  ownedCalendars,
  sharedCalendars,
  ownedMemoryWalls,
  sharedMemoryWalls,
  onCreateCalendar,
  onCreateMemoryWall,
  onOpenCalendarViewer,
  onSelectCalendar,
  onOpenMemoryWallViewer,
  onManageMemoryWall,
  onRefreshWorkspace,
}: WorkspaceResourcesViewProps) {
  const { notify, confirm } = useToast();
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filterArchived = <T extends { is_archived?: boolean }>(items: T[]): T[] => {
    if (archiveFilter === 'all') return items;
    if (archiveFilter === 'archived') return items.filter((i) => Boolean(i.is_archived));
    return items.filter((i) => !i.is_archived);
  };

  const handleToggleArchiveCalendar = async (cal: CalendarSummary) => {
    const nextArchived = !cal.is_archived;
    setBusyId(cal.id);
    try {
      await updateCalendarLifecycle(cal.id, { is_archived: nextArchived });
      notify(
        nextArchived ? `Archived "${cal.calendar_title}".` : `Restored "${cal.calendar_title}".`,
        'success'
      );
      await onRefreshWorkspace();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCalendar = async (cal: CalendarSummary) => {
    const ok = await confirm({
      title: `Delete "${cal.calendar_title}" permanently?`,
      description:
        'This deletes all 24 days, uploaded photographs, invitations, and member links for this Advent Calendar. This action cannot be undone.',
      confirmLabel: 'Delete Calendar',
      destructive: true,
    });
    if (!ok) return;

    setBusyId(cal.id);
    try {
      await deleteCalendar(cal.id);
      notify(`Deleted "${cal.calendar_title}".`, 'success');
      await onRefreshWorkspace();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleArchiveWall = async (wall: MemoryWallSummary) => {
    const nextArchived = !wall.is_archived;
    setBusyId(wall.id);
    try {
      await updateMemoryWall(wall.id, { is_archived: nextArchived });
      notify(
        nextArchived ? `Archived "${wall.title}".` : `Restored "${wall.title}".`,
        'success'
      );
      await onRefreshWorkspace();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteWall = async (wall: MemoryWallSummary) => {
    const ok = await confirm({
      title: `Delete "${wall.title}" permanently?`,
      description:
        'This permanently deletes all memory entries, photographs, themes, invitations, and collaborator records for this Memory Wall.',
      confirmLabel: 'Delete Memory Wall',
      destructive: true,
    });
    if (!ok) return;

    setBusyId(wall.id);
    try {
      await deleteMemoryWall(wall.id);
      notify(`Deleted "${wall.title}".`, 'success');
      await onRefreshWorkspace();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const renderCalendarCard = (cal: CalendarSummary) => {
    const preset = getThemePreset(cal.theme_id);
    const isBusy = busyId === cal.id;
    return (
      <div
        key={cal.id}
        className="app-card overflow-hidden flex flex-col justify-between"
      >
        <div>
          <div
            className="h-36 relative border-b overflow-hidden"
            style={{
              borderColor: 'var(--app-border)',
              background: `linear-gradient(135deg, ${preset.swatches[0]} 0%, ${preset.swatches[1]} 100%)`,
            }}
          >
            {cal.cover_url ? (
              <img
                src={cal.cover_url}
                alt={cal.calendar_title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                <CalendarDays className="w-8 h-8 mb-1.5" style={{ color: preset.swatches[2] }} />
                <span className="text-xs font-medium" style={{ color: preset.swatches[2] }}>
                  {preset.name}
                </span>
              </div>
            )}
            <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
              <span
                className="text-[11px] font-medium px-2.5 py-0.5 rounded-md border capitalize backdrop-blur-xs"
                style={{
                  backgroundColor: 'rgba(255,255,255,0.92)',
                  borderColor: 'var(--app-border)',
                  color: cal.is_owner ? 'var(--app-primary)' : 'var(--app-text)',
                }}
              >
                {cal.resource_role}
              </span>
              {cal.sharing_status && (
                <span
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-md border capitalize backdrop-blur-xs"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.92)',
                    borderColor: 'var(--app-border)',
                    color: 'var(--app-muted)',
                  }}
                >
                  {cal.sharing_status}
                </span>
              )}
              {cal.is_archived && (
                <span
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-md border backdrop-blur-xs"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.92)',
                    borderColor: 'var(--app-warning)',
                    color: 'var(--app-warning)',
                  }}
                >
                  Archived
                </span>
              )}
            </div>
          </div>

          <div className="p-5 space-y-2">
            <h3 className="font-serif-display text-2xl font-medium" style={{ color: 'var(--app-text)' }}>
              {cal.calendar_title}
            </h3>
            {cal.description ? (
              <p className="text-xs line-clamp-2" style={{ color: 'var(--app-muted)' }}>
                {cal.description}
              </p>
            ) : cal.baby_name ? (
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                For {cal.baby_name} · December {cal.calendar_year}
              </p>
            ) : (
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                Advent Calendar · {cal.calendar_year}
              </p>
            )}

            <div className="pt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
              <span>{cal.photos_count ?? 0} photos</span>
              <span>·</span>
              <span>{cal.days_count ?? 24} doors</span>
              {!cal.is_owner && cal.owner_name && (
                <>
                  <span>·</span>
                  <span>Owner: {cal.owner_name}</span>
                </>
              )}
              <span>·</span>
              <span>Updated {cal.updated_at.slice(0, 10)}</span>
            </div>
          </div>
        </div>

        <div
          className="px-5 py-3.5 border-t flex flex-wrap items-center gap-2"
          style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
        >
          <button
            type="button"
            onClick={() => onOpenCalendarViewer(cal.id)}
            className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
            <span>Open Viewer</span>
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

          {cal.is_owner && (
            <>
              <button
                type="button"
                onClick={() => onSelectCalendar(cal.id, 'invitations')}
                title="Invite & Share"
                className="app-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs font-medium flex items-center gap-1"
              >
                <MailPlus className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                <span>Invite</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectCalendar(cal.id, 'settings')}
                title="Calendar Settings"
                aria-label={`Settings for ${cal.calendar_title}`}
                className="app-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs flex items-center justify-center"
              >
                <Settings className="w-3.5 h-3.5" style={{ color: 'var(--app-muted)' }} />
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleToggleArchiveCalendar(cal)}
                title={cal.is_archived ? 'Restore calendar' : 'Archive calendar'}
                aria-label={cal.is_archived ? `Restore ${cal.calendar_title}` : `Archive ${cal.calendar_title}`}
                className="app-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs flex items-center justify-center disabled:opacity-50"
              >
                {cal.is_archived ? (
                  <ArchiveRestore className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                ) : (
                  <Archive className="w-3.5 h-3.5" style={{ color: 'var(--app-muted)' }} />
                )}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleDeleteCalendar(cal)}
                title="Delete calendar"
                aria-label={`Delete ${cal.calendar_title}`}
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl border hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 flex items-center justify-center disabled:opacity-50"
                style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const renderMemoryWallCard = (wall: MemoryWallSummary) => {
    const preset = getThemePreset(wall.theme_id);
    const isBusy = busyId === wall.id;
    return (
      <div
        key={wall.id}
        className="app-card overflow-hidden flex flex-col justify-between"
      >
        <div>
          <div
            className="h-36 relative border-b overflow-hidden"
            style={{
              borderColor: 'var(--app-border)',
              background: `linear-gradient(135deg, ${preset.swatches[0]} 0%, ${preset.swatches[1]} 100%)`,
            }}
          >
            {wall.cover_url ? (
              <img
                src={wall.cover_url}
                alt={wall.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                <Images className="w-8 h-8 mb-1.5" style={{ color: preset.swatches[2] }} />
                <span className="text-xs font-medium" style={{ color: preset.swatches[2] }}>
                  {preset.name}
                </span>
              </div>
            )}
            <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
              <span
                className="text-[11px] font-medium px-2.5 py-0.5 rounded-md border capitalize backdrop-blur-xs"
                style={{
                  backgroundColor: 'rgba(255,255,255,0.92)',
                  borderColor: 'var(--app-border)',
                  color: wall.is_owner ? 'var(--app-primary)' : 'var(--app-text)',
                }}
              >
                {wall.resource_role}
              </span>
              <span
                className="text-[11px] font-medium px-2.5 py-0.5 rounded-md border capitalize backdrop-blur-xs"
                style={{
                  backgroundColor: 'rgba(255,255,255,0.92)',
                  borderColor: 'var(--app-border)',
                  color: 'var(--app-muted)',
                }}
              >
                {wall.sharing_status}
              </span>
              {wall.is_archived && (
                <span
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-md border backdrop-blur-xs"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.92)',
                    borderColor: 'var(--app-warning)',
                    color: 'var(--app-warning)',
                  }}
                >
                  Archived
                </span>
              )}
            </div>
          </div>

          <div className="p-5 space-y-2">
            <h3 className="font-serif-display text-2xl font-medium" style={{ color: 'var(--app-text)' }}>
              {wall.title}
            </h3>
            <p className="text-xs line-clamp-2" style={{ color: 'var(--app-muted)' }}>
              {wall.description || 'Standalone photo & story keepsake wall'}
            </p>
            <div className="pt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
              <span>{wall.entries_count} memories</span>
              <span>·</span>
              <span className="capitalize">{wall.layout_style} layout</span>
              {!wall.is_owner && wall.owner_name && (
                <>
                  <span>·</span>
                  <span>Owner: {wall.owner_name}</span>
                </>
              )}
              <span>·</span>
              <span>Updated {wall.updated_at.slice(0, 10)}</span>
            </div>
          </div>
        </div>

        <div
          className="px-5 py-3.5 border-t flex flex-wrap items-center gap-2"
          style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
        >
          <button
            type="button"
            onClick={() => onOpenMemoryWallViewer(wall.id)}
            className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
            <span>Open Viewer</span>
          </button>

          {(wall.is_owner || wall.can_upload_photos || wall.can_customize_theme) && (
            <button
              type="button"
              onClick={() => onManageMemoryWall(wall.id, 'entries')}
              className="app-btn-primary min-h-[36px] px-3 py-1.5 text-xs font-medium"
            >
              Manage
            </button>
          )}

          {wall.is_owner && (
            <>
              <button
                type="button"
                onClick={() => onManageMemoryWall(wall.id, 'sharing')}
                title="Invite & Collaborators"
                className="app-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs font-medium flex items-center gap-1"
              >
                <MailPlus className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                <span>Invite</span>
              </button>
              <button
                type="button"
                onClick={() => onManageMemoryWall(wall.id, 'settings')}
                title="Memory Wall Settings"
                aria-label={`Settings for ${wall.title}`}
                className="app-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs flex items-center justify-center"
              >
                <Settings className="w-3.5 h-3.5" style={{ color: 'var(--app-muted)' }} />
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleToggleArchiveWall(wall)}
                title={wall.is_archived ? 'Restore wall' : 'Archive wall'}
                aria-label={wall.is_archived ? `Restore ${wall.title}` : `Archive ${wall.title}`}
                className="app-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs flex items-center justify-center disabled:opacity-50"
              >
                {wall.is_archived ? (
                  <ArchiveRestore className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                ) : (
                  <Archive className="w-3.5 h-3.5" style={{ color: 'var(--app-muted)' }} />
                )}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleDeleteWall(wall)}
                title="Delete Memory Wall"
                aria-label={`Delete ${wall.title}`}
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl border hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 flex items-center justify-center disabled:opacity-50"
                style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  if (mode === 'my-calendars') {
    const visibleCalendars = filterArchived(ownedCalendars);
    return (
      <div className="space-y-6">
        <div
          className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
          style={{ borderColor: 'var(--app-border)' }}
        >
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Personal Workspace
            </p>
            <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium" style={{ color: 'var(--app-text)' }}>
              My Advent Calendars
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
              Calendars you created and own. Each calendar has independent photos, themes, and family invitations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="flex items-center gap-1 p-1 rounded-xl border"
              style={{ backgroundColor: 'var(--app-surface-tint)', borderColor: 'var(--app-border)' }}
            >
              {(['active', 'archived', 'all'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setArchiveFilter(tab)}
                  className="px-3 py-1 min-h-[32px] text-xs font-medium rounded-lg capitalize"
                  style={
                    archiveFilter === tab
                      ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                      : { color: 'var(--app-muted)' }
                  }
                >
                  {tab}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onCreateCalendar}
              className="app-btn-primary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>Create Advent Calendar</span>
            </button>
          </div>
        </div>

        {visibleCalendars.length === 0 ? (
          <div className="app-card p-12 text-center space-y-3">
            <CalendarDays className="w-9 h-9 mx-auto" style={{ color: 'var(--app-primary)' }} />
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              {archiveFilter === 'archived'
                ? 'No archived Advent Calendars'
                : 'No personal Advent Calendars yet'}
            </h2>
            <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--app-muted)' }}>
              Create your own private 24-day Advent Calendar with custom themes, daily photographs, and family invitation links.
            </p>
            {archiveFilter !== 'archived' && (
              <button
                type="button"
                onClick={onCreateCalendar}
                className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium inline-flex items-center gap-2"
              >
                <CalendarPlus className="w-4 h-4" />
                <span>Create Advent Calendar</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {visibleCalendars.map(renderCalendarCard)}
          </div>
        )}
      </div>
    );
  }

  if (mode === 'my-memory-walls') {
    const visibleWalls = filterArchived(ownedMemoryWalls);
    return (
      <div className="space-y-6">
        <div
          className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
          style={{ borderColor: 'var(--app-border)' }}
        >
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Personal Workspace
            </p>
            <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium" style={{ color: 'var(--app-text)' }}>
              My Memory Walls
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
              Standalone photo walls with customizable layouts, themes, backgrounds, and private collaborator sharing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="flex items-center gap-1 p-1 rounded-xl border"
              style={{ backgroundColor: 'var(--app-surface-tint)', borderColor: 'var(--app-border)' }}
            >
              {(['active', 'archived', 'all'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setArchiveFilter(tab)}
                  className="px-3 py-1 min-h-[32px] text-xs font-medium rounded-lg capitalize"
                  style={
                    archiveFilter === tab
                      ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                      : { color: 'var(--app-muted)' }
                  }
                >
                  {tab}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onCreateMemoryWall}
              className="app-btn-primary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Create Memory Wall</span>
            </button>
          </div>
        </div>

        {visibleWalls.length === 0 ? (
          <div className="app-card p-12 text-center space-y-3">
            <Images className="w-9 h-9 mx-auto" style={{ color: 'var(--app-primary)' }} />
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              {archiveFilter === 'archived'
                ? 'No archived Memory Walls'
                : 'No personal Memory Walls yet'}
            </h2>
            <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--app-muted)' }}>
              Create a dedicated Memory Wall to collect photographs, dates, captions, and family stories all year round.
            </p>
            {archiveFilter !== 'archived' && (
              <button
                type="button"
                onClick={onCreateMemoryWall}
                className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium inline-flex items-center gap-2"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Create Memory Wall</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {visibleWalls.map(renderMemoryWallCard)}
          </div>
        )}
      </div>
    );
  }

  // 'shared' tab
  const totalShared = sharedCalendars.length + sharedMemoryWalls.length;
  return (
    <div className="space-y-8">
      <div className="pb-5 border-b" style={{ borderColor: 'var(--app-border)' }}>
        <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
          Collaborative &amp; Invited Keepsakes
        </p>
        <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium" style={{ color: 'var(--app-text)' }}>
          Shared With Me
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
          Advent Calendars and Memory Walls created by family or friends where you have been granted Viewer or Editor access.
        </p>
      </div>

      {totalShared === 0 ? (
        <div className="app-card p-12 text-center space-y-3">
          <Users className="w-9 h-9 mx-auto" style={{ color: 'var(--app-primary)' }} />
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Nothing shared with you yet
          </h2>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--app-muted)' }}>
            When someone sends you a private invitation link and you accept it, their Advent Calendar or Memory Wall will appear here with your assigned role.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {sharedCalendars.length > 0 && (
            <div className="space-y-4">
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Shared Advent Calendars ({sharedCalendars.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {sharedCalendars.map(renderCalendarCard)}
              </div>
            </div>
          )}

          {sharedMemoryWalls.length > 0 && (
            <div className="space-y-4">
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Shared Memory Walls ({sharedMemoryWalls.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {sharedMemoryWalls.map(renderMemoryWallCard)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
