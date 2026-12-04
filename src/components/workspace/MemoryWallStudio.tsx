import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  ImagePlus,
  Images,
  Link2,
  MailPlus,
  Palette,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type {
  AccessMode,
  FamilyInvitationRecord,
  MemoryWallDetailResponse,
  MemoryWallEntryRecord,
  MemoryWallLayout,
  MemoryWallMemberRecord,
  MemoryWallRecord,
  ThemeId,
} from '../../types/calendar';
import {
  createFamilyInvitation,
  deleteMemoryWall,
  deleteMemoryWallBackground,
  deleteMemoryWallEntry,
  fetchFamilyInvitations,
  fetchMemoryWallDetail,
  fetchMemoryWallMembers,
  removeMemoryWallMember,
  resendFamilyInvitation,
  revokeFamilyInvitation,
  revokeMemoryWallMember,
  transferMemoryWallOwnership,
  updateMemoryWall,
  updateMemoryWallEntry,
  updateMemoryWallMemberPermissions,
  uploadMemoryWallBackground,
  uploadMemoryWallEntry,
} from '../../lib/api';
import { buildDefaultThemeConfig, FONT_LABELS, mergeThemeConfig } from '../../lib/themes';
import { useToast } from '../ToastContext';
import { ThemeGalleryGrid } from '../admin/ThemeGalleryGrid';
import { ThemeBackgroundLayer } from '../ThemeBackgroundLayer';
import { ThemeEffectsCanvas } from '../ThemeEffectsCanvas';

export type MemoryWallStudioSection = 'entries' | 'design' | 'sharing' | 'settings';

interface MemoryWallStudioProps {
  wallId: string;
  initialSection?: MemoryWallStudioSection;
  onBack: () => void;
  onOpenViewer: (wallId: string) => void;
  onDeleted: () => Promise<void> | void;
  onWorkspaceChanged: () => Promise<void> | void;
}

export function MemoryWallStudio({
  wallId,
  initialSection = 'entries',
  onBack,
  onOpenViewer,
  onDeleted,
  onWorkspaceChanged,
}: MemoryWallStudioProps) {
  const { notify, confirm } = useToast();
  const [section, setSection] = useState<MemoryWallStudioSection>(initialSection);
  const [detail, setDetail] = useState<MemoryWallDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Entry creation & editing state
  const [entryFile, setEntryFile] = useState<File | null>(null);
  const [entryTitle, setEntryTitle] = useState('');
  const [entryCaption, setEntryCaption] = useState('');
  const [entryDescription, setEntryDescription] = useState('');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [uploadingEntry, setUploadingEntry] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [editingEntry, setEditingEntry] = useState<MemoryWallEntryRecord | null>(null);
  const [savingEntryEdit, setSavingEntryEdit] = useState(false);

  // Design & Background state
  const [designDraft, setDesignDraft] = useState<Partial<MemoryWallRecord>>({});
  const [savingDesign, setSavingDesign] = useState(false);
  const [uploadingBg, setUploadingBg] = useState<'desktop' | 'mobile' | null>(null);
  const desktopBgRef = useRef<HTMLInputElement | null>(null);
  const mobileBgRef = useRef<HTMLInputElement | null>(null);

  // Sharing & Collaborators state
  const [invitations, setInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [members, setMembers] = useState<MemoryWallMemberRecord[]>([]);
  const [invitedName, setInvitedName] = useState('');
  const [invitedEmail, setInvitedEmail] = useState('');
  const [invitedRole, setInvitedRole] = useState<'viewer' | 'editor'>('viewer');
  const [expiresInDays, setExpiresInDays] = useState<number>(30);
  const [maxUsesOption, setMaxUsesOption] = useState<string>('10');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [sessionInviteUrls, setSessionInviteUrls] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Settings state
  const [wallTitle, setWallTitle] = useState('');
  const [wallDescription, setWallDescription] = useState('');
  const [wallLayout, setWallLayout] = useState<MemoryWallLayout>('masonry');
  const [wallAccessMode, setWallAccessMode] = useState<AccessMode>('invite');
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection, wallId]);

  const loadWall = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMemoryWallDetail(wallId);
      setDetail(res);
      setWallTitle(res.wall.title);
      setWallDescription(res.wall.description || '');
      setWallLayout(res.wall.layout_style);
      setWallAccessMode(res.wall.access_mode);
      setDesignDraft({
        theme_id: res.wall.theme_id,
        layout_style: res.wall.layout_style,
        background_type: res.wall.background_type,
        background_color: res.wall.background_color,
        use_same_background_on_mobile: res.wall.use_same_background_on_mobile,
        background_effects: res.wall.background_effects,
        typography_settings: res.wall.typography_settings,
        tile_settings: res.wall.tile_settings,
        custom_design_settings: res.wall.custom_design_settings,
      });

      if (res.resource_role === 'owner') {
        const [invRes, memRes] = await Promise.all([
          fetchFamilyInvitations(undefined, wallId).catch(() => ({ invitations: [] })),
          fetchMemoryWallMembers(wallId).catch(() => ({ members: [] })),
        ]);
        setInvitations(invRes.invitations || []);
        setMembers(memRes.members || []);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [wallId]);

  useEffect(() => {
    void loadWall();
  }, [loadWall]);

  const wall = detail?.wall;
  const isOwner = detail?.resource_role === 'owner';
  const canEdit = Boolean(detail?.can_edit_content);
  const canCustomize = Boolean(detail?.can_customize_theme);

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryFile && !entryTitle.trim() && !entryCaption.trim() && !entryDescription.trim()) {
      notify('Please select a photograph or enter a memory story.', 'error');
      return;
    }
    if (entryFile && entryFile.size > 20 * 1024 * 1024) {
      notify('Photographs must be 20 MB or smaller.', 'error');
      return;
    }

    setUploadingEntry(true);
    setUploadPercent(5);
    try {
      await uploadMemoryWallEntry(
        wallId,
        entryFile,
        {
          title: entryTitle.trim(),
          caption: entryCaption.trim(),
          description: entryDescription.trim(),
          entry_date: entryDate || null,
        },
        (pct) => setUploadPercent(pct)
      );
      setEntryFile(null);
      setEntryTitle('');
      setEntryCaption('');
      setEntryDescription('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      notify('Memory added to the wall.', 'success');
      await Promise.all([loadWall(), onWorkspaceChanged()]);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setUploadingEntry(false);
      setUploadPercent(0);
    }
  };

  const handleSaveEntryEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setSavingEntryEdit(true);
    try {
      await updateMemoryWallEntry(wallId, editingEntry.id, {
        title: editingEntry.title,
        caption: editingEntry.caption,
        description: editingEntry.description,
        entry_date: editingEntry.entry_date,
      });
      setEditingEntry(null);
      notify('Memory entry updated.', 'success');
      await loadWall();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingEntryEdit(false);
    }
  };

  const handleDeleteEntry = async (entry: MemoryWallEntryRecord) => {
    const ok = await confirm({
      title: `Delete "${entry.title || 'this memory'}"?`,
      description: 'This permanently removes this entry and its stored photo from the Memory Wall.',
      confirmLabel: 'Delete Memory',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteMemoryWallEntry(wallId, entry.id);
      notify('Memory removed.', 'success');
      await Promise.all([loadWall(), onWorkspaceChanged()]);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleApplyPreset = (themeId: ThemeId) => {
    const presetDefaults = buildDefaultThemeConfig(themeId, wallId);
    setDesignDraft((prev) => ({
      ...prev,
      theme_id: themeId,
      background_type: presetDefaults.background_type,
      background_color: presetDefaults.background_color,
      background_effects: presetDefaults.background_effects,
      typography_settings: presetDefaults.typography_settings,
      tile_settings: presetDefaults.tile_settings,
      custom_design_settings: presetDefaults.custom_design_settings,
    }));
  };

  const handleSaveDesign = async () => {
    setSavingDesign(true);
    try {
      await updateMemoryWall(wallId, designDraft);
      notify('Memory Wall theme and design saved.', 'success');
      await Promise.all([loadWall(), onWorkspaceChanged()]);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingDesign(false);
    }
  };

  const handleBgUpload = async (file: File | undefined, device: 'desktop' | 'mobile') => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      notify('Background image must be 20 MB or smaller.', 'error');
      return;
    }
    setUploadingBg(device);
    try {
      const res = await uploadMemoryWallBackground(wallId, file, device);
      setDesignDraft((prev) => ({
        ...prev,
        background_type: 'image',
        use_same_background_on_mobile: res.memoryWall.use_same_background_on_mobile,
      }));
      notify(`${device === 'desktop' ? 'Desktop' : 'Mobile'} background uploaded.`, 'success');
      await loadWall();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setUploadingBg(null);
    }
  };

  const handleBgDelete = async (device: 'desktop' | 'mobile') => {
    try {
      await deleteMemoryWallBackground(wallId, device);
      notify(`Removed ${device} custom background.`, 'success');
      await loadWall();
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingInvite(true);
    try {
      const maxUses = maxUsesOption === 'unlimited' ? null : Number(maxUsesOption);
      const res = await createFamilyInvitation(
        {
          invited_name: invitedName.trim() || 'Family & Friends',
          invited_email: invitedEmail.trim(),
          expires_in_days: expiresInDays > 0 ? expiresInDays : null,
          max_uses: maxUses,
          resource_type: 'memory_wall',
          invited_role: invitedRole,
        },
        undefined,
        wallId
      );
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestInviteUrl(url);
      setSessionInviteUrls((prev) => ({ ...prev, [res.invitation.id]: url }));
      setInvitations((prev) => [res.invitation, ...prev]);
      setInvitedName('');
      setInvitedEmail('');
      notify('Memory Wall invitation link created.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyInvite = async (inv: FamilyInvitationRecord) => {
    const existing = sessionInviteUrls[inv.id];
    if (existing) {
      await navigator.clipboard?.writeText(existing);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId(null), 2000);
      notify('Invitation link copied.', 'success');
      return;
    }
    try {
      const res = await resendFamilyInvitation(inv.id, undefined, wallId);
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestInviteUrl(url);
      setSessionInviteUrls((prev) => ({ ...prev, [inv.id]: url }));
      setInvitations((prev) => prev.map((i) => (i.id === inv.id ? res.invitation : i)));
      await navigator.clipboard?.writeText(url);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId(null), 2000);
      notify('Fresh invitation link generated and copied.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRevokeInvite = async (inv: FamilyInvitationRecord) => {
    const ok = await confirm({
      title: `Revoke invitation for "${inv.invited_name}"?`,
      description: 'This link will stop working immediately.',
      confirmLabel: 'Revoke Link',
      destructive: true,
    });
    if (!ok) return;
    try {
      await revokeFamilyInvitation(inv.id, undefined, wallId);
      setInvitations((prev) =>
        prev.map((x) => (x.id === inv.id ? { ...x, status: 'revoked' } : x))
      );
      notify('Invitation revoked.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleMemberRole = async (member: MemoryWallMemberRecord, nextRole: 'viewer' | 'editor') => {
    try {
      await updateMemoryWallMemberPermissions(wallId, member.id, {
        resource_role: nextRole,
        can_upload_photos: nextRole === 'editor',
        can_customize_theme: nextRole === 'viewer' ? false : member.can_customize_theme,
      });
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? {
                ...m,
                resource_role: nextRole,
                can_upload_photos: nextRole === 'editor',
                can_customize_theme: nextRole === 'viewer' ? false : m.can_customize_theme,
              }
            : m
        )
      );
      notify(`Updated collaborator role to ${nextRole}.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleMemberThemeToggle = async (member: MemoryWallMemberRecord, nextVal: boolean) => {
    try {
      await updateMemoryWallMemberPermissions(wallId, member.id, {
        can_customize_theme: nextVal,
      });
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, can_customize_theme: nextVal } : m))
      );
      notify('Collaborator permissions updated.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRevokeMember = async (member: MemoryWallMemberRecord) => {
    try {
      await revokeMemoryWallMember(wallId, member.id);
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, access_status: 'revoked' } : m))
      );
      notify('Collaborator access revoked.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRemoveMember = async (member: MemoryWallMemberRecord) => {
    try {
      await removeMemoryWallMember(wallId, member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      notify('Collaborator removed.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleTransferOwnership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget.trim()) {
      notify('Enter the recipient user email or user ID.', 'error');
      return;
    }
    const ok = await confirm({
      title: `Transfer ownership of "${wall?.title}"?`,
      description: `Ownership will move to ${transferTarget.trim()}. You will remain an Editor on this Memory Wall.`,
      confirmLabel: 'Transfer Ownership',
      destructive: true,
    });
    if (!ok) return;

    setTransferring(true);
    try {
      await transferMemoryWallOwnership(wallId, transferTarget.trim());
      setTransferTarget('');
      notify('Ownership transferred successfully.', 'success');
      await Promise.all([loadWall(), onWorkspaceChanged()]);
      setSection('entries');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setTransferring(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallTitle.trim()) {
      notify('Memory Wall title cannot be empty.', 'error');
      return;
    }
    setSavingSettings(true);
    try {
      await updateMemoryWall(wallId, {
        title: wallTitle.trim(),
        description: wallDescription.trim(),
        layout_style: wallLayout,
        access_mode: wallAccessMode,
      });
      notify('Memory Wall settings saved.', 'success');
      await Promise.all([loadWall(), onWorkspaceChanged()]);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!wall) return;
    try {
      await updateMemoryWall(wallId, { is_archived: !wall.is_archived });
      notify(wall.is_archived ? 'Memory Wall restored.' : 'Memory Wall archived.', 'success');
      await Promise.all([loadWall(), onWorkspaceChanged()]);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleDeleteWall = async () => {
    if (!wall) return;
    const ok = await confirm({
      title: `Delete "${wall.title}" permanently?`,
      description: 'All photographs, captions, invitations, and settings for this Memory Wall will be permanently erased.',
      confirmLabel: 'Delete Forever',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteMemoryWall(wallId);
      notify(`Deleted "${wall.title}".`, 'success');
      await onDeleted();
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  if (loading) {
    return (
      <div className="app-card p-10 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
        Loading Memory Wall Studio...
      </div>
    );
  }

  if (error || !detail || !wall) {
    return (
      <div className="app-card p-10 text-center space-y-4">
        <p className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
          Unable to Open Memory Wall
        </p>
        <p className="text-sm" style={{ color: 'var(--app-muted)' }}>
          {error || 'You may not have access to this Memory Wall.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="app-btn-secondary min-h-[40px] px-4 py-2 text-xs font-medium inline-flex items-center gap-2"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to My Memory Walls</span>
        </button>
      </div>
    );
  }

  const previewTheme = mergeThemeConfig(
    {
      ...wall,
      ...designDraft,
      theme_id: (designDraft.theme_id || wall.theme_id) as ThemeId,
      calendar_id: wall.id,
    },
    wall.id
  );

  return (
    <div className="space-y-6">
      {/* Studio Header */}
      <div
        className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-80"
            style={{ color: 'var(--app-primary)' }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Memory Walls</span>
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-serif-display text-3xl sm:text-4xl font-medium" style={{ color: 'var(--app-text)' }}>
              {wall.title}
            </h1>
            <span
              className="text-xs font-medium px-2.5 py-0.5 rounded-md border capitalize"
              style={{
                borderColor: 'var(--app-border)',
                backgroundColor: 'var(--app-primary-soft)',
                color: 'var(--app-primary)',
              }}
            >
              {detail.resource_role || 'viewer'}
            </span>
            {wall.is_archived && (
              <span
                className="text-xs font-medium px-2.5 py-0.5 rounded-md border"
                style={{ borderColor: 'var(--app-warning)', color: 'var(--app-warning)' }}
              >
                Archived
              </span>
            )}
          </div>
          {wall.description && (
            <p className="text-sm max-w-2xl" style={{ color: 'var(--app-muted)' }}>
              {wall.description}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenViewer(wall.id)}
          className="app-btn-primary min-h-[42px] px-4 py-2 text-xs font-medium inline-flex items-center gap-2 self-start md:self-auto"
        >
          <ExternalLink className="w-4 h-4" />
          <span>Open Public / Family Viewer</span>
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div
        className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl border w-fit"
        style={{ backgroundColor: 'var(--app-surface-tint)', borderColor: 'var(--app-border)' }}
      >
        <button
          type="button"
          onClick={() => setSection('entries')}
          className="px-3.5 py-2 text-xs font-medium rounded-xl flex items-center gap-1.5"
          style={
            section === 'entries'
              ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
              : { color: 'var(--app-muted)' }
          }
        >
          <Images className="w-3.5 h-3.5" />
          <span>Memories ({detail.entries.length})</span>
        </button>

        {canCustomize && (
          <button
            type="button"
            onClick={() => setSection('design')}
            className="px-3.5 py-2 text-xs font-medium rounded-xl flex items-center gap-1.5"
            style={
              section === 'design'
                ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                : { color: 'var(--app-muted)' }
            }
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Design &amp; Backgrounds</span>
          </button>
        )}

        {isOwner && (
          <>
            <button
              type="button"
              onClick={() => setSection('sharing')}
              className="px-3.5 py-2 text-xs font-medium rounded-xl flex items-center gap-1.5"
              style={
                section === 'sharing'
                  ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                  : { color: 'var(--app-muted)' }
              }
            >
              <Users className="w-3.5 h-3.5" />
              <span>Sharing &amp; Collaborators</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className="px-3.5 py-2 text-xs font-medium rounded-xl flex items-center gap-1.5"
              style={
                section === 'settings'
                  ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                  : { color: 'var(--app-muted)' }
              }
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </>
        )}
      </div>

      {/* SECTION 1: MEMORIES & ENTRIES */}
      {section === 'entries' && (
        <div className="space-y-6">
          {canEdit && (
            <form onSubmit={handleAddEntry} className="app-card p-5 sm:p-6 space-y-4">
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Add a Memory
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Memory Title
                  </label>
                  <input
                    type="text"
                    value={entryTitle}
                    onChange={(e) => setEntryTitle(e.target.value)}
                    placeholder="e.g. First Snowfall Together"
                    className="app-input w-full min-h-[42px] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Memory Date
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="app-input w-full min-h-[42px] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Photograph (up to 20 MB)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
                    onChange={(e) => setEntryFile(e.target.files?.[0] || null)}
                    className="app-input w-full min-h-[42px] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Caption
                  </label>
                  <input
                    type="text"
                    value={entryCaption}
                    onChange={(e) => setEntryCaption(e.target.value)}
                    placeholder="Short Polaroid caption"
                    className="app-input w-full min-h-[42px] px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Story / Description
                  </label>
                  <input
                    type="text"
                    value={entryDescription}
                    onChange={(e) => setEntryDescription(e.target.value)}
                    placeholder="Full memory note or message for family"
                    className="app-input w-full min-h-[42px] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              {uploadingEntry && (
                <div className="space-y-1">
                  <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--app-border)' }}>
                    <div
                      className="h-full transition-all"
                      style={{ width: `${uploadPercent}%`, backgroundColor: 'var(--app-primary)' }}
                    />
                  </div>
                  <p className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                    Uploading memory ({uploadPercent}%)...
                  </p>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={uploadingEntry}
                  className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-2 disabled:opacity-60"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>{uploadingEntry ? 'Saving Memory...' : 'Add to Memory Wall'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Edit Modal / Inline Form */}
          {editingEntry && (
            <form
              onSubmit={handleSaveEntryEdit}
              className="app-card p-5 sm:p-6 space-y-4"
              style={{ borderColor: 'var(--app-primary)' }}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                  Edit Memory
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="text-xs font-medium"
                  style={{ color: 'var(--app-muted)' }}
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={editingEntry.title}
                  onChange={(e) => setEditingEntry({ ...editingEntry, title: e.target.value })}
                  placeholder="Title"
                  className="app-input min-h-[42px] px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={editingEntry.caption}
                  onChange={(e) => setEditingEntry({ ...editingEntry, caption: e.target.value })}
                  placeholder="Caption"
                  className="app-input min-h-[42px] px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  value={editingEntry.entry_date}
                  onChange={(e) => setEditingEntry({ ...editingEntry, entry_date: e.target.value })}
                  className="app-input min-h-[42px] px-3 py-2 text-sm"
                />
              </div>
              <textarea
                rows={2}
                value={editingEntry.description}
                onChange={(e) => setEditingEntry({ ...editingEntry, description: e.target.value })}
                placeholder="Description"
                className="app-input w-full px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="app-btn-secondary min-h-[38px] px-4 py-1.5 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEntryEdit}
                  className="app-btn-primary min-h-[38px] px-4 py-1.5 text-xs font-medium"
                >
                  {savingEntryEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}

          {/* Entries List */}
          {detail.entries.length === 0 ? (
            <div className="app-card p-12 text-center space-y-2">
              <Images className="w-8 h-8 mx-auto" style={{ color: 'var(--app-primary)' }} />
              <p className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                No memories added yet
              </p>
              <p className="text-sm" style={{ color: 'var(--app-muted)' }}>
                {canEdit
                  ? 'Upload your first photograph and story above to begin filling this Memory Wall.'
                  : 'Memories added by the owner or editors will appear here.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {detail.entries.map((entry) => (
                <div key={entry.id} className="app-card overflow-hidden flex flex-col justify-between">
                  <div>
                    {(entry.thumbnail_url || entry.photo_url) && (
                      <div
                        className="aspect-[4/3] border-b overflow-hidden"
                        style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
                      >
                        <img
                          src={entry.thumbnail_url || entry.photo_url || ''}
                          alt={entry.title || entry.caption || 'Memory'}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-serif-display text-xl truncate" style={{ color: 'var(--app-text)' }}>
                          {entry.title || 'Untitled Memory'}
                        </p>
                        <span className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--app-muted)' }}>
                          {entry.entry_date}
                        </span>
                      </div>
                      {entry.caption && (
                        <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
                          {entry.caption}
                        </p>
                      )}
                      {entry.description && (
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                          {entry.description}
                        </p>
                      )}
                    </div>
                  </div>
                  {canEdit && (
                    <div
                      className="px-4 py-2.5 border-t flex items-center justify-end gap-2"
                      style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
                    >
                      <button
                        type="button"
                        onClick={() => setEditingEntry(entry)}
                        className="app-btn-secondary min-h-[34px] px-3 py-1 text-xs font-medium flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteEntry(entry)}
                        className="min-h-[34px] px-3 py-1 rounded-xl border hover:border-rose-300 hover:bg-rose-50 text-xs hover:text-rose-700 flex items-center gap-1"
                        style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: DESIGN & CUSTOM BACKGROUNDS */}
      {section === 'design' && canCustomize && (
        <div className="space-y-6">
          {/* Live Contained Preview */}
          <div
            className="relative rounded-3xl border overflow-hidden min-h-[220px] p-6 sm:p-8 flex flex-col justify-center"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <ThemeBackgroundLayer theme={previewTheme} contained />
            <ThemeEffectsCanvas
              effects={previewTheme.background_effects}
              accentColor={previewTheme.typography_settings?.accentColor}
              isDark={Boolean(previewTheme.custom_design_settings?.isDark)}
              contained
            />
            <div className="relative z-20 max-w-xl space-y-2">
              <span
                className="inline-block text-[11px] font-medium px-2.5 py-0.5 rounded-md border"
                style={{
                  backgroundColor: previewTheme.tile_settings.cardBg,
                  borderColor: previewTheme.tile_settings.borderColor,
                  color: previewTheme.typography_settings.accentColor,
                }}
              >
                Live Wall Preview · {designDraft.layout_style || wall.layout_style} layout
              </span>
              <h2
                className="font-serif-display text-3xl sm:text-4xl font-medium"
                style={{ color: previewTheme.typography_settings.titleColor }}
              >
                {wall.title}
              </h2>
              {wall.description && (
                <p className="text-sm" style={{ color: previewTheme.typography_settings.subtitleColor }}>
                  {wall.description}
                </p>
              )}
            </div>
          </div>

          {/* Preset Themes */}
          <div className="app-card p-6 space-y-4">
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Theme Presets
            </h2>
            <ThemeGalleryGrid
              selectedThemeId={(designDraft.theme_id || wall.theme_id) as ThemeId}
              onSelectTheme={handleApplyPreset}
              compact
            />
          </div>

          {/* Layout, Typography, Background Color & Custom Background Uploads */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="app-card p-6 space-y-4">
              <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Layout, Fonts &amp; Colors
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Wall Layout
                  </label>
                  <select
                    value={designDraft.layout_style || wall.layout_style}
                    onChange={(e) =>
                      setDesignDraft((p) => ({ ...p, layout_style: e.target.value as MemoryWallLayout }))
                    }
                    className="app-input w-full min-h-[42px] px-3 py-2 text-sm"
                  >
                    <option value="masonry">Masonry Collage</option>
                    <option value="grid">Balanced Grid</option>
                    <option value="timeline">Chronological Timeline</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Heading Font
                  </label>
                  <select
                    value={previewTheme.typography_settings.titleFont}
                    onChange={(e) =>
                      setDesignDraft((p) => ({
                        ...p,
                        typography_settings: {
                          ...previewTheme.typography_settings,
                          titleFont: e.target.value as keyof typeof FONT_LABELS,
                        },
                      }))
                    }
                    className="app-input w-full min-h-[42px] px-3 py-2 text-sm"
                  >
                    {Object.entries(FONT_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Background Color
                  </label>
                  <input
                    type="color"
                    value={previewTheme.background_color}
                    onChange={(e) =>
                      setDesignDraft((p) => ({
                        ...p,
                        background_type: p.background_type === 'image' ? 'image' : 'solid',
                        background_color: e.target.value,
                      }))
                    }
                    className="w-full h-11 rounded-xl border p-1 cursor-pointer"
                    style={{ borderColor: 'var(--app-border)' }}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Accent Color
                  </label>
                  <input
                    type="color"
                    value={previewTheme.typography_settings.accentColor}
                    onChange={(e) =>
                      setDesignDraft((p) => ({
                        ...p,
                        typography_settings: {
                          ...previewTheme.typography_settings,
                          accentColor: e.target.value,
                        },
                      }))
                    }
                    className="w-full h-11 rounded-xl border p-1 cursor-pointer"
                    style={{ borderColor: 'var(--app-border)' }}
                  />
                </div>
              </div>

              <label
                className="flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
              >
                <span className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                  Enable Ambient Snow / Sparkle Effects
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(previewTheme.background_effects.enabled)}
                  onChange={(e) =>
                    setDesignDraft((p) => ({
                      ...p,
                      background_effects: {
                        ...previewTheme.background_effects,
                        enabled: e.target.checked,
                      },
                    }))
                  }
                  className="w-4 h-4"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </label>
            </div>

            <div className="app-card p-6 space-y-4">
              <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Custom Desktop &amp; Mobile Backgrounds
              </h3>
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                Upload optional custom background images independently for desktop and mobile viewports (JPG, PNG, WEBP, AVIF up to 20 MB).
              </p>

              <div className="space-y-3">
                <div
                  className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
                >
                  <div>
                    <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                      Desktop Background
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
                      {wall.has_desktop_image ? 'Custom image uploaded' : 'Using theme background'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={desktopBgRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
                      className="hidden"
                      onChange={(e) => void handleBgUpload(e.target.files?.[0], 'desktop')}
                    />
                    <button
                      type="button"
                      disabled={uploadingBg === 'desktop'}
                      onClick={() => desktopBgRef.current?.click()}
                      className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingBg === 'desktop' ? 'Uploading...' : 'Upload Desktop'}</span>
                    </button>
                    {wall.has_desktop_image && (
                      <button
                        type="button"
                        onClick={() => void handleBgDelete('desktop')}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs"
                        style={{ borderColor: 'var(--app-border)', color: 'var(--app-error)' }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--app-border)', backgroundColor: 'var(--app-background)' }}
                >
                  <div>
                    <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                      Mobile Background
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
                      {wall.has_mobile_image ? 'Dedicated mobile image active' : 'Inherits desktop background'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={mobileBgRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
                      className="hidden"
                      onChange={(e) => void handleBgUpload(e.target.files?.[0], 'mobile')}
                    />
                    <button
                      type="button"
                      disabled={uploadingBg === 'mobile'}
                      onClick={() => mobileBgRef.current?.click()}
                      className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingBg === 'mobile' ? 'Uploading...' : 'Upload Mobile'}</span>
                    </button>
                    {wall.has_mobile_image && (
                      <button
                        type="button"
                        onClick={() => void handleBgDelete('mobile')}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs"
                        style={{ borderColor: 'var(--app-border)', color: 'var(--app-error)' }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => handleApplyPreset(wall.theme_id)}
              className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Draft to Preset</span>
            </button>
            <button
              type="button"
              disabled={savingDesign}
              onClick={() => void handleSaveDesign()}
              className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-1.5 disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>{savingDesign ? 'Saving Design...' : 'Save Wall Design'}</span>
            </button>
          </div>
        </div>
      )}

      {/* SECTION 3: SHARING, INVITATIONS, COLLABORATORS & OWNERSHIP TRANSFER */}
      {section === 'sharing' && isOwner && (
        <div className="space-y-6">
          {/* Create Invite */}
          <form onSubmit={handleCreateInvite} className="app-card p-6 space-y-4">
            <div>
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Invite Collaborators &amp; Viewers
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--app-muted)' }}>
                Grant Viewer (read-only) or Editor (can add &amp; edit memories) access specifically for this Memory Wall.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                value={invitedName}
                onChange={(e) => setInvitedName(e.target.value)}
                placeholder="Recipient Name (Optional)"
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              />
              <input
                type="email"
                value={invitedEmail}
                onChange={(e) => setInvitedEmail(e.target.value)}
                placeholder="Email (Optional)"
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              />
              <select
                value={invitedRole}
                onChange={(e) => setInvitedRole(e.target.value as 'viewer' | 'editor')}
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              >
                <option value="viewer">Viewer (View Only)</option>
                <option value="editor">Editor (Can Upload &amp; Edit)</option>
              </select>
              <select
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(Number(e.target.value))}
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              >
                <option value={7}>Expires in 7 days</option>
                <option value={30}>Expires in 30 days</option>
                <option value={90}>Expires in 90 days</option>
                <option value={0}>No expiration</option>
              </select>
              <select
                value={maxUsesOption}
                onChange={(e) => setMaxUsesOption(e.target.value)}
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              >
                <option value="1">1 use</option>
                <option value="10">Up to 10 uses</option>
                <option value="25">Up to 25 uses</option>
                <option value="unlimited">Unlimited uses</option>
              </select>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingInvite}
                className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-2 disabled:opacity-60"
              >
                <Link2 className="w-4 h-4" />
                <span>{creatingInvite ? 'Generating...' : 'Generate Invitation Link'}</span>
              </button>
            </div>

            {latestInviteUrl && (
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{ borderColor: 'var(--app-primary)', backgroundColor: 'var(--app-background)' }}
              >
                <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
                  Invitation URL Ready
                </p>
                <p className="text-xs break-all select-all" style={{ color: 'var(--app-text)' }}>
                  {latestInviteUrl}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(latestInviteUrl);
                    notify('Invitation URL copied.', 'success');
                  }}
                  className="app-btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy URL</span>
                </button>
              </div>
            )}
          </form>

          {/* Invitations History */}
          <div className="app-card overflow-hidden">
            <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--app-border)' }}>
              <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Memory Wall Invitations ({invitations.length})
              </h3>
            </div>
            {invitations.length === 0 ? (
              <div className="p-8 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
                No invitations generated for this Memory Wall yet.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
                {invitations.map((inv) => {
                  const isUnlimited = inv.max_uses === null || inv.max_uses === undefined;
                  return (
                    <div
                      key={inv.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{ borderColor: 'var(--app-border)' }}
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                            {inv.invited_name}
                          </span>
                          <span
                            className="text-[11px] px-2 py-0.5 rounded-md border capitalize"
                            style={{ borderColor: 'var(--app-border)', color: 'var(--app-primary)' }}
                          >
                            {inv.invited_role || 'viewer'}
                          </span>
                          <span className="text-xs capitalize" style={{ color: 'var(--app-muted)' }}>
                            · {inv.status}
                          </span>
                        </div>
                        <p className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                          Uses: {inv.use_count} / {isUnlimited ? 'Unlimited' : inv.max_uses} · Token {inv.token_prefix}…
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {inv.status !== 'revoked' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopyInvite(inv)}
                              className="app-btn-secondary min-h-[34px] px-3 py-1 text-xs font-medium flex items-center gap-1"
                            >
                              {copiedId === inv.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedId === inv.id ? 'Copied' : 'Copy Link'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRevokeInvite(inv)}
                              className="min-h-[34px] px-3 py-1 rounded-xl border text-xs flex items-center gap-1"
                              style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                            >
                              <Ban className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Collaborators List */}
          <div className="app-card overflow-hidden">
            <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--app-border)' }}>
              <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Collaborators &amp; Permissions ({members.length})
              </h3>
            </div>
            {members.length === 0 ? (
              <div className="p-8 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
                No collaborators have accepted an invitation yet.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
                {members.map((m) => (
                  <div
                    key={m.id}
                    className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--app-border)' }}
                  >
                    <div>
                      <p className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                        {m.member_name || m.account_name || 'Guest'} ·{' '}
                        <span
                          className="text-xs capitalize"
                          style={{
                            color: m.access_status === 'active' ? 'var(--app-success)' : 'var(--app-error)',
                          }}
                        >
                          {m.access_status}
                        </span>
                      </p>
                      <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                        {m.member_email || 'Guest session'} · Joined {m.created_at.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {m.resource_role !== 'owner' && (
                        <>
                          <select
                            value={m.resource_role === 'editor' ? 'editor' : 'viewer'}
                            onChange={(e) =>
                              void handleMemberRole(m, e.target.value as 'viewer' | 'editor')
                            }
                            className="app-input min-h-[36px] px-2.5 py-1 text-xs"
                          >
                            <option value="viewer">Viewer (Read Only)</option>
                            <option value="editor">Editor (Can Upload &amp; Edit)</option>
                          </select>
                          {m.resource_role === 'editor' && (
                            <label
                              className="min-h-[36px] px-2.5 py-1 rounded-xl border text-xs flex items-center gap-1.5 cursor-pointer"
                              style={{ borderColor: 'var(--app-border)', color: 'var(--app-text)' }}
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(m.can_customize_theme)}
                                onChange={(e) => void handleMemberThemeToggle(m, e.target.checked)}
                              />
                              <span>Theme Access</span>
                            </label>
                          )}
                          {m.access_status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeMember(m)}
                              className="app-btn-secondary min-h-[36px] px-3 py-1 text-xs"
                            >
                              Revoke
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(m)}
                            className="min-h-[36px] px-2.5 py-1 rounded-xl border text-xs"
                            style={{ borderColor: 'var(--app-border)', color: 'var(--app-error)' }}
                          >
                            Remove
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Ownership Transfer */}
          <form onSubmit={handleTransferOwnership} className="app-card p-6 space-y-3">
            <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Transfer Ownership
            </h3>
            <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
              Transfer full ownership of this Memory Wall to another registered user by email address or user ID. You will stay as an Editor.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={transferTarget}
                onChange={(e) => setTransferTarget(e.target.value)}
                placeholder="Recipient account email or user ID"
                className="app-input flex-1 min-h-[42px] px-3.5 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={transferring}
                className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                <span>{transferring ? 'Transferring...' : 'Transfer Ownership'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SECTION 4: SETTINGS & LIFECYCLE */}
      {section === 'settings' && isOwner && (
        <div className="space-y-6 max-w-3xl">
          <form onSubmit={handleSaveSettings} className="app-card p-6 space-y-4">
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Memory Wall Settings
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                  Title
                </label>
                <input
                  type="text"
                  value={wallTitle}
                  onChange={(e) => setWallTitle(e.target.value)}
                  className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                  Description
                </label>
                <textarea
                  rows={3}
                  value={wallDescription}
                  onChange={(e) => setWallDescription(e.target.value)}
                  className="app-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Default Layout
                  </label>
                  <select
                    value={wallLayout}
                    onChange={(e) => setWallLayout(e.target.value as MemoryWallLayout)}
                    className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
                  >
                    <option value="masonry">Masonry Collage</option>
                    <option value="grid">Balanced Grid</option>
                    <option value="timeline">Chronological Timeline</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    Privacy Mode
                  </label>
                  <select
                    value={wallAccessMode}
                    onChange={(e) => setWallAccessMode(e.target.value as AccessMode)}
                    className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
                  >
                    <option value="invite">Private (Invited Only)</option>
                    <option value="public">Public Viewer Link</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>{savingSettings ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </div>
          </form>

          <div className="app-card p-6 space-y-4">
            <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Lifecycle Management
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleArchiveToggle()}
                className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-2"
              >
                {wall.is_archived ? (
                  <>
                    <ArchiveRestore className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
                    <span>Restore From Archive</span>
                  </>
                ) : (
                  <>
                    <Archive className="w-4 h-4" style={{ color: 'var(--app-muted)' }} />
                    <span>Archive Memory Wall</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleDeleteWall()}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 text-xs font-medium flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Memory Wall Permanently</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
