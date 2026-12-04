import React, { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  LayoutGrid,
  Lock,
  Settings,
  X,
} from 'lucide-react';
import type {
  MemoryWallDetailResponse,
  MemoryWallEntryRecord,
  MemoryWallLayout,
} from '../../types/calendar';
import { fetchMemoryWallDetail, uploadMemoryWallEntry } from '../../lib/api';
import {
  FONT_FAMILY_MAP,
  getPhotoFrameStyles,
  getShadowStyle,
  mergeThemeConfig,
} from '../../lib/themes';
import { ThemeBackgroundLayer } from '../ThemeBackgroundLayer';
import { ThemeEffectsCanvas } from '../ThemeEffectsCanvas';
import { useToast } from '../ToastContext';
import { useOverlayBack } from '../../lib/overlayHistory';

interface MemoryWallViewerPageProps {
  wallId: string;
  isAuthenticated: boolean;
  onBackWorkspace: () => void;
  onManageWall: (wallId: string) => void;
  onNavigateLogin: () => void;
  onNavigateSignUp: () => void;
}

export function MemoryWallViewerPage({
  wallId,
  isAuthenticated,
  onBackWorkspace,
  onManageWall,
  onNavigateLogin,
  onNavigateSignUp,
}: MemoryWallViewerPageProps) {
  const { notify } = useToast();
  const [detail, setDetail] = useState<MemoryWallDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [viewLayout, setViewLayout] = useState<MemoryWallLayout>('masonry');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Quick-add drawer for authorized editors/owners
  const [addOpen, setAddOpen] = useState(false);
  const [addFile, setAddFile] = useState<File | null>(null);
  const [addTitle, setAddTitle] = useState('');
  const [addCaption, setAddCaption] = useState('');
  const [addDescription, setAddDescription] = useState('');
  const [addDate, setAddDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [adding, setAdding] = useState(false);
  const addFileRef = useRef<HTMLInputElement | null>(null);

  useOverlayBack('memory-wall-quick-add', addOpen, () => setAddOpen(false));
  useOverlayBack('memory-wall-lightbox', lightboxIndex !== null, () => setLightboxIndex(null));

  const loadWall = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMemoryWallDetail(wallId);
      setDetail(res);
      setViewLayout(res.wall.layout_style || 'masonry');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [wallId]);

  useEffect(() => {
    void loadWall();
  }, [loadWall]);

  useEffect(() => {
    const defaultTitle = '24 Little Moments – Family Advent Calendars & Memory Walls';
    if (detail && !detail.requires_access && detail.wall?.title) {
      document.title = `${detail.wall.title} · 24 Little Moments`;
    } else {
      document.title = defaultTitle;
    }
    return () => {
      document.title = defaultTitle;
    };
  }, [detail]);

  const sortedEntries = useMemo(() => {
    const list = [...(detail?.entries || [])];
    list.sort((a, b) =>
      sortOrder === 'newest'
        ? b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at)
        : a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at)
    );
    return list;
  }, [detail?.entries, sortOrder]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addFile && !addTitle.trim() && !addCaption.trim()) {
      notify('Please select a photo or enter a title.', 'error');
      return;
    }
    setAdding(true);
    try {
      await uploadMemoryWallEntry(wallId, addFile, {
        title: addTitle.trim(),
        caption: addCaption.trim(),
        description: addDescription.trim(),
        entry_date: addDate || null,
      });
      setAddFile(null);
      setAddTitle('');
      setAddCaption('');
      setAddDescription('');
      if (addFileRef.current) addFileRef.current.value = '';
      setAddOpen(false);
      notify('Memory added.', 'success');
      await loadWall();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setAdding(false);
    }
  };

  if (loading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center px-4"
        style={{ backgroundColor: 'var(--app-background)' }}
      >
        <p className="font-serif-display text-2xl" style={{ color: 'var(--app-muted)' }}>
          Opening Memory Wall...
        </p>
      </div>
    );
  }

  if (error || !detail || detail.requires_access) {
    return (
      <div
        className="min-h-screen flex items-center justify-center px-4 py-12"
        style={{ backgroundColor: 'var(--app-background)' }}
      >
        <div className="app-surface max-w-md w-full p-8 text-center space-y-4">
          <div
            className="w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto"
            style={{
              backgroundColor: 'var(--app-background)',
              borderColor: 'var(--app-border)',
              color: 'var(--app-primary)',
            }}
          >
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="font-serif-display text-3xl" style={{ color: 'var(--app-text)' }}>
            {detail?.wall?.title || 'Private Memory Wall'}
          </h1>
          <p className="text-sm" style={{ color: 'var(--app-muted)' }}>
            {error ||
              'This Memory Wall is private. Sign in with an authorized account or open your personal invitation link to view it.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onBackWorkspace}
                className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium"
              >
                Back to My Workspace
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onNavigateLogin}
                  className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={onNavigateSignUp}
                  className="app-btn-secondary min-h-[44px] px-5 py-2.5 text-sm font-medium"
                >
                  Create Account
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const wall = detail.wall;
  const theme = mergeThemeConfig({ ...wall, calendar_id: wall.id }, wall.id);
  const isDark = Boolean(theme.custom_design_settings?.isDark);
  const titleFont = FONT_FAMILY_MAP[theme.typography_settings.titleFont || 'cormorant'];
  const bodyFont = FONT_FAMILY_MAP[theme.typography_settings.bodyFont || 'plus-jakarta'];
  const frameStyles = getPhotoFrameStyles(
    theme.tile_settings.photoFrameStyle || 'polaroid',
    theme.tile_settings,
    theme.typography_settings.accentColor,
    isDark
  );

  const openLightbox = (entry: MemoryWallEntryRecord) => {
    const idx = sortedEntries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) setLightboxIndex(idx);
  };

  const activeLightbox = lightboxIndex !== null ? sortedEntries[lightboxIndex] : null;

  return (
    <div
      className="min-h-screen flex flex-col relative overflow-x-hidden"
      style={
        {
          fontFamily: bodyFont,
          backgroundColor: theme.background_color,
          color: theme.typography_settings.titleColor,
        } as CSSProperties
      }
    >
      <ThemeBackgroundLayer theme={theme} />
      <ThemeEffectsCanvas
        effects={theme.background_effects}
        accentColor={theme.typography_settings.accentColor}
        isDark={isDark}
      />

      {/* Sticky Top Navigation */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: theme.tile_settings.borderColor,
          backgroundColor: isDark ? 'rgba(14, 31, 26, 0.86)' : 'rgba(250, 248, 243, 0.88)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackWorkspace}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
              style={{
                borderColor: theme.tile_settings.borderColor,
                backgroundColor: theme.tile_settings.cardBg,
                color: theme.typography_settings.titleColor,
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isAuthenticated ? 'Workspace' : 'Home'}</span>
            </button>
            <span
              className="text-lg sm:text-xl font-medium truncate"
              style={{ fontFamily: titleFont, color: theme.typography_settings.titleColor }}
            >
              {wall.title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {detail.can_edit_content && (
              <button
                type="button"
                onClick={() => setAddOpen((v) => !v)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium text-white inline-flex items-center gap-1.5"
                style={{ backgroundColor: theme.typography_settings.accentColor }}
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add Memory</span>
              </button>
            )}
            {(detail.resource_role === 'owner' ||
              detail.can_edit_content ||
              detail.can_customize_theme) && (
              <button
                type="button"
                onClick={() => onManageWall(wall.id)}
                className="min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5"
                style={{
                  borderColor: theme.tile_settings.borderColor,
                  backgroundColor: theme.tile_settings.cardBg,
                  color: theme.typography_settings.titleColor,
                }}
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Studio</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 relative z-20 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 space-y-8">
        {/* Hero Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p
              className="text-xs font-medium uppercase tracking-wider"
              style={{ color: theme.typography_settings.accentColor }}
            >
              Memory Wall{wall.owner_name ? ` · Curated by ${wall.owner_name}` : ''}
            </p>
            <h1
              className="text-4xl sm:text-5xl font-medium leading-tight"
              style={{ fontFamily: titleFont, color: theme.typography_settings.titleColor }}
            >
              {wall.title}
            </h1>
            {wall.description && (
              <p className="text-sm leading-relaxed" style={{ color: theme.typography_settings.subtitleColor }}>
                {wall.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <div
              className="flex items-center gap-1 p-1 rounded-xl border"
              style={{
                borderColor: theme.tile_settings.borderColor,
                backgroundColor: theme.tile_settings.cardBg,
              }}
            >
              {(['masonry', 'grid', 'timeline'] as const).map((layout) => (
                <button
                  key={layout}
                  type="button"
                  onClick={() => setViewLayout(layout)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium capitalize"
                  style={
                    viewLayout === layout
                      ? {
                          backgroundColor: theme.typography_settings.accentColor,
                          color: isDark ? '#0E1F1A' : '#FFFFFF',
                        }
                      : { color: theme.typography_settings.subtitleColor }
                  }
                >
                  {layout}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'))}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5"
              style={{
                borderColor: theme.tile_settings.borderColor,
                backgroundColor: theme.tile_settings.cardBg,
                color: theme.typography_settings.titleColor,
              }}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{sortOrder === 'newest' ? 'Newest First' : 'Chronological'}</span>
            </button>
          </div>
        </div>

        {/* Inline Quick-Add Form */}
        {addOpen && detail.can_edit_content && (
          <form
            onSubmit={handleQuickAdd}
            className="rounded-3xl border p-6 space-y-4 backdrop-blur-md"
            style={{
              borderColor: theme.tile_settings.borderColor,
              backgroundColor: theme.tile_settings.cardBg,
              boxShadow: getShadowStyle(theme.tile_settings.shadow, isDark),
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-medium" style={{ fontFamily: titleFont }}>
                Add New Memory
              </h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1"
                style={{ color: theme.typography_settings.subtitleColor }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                value={addTitle}
                onChange={(e) => setAddTitle(e.target.value)}
                placeholder="Memory Title"
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={addCaption}
                onChange={(e) => setAddCaption(e.target.value)}
                placeholder="Short Caption"
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              />
              <input
                type="date"
                value={addDate}
                onChange={(e) => setAddDate(e.target.value)}
                className="app-input min-h-[42px] px-3 py-2 text-sm"
              />
              <input
                ref={addFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
                onChange={(e) => setAddFile(e.target.files?.[0] || null)}
                className="app-input min-h-[42px] px-2.5 py-1.5 text-xs"
              />
            </div>
            <textarea
              rows={2}
              value={addDescription}
              onChange={(e) => setAddDescription(e.target.value)}
              placeholder="Write the story behind this moment..."
              className="app-input w-full px-3 py-2 text-sm"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={adding}
                className="min-h-[40px] px-5 py-2 rounded-xl text-xs font-medium text-white disabled:opacity-60"
                style={{ backgroundColor: theme.typography_settings.accentColor }}
              >
                {adding ? 'Uploading...' : 'Save Memory'}
              </button>
            </div>
          </form>
        )}

        {/* Entries Rendering */}
        {sortedEntries.length === 0 ? (
          <div
            className="rounded-3xl border p-12 text-center backdrop-blur-md"
            style={{
              borderColor: theme.tile_settings.borderColor,
              backgroundColor: theme.tile_settings.cardBg,
            }}
          >
            <p className="text-2xl font-medium" style={{ fontFamily: titleFont }}>
              No memories posted yet
            </p>
            <p className="mt-1 text-sm" style={{ color: theme.typography_settings.subtitleColor }}>
              {detail.can_edit_content
                ? 'Click "Add Memory" above to upload your first keepsake photograph.'
                : 'Check back soon as family members add photos and stories here.'}
            </p>
          </div>
        ) : viewLayout === 'timeline' ? (
          <div className="space-y-6 max-w-3xl mx-auto">
            {sortedEntries.map((entry) => (
              <article
                key={entry.id}
                className="flex flex-col sm:flex-row gap-5 items-start transition-transform hover:-translate-y-0.5"
                style={{
                  ...frameStyles.containerStyle,
                  boxShadow: getShadowStyle(theme.tile_settings.shadow, isDark),
                }}
              >
                {(entry.thumbnail_url || entry.photo_url) && (
                  <button
                    type="button"
                    onClick={() => openLightbox(entry)}
                    className="w-full sm:w-56 aspect-[4/3] overflow-hidden shrink-0"
                    style={{ borderRadius: frameStyles.imageRadius }}
                  >
                    <img
                      src={entry.thumbnail_url || entry.photo_url || ''}
                      alt={entry.title || 'Memory'}
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}
                <div className="space-y-1.5 flex-1 p-1">
                  <span
                    className="text-xs font-medium tabular-nums"
                    style={{ color: theme.typography_settings.accentColor }}
                  >
                    {entry.entry_date}
                  </span>
                  <h3
                    className="text-2xl font-medium"
                    style={{ fontFamily: titleFont, color: theme.typography_settings.titleColor }}
                  >
                    {entry.title || 'Cherished Moment'}
                  </h3>
                  {entry.caption && (
                    <p className="text-xs font-medium" style={{ color: theme.typography_settings.subtitleColor }}>
                      {entry.caption}
                    </p>
                  )}
                  {entry.description && (
                    <p className="text-sm leading-relaxed" style={{ color: theme.typography_settings.subtitleColor }}>
                      {entry.description}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : viewLayout === 'masonry' ? (
          <div className="columns-1 sm:columns-2 lg:columns-3 gap-5 space-y-5">
            {sortedEntries.map((entry) => (
              <article
                key={entry.id}
                className="break-inside-avoid transition-transform hover:-translate-y-0.5"
                style={{
                  ...frameStyles.containerStyle,
                  boxShadow: getShadowStyle(theme.tile_settings.shadow, isDark),
                }}
              >
                {(entry.thumbnail_url || entry.photo_url) && (
                  <button
                    type="button"
                    onClick={() => openLightbox(entry)}
                    className="w-full block overflow-hidden mb-3"
                    style={{ borderRadius: frameStyles.imageRadius }}
                  >
                    <img
                      src={entry.photo_url || entry.thumbnail_url || ''}
                      alt={entry.title || 'Memory'}
                      className="w-full h-auto object-cover"
                    />
                  </button>
                )}
                <div className="px-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className="text-xl font-medium"
                      style={{ fontFamily: titleFont, color: theme.typography_settings.titleColor }}
                    >
                      {entry.title || 'Memory'}
                    </h3>
                    <span className="text-[11px] tabular-nums" style={{ color: theme.typography_settings.accentColor }}>
                      {entry.entry_date}
                    </span>
                  </div>
                  {entry.caption && (
                    <p className="text-xs font-medium" style={{ color: theme.typography_settings.accentColor }}>
                      {entry.caption}
                    </p>
                  )}
                  {entry.description && (
                    <p className="text-xs leading-relaxed" style={{ color: theme.typography_settings.subtitleColor }}>
                      {entry.description}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {sortedEntries.map((entry) => (
              <article
                key={entry.id}
                className="flex flex-col transition-transform hover:-translate-y-0.5"
                style={{
                  ...frameStyles.containerStyle,
                  boxShadow: getShadowStyle(theme.tile_settings.shadow, isDark),
                }}
              >
                {(entry.thumbnail_url || entry.photo_url) && (
                  <button
                    type="button"
                    onClick={() => openLightbox(entry)}
                    className="w-full aspect-[4/3] overflow-hidden mb-3"
                    style={{ borderRadius: frameStyles.imageRadius }}
                  >
                    <img
                      src={entry.thumbnail_url || entry.photo_url || ''}
                      alt={entry.title || 'Memory'}
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}
                <div className="px-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className="text-xl font-medium truncate"
                      style={{ fontFamily: titleFont, color: theme.typography_settings.titleColor }}
                    >
                      {entry.title || 'Memory'}
                    </h3>
                    <span className="text-[11px] tabular-nums shrink-0" style={{ color: theme.typography_settings.accentColor }}>
                      {entry.entry_date}
                    </span>
                  </div>
                  {entry.caption && (
                    <p className="text-xs font-medium" style={{ color: theme.typography_settings.accentColor }}>
                      {entry.caption}
                    </p>
                  )}
                  {entry.description && (
                    <p className="text-xs leading-relaxed line-clamp-3" style={{ color: theme.typography_settings.subtitleColor }}>
                      {entry.description}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {/* Fullscreen Lightbox */}
      {activeLightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="max-w-4xl w-full bg-white rounded-3xl overflow-hidden shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              aria-label="Close photo viewer"
              className="absolute top-3 right-3 z-10 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>

            {(activeLightbox.photo_url || activeLightbox.thumbnail_url) && (
              <div className="bg-black/95 max-h-[65dvh] flex items-center justify-center">
                <img
                  src={activeLightbox.photo_url || activeLightbox.thumbnail_url || ''}
                  alt={activeLightbox.title || 'Memory'}
                  className="max-h-[65dvh] w-auto object-contain"
                />
              </div>
            )}

            <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium" style={{ color: '#8A7E72' }}>
                  {activeLightbox.entry_date}
                </p>
                <h3 className="font-serif-display text-2xl text-stone-900">
                  {activeLightbox.title || 'Cherished Memory'}
                </h3>
                {activeLightbox.caption && (
                  <p className="text-sm font-medium text-amber-800">{activeLightbox.caption}</p>
                )}
                {activeLightbox.description && (
                  <p className="text-sm text-stone-600">{activeLightbox.description}</p>
                )}
              </div>

              {sortedEntries.length > 1 && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((i) =>
                        i === null ? 0 : (i - 1 + sortedEntries.length) % sortedEntries.length
                      )
                    }
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 flex items-center justify-center text-stone-700"
                    aria-label="Previous memory"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((i) => (i === null ? 0 : (i + 1) % sortedEntries.length))
                    }
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 flex items-center justify-center text-stone-700"
                    aria-label="Next memory"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
