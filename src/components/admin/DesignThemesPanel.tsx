import React, { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Image as ImageIcon,
  Type,
  LayoutGrid,
  Sparkles,
  Upload,
  Trash2,
  RotateCcw,
  Check,
  Lock,
  Plus,
  Minus,
} from 'lucide-react';
import type {
  BackgroundPatternId,
  BackgroundType,
  ButtonStyleChoice,
  CalendarSettings,
  CalendarThemeConfig,
  DecorativeAccentStyle,
  FontChoice,
  PhotoFrameStyle,
  ThemeId,
} from '../../types/calendar';
import {
  BACKGROUND_PRESETS,
  FONT_LABELS,
  buildDefaultThemeConfig,
  mergeThemeConfig,
} from '../../lib/themes';
import {
  deleteThemeBackground,
  resetAdminTheme,
  updateAdminTheme,
  uploadThemeBackground,
} from '../../lib/api';
import { useToast } from '../ToastContext';
import { ThemeGalleryGrid } from './ThemeGalleryGrid';
import { LiveThemePreview } from './LiveThemePreview';

type DesignSubTab = 'themes' | 'background' | 'typography' | 'tiles' | 'effects';

interface DesignThemesPanelProps {
  calendarId: string;
  settings: CalendarSettings;
  savedTheme: CalendarThemeConfig;
  canCustomize: boolean;
  onThemeSaved: (updated: CalendarThemeConfig) => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
}

const ACCEPTED_BG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

const PATTERN_OPTIONS: Array<{ id: BackgroundPatternId; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'snowflakes', label: 'Snowflakes' },
  { id: 'stars', label: 'Stars' },
  { id: 'linen', label: 'Scandi Linen' },
  { id: 'plaid', label: 'Holiday Plaid' },
  { id: 'candystripe', label: 'Candy Stripe' },
  { id: 'dots', label: 'Soft Polka Dots' },
  { id: 'grid', label: 'Minimal Grid' },
  { id: 'clouds', label: 'Nursery Clouds' },
  { id: 'frost', label: 'Frost Crystals' },
];

const FRAME_STYLES: Array<{ id: PhotoFrameStyle; label: string }> = [
  { id: 'polaroid', label: 'Classic Polaroid' },
  { id: 'minimal-mat', label: 'Minimal Mat' },
  { id: 'gilded', label: 'Gilded Gold Border' },
  { id: 'frosted', label: 'Frosted Glass Mat' },
  { id: 'gallery-border', label: 'Modern Gallery Border' },
  { id: 'rounded-mat', label: 'Soft Rounded Keepsake' },
];

const BUTTON_STYLES: Array<{ id: ButtonStyleChoice; label: string }> = [
  { id: 'rounded', label: 'Soft Rounded' },
  { id: 'pill', label: 'Capsule Pill' },
  { id: 'sharp', label: 'Architectural Sharp' },
  { id: 'outline', label: 'Minimal Outline' },
];

const ACCENT_MOTIFS: Array<{ id: DecorativeAccentStyle; label: string }> = [
  { id: 'classic', label: 'Classic Christmas Mix' },
  { id: 'botanical', label: 'Nordic Pine Botanical' },
  { id: 'celestial', label: 'Celestial Gold Stars' },
  { id: 'heirloom', label: 'Heirloom Ornaments' },
  { id: 'snowflake', label: 'Winter Snowflakes' },
  { id: 'playful', label: 'Festive Ribbons' },
  { id: 'minimal', label: 'Minimal Dot Only' },
];

export function DesignThemesPanel({
  calendarId,
  settings,
  savedTheme,
  canCustomize,
  onThemeSaved,
  onDirtyChange,
}: DesignThemesPanelProps) {
  const { notify, confirm } = useToast();
  const [subTab, setSubTab] = useState<DesignSubTab>('themes');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [draft, setDraft] = useState<CalendarThemeConfig>(() =>
    mergeThemeConfig(savedTheme, calendarId)
  );
  const [saving, setSaving] = useState(false);
  const [uploadingDevice, setUploadingDevice] = useState<'desktop' | 'mobile' | null>(null);
  const [uploadPercent, setUploadPercent] = useState(0);

  const desktopInputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync draft when calendar switches or saved theme refreshes from server
  useEffect(() => {
    setDraft(mergeThemeConfig(savedTheme, calendarId));
  }, [calendarId, savedTheme]);

  const normalizedSaved = JSON.stringify(mergeThemeConfig(savedTheme, calendarId));
  const normalizedDraft = JSON.stringify(draft);
  const isDirty = normalizedSaved !== normalizedDraft;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const applyPresetLocally = (themeId: ThemeId) => {
    if (!canCustomize) return;
    const presetDefaults = buildDefaultThemeConfig(themeId, calendarId);
    // Preserve uploaded custom image URLs cleanly while resetting style tokens to preset defaults
    setDraft((prev) => ({
      ...presetDefaults,
      id: prev.id,
      owner_id: prev.owner_id,
      background_image_url: prev.background_image_url,
      background_fallback_url: prev.background_fallback_url,
      background_mobile_variant_url: prev.background_mobile_variant_url,
      mobile_background_image_url: prev.mobile_background_image_url,
      mobile_background_fallback_url: prev.mobile_background_fallback_url,
      has_desktop_image: prev.has_desktop_image,
      has_mobile_image: prev.has_mobile_image,
    }));
  };

  const handleSave = async () => {
    if (!canCustomize) return;
    setSaving(true);
    try {
      const res = await updateAdminTheme(
        {
          theme_id: draft.theme_id,
          background_type: draft.background_type,
          background_preset_id: draft.background_preset_id,
          use_same_background_on_mobile: draft.use_same_background_on_mobile,
          background_color: draft.background_color,
          gradient_settings: draft.gradient_settings,
          background_position: draft.background_position,
          background_overlay: draft.background_overlay,
          background_effects: draft.background_effects,
          typography_settings: draft.typography_settings,
          tile_settings: draft.tile_settings,
          custom_design_settings: draft.custom_design_settings,
        },
        calendarId
      );
      setDraft(mergeThemeConfig(res.theme, calendarId));
      await onThemeSaved(res.theme);
      notify('Calendar theme and design saved.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    if (!canCustomize) return;
    const ok = await confirm({
      title: 'Reset Design to Theme Default?',
      description:
        'This restores colors, fonts, tile borders, effects, and backgrounds to the selected theme preset defaults.',
      confirmLabel: 'Reset to Default',
      destructive: true,
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await resetAdminTheme(draft.theme_id, calendarId);
      setDraft(mergeThemeConfig(res.theme, calendarId));
      await onThemeSaved(res.theme);
      notify('Design reset to theme defaults.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadImage = async (file: File | undefined, device: 'desktop' | 'mobile') => {
    if (!file || !canCustomize) return;
    if (!ACCEPTED_BG_TYPES.includes(file.type)) {
      notify('Please choose a JPG, PNG, WEBP, or AVIF image.', 'error');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      notify('Background image must be 20 MB or smaller.', 'error');
      return;
    }

    setUploadingDevice(device);
    setUploadPercent(5);
    try {
      const res = await uploadThemeBackground(file, device, calendarId, (pct) =>
        setUploadPercent(pct)
      );
      setDraft((prev) =>
        mergeThemeConfig(
          {
            ...prev,
            background_type: 'image',
            use_same_background_on_mobile:
              device === 'mobile' ? false : prev.use_same_background_on_mobile,
            background_image_url: res.theme.background_image_url,
            background_fallback_url: res.theme.background_fallback_url,
            background_mobile_variant_url: res.theme.background_mobile_variant_url,
            mobile_background_image_url: res.theme.mobile_background_image_url,
            mobile_background_fallback_url: res.theme.mobile_background_fallback_url,
            has_desktop_image: res.theme.has_desktop_image,
            has_mobile_image: res.theme.has_mobile_image,
          },
          calendarId
        )
      );
      await onThemeSaved(res.theme);
      notify(
        `${device === 'desktop' ? 'Desktop' : 'Mobile'} background uploaded and optimized.`,
        'success'
      );
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setUploadingDevice(null);
      setUploadPercent(0);
    }
  };

  const handleRemoveUploadedImage = async (device: 'desktop' | 'mobile') => {
    if (!canCustomize) return;
    setSaving(true);
    try {
      const res = await deleteThemeBackground(device, calendarId);
      setDraft(mergeThemeConfig(res.theme, calendarId));
      await onThemeSaved(res.theme);
      notify(
        `${device === 'desktop' ? 'Desktop' : 'Mobile'} background image removed.`,
        'success'
      );
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const SUB_TABS: Array<{ id: DesignSubTab; label: string; icon: typeof Palette }> = [
    { id: 'themes', label: 'Theme Gallery', icon: Palette },
    { id: 'background', label: 'Background Builder', icon: ImageIcon },
    { id: 'typography', label: 'Typography & Colors', icon: Type },
    { id: 'tiles', label: 'Tiles, Frames & Buttons', icon: LayoutGrid },
    { id: 'effects', label: 'Decorations & Effects', icon: Sparkles },
  ];

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
            {settings.calendar_title} · Independent Theme Studio
          </p>
          <h1
            className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Design &amp; Themes
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Choose a curated holiday theme, build custom desktop &amp; mobile backgrounds, and fine-tune typography, frames, and atmosphere.
          </p>
        </div>

        {canCustomize && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={handleResetToDefault}
              className="app-btn-secondary min-h-[42px] px-3.5 py-2 text-xs font-medium flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-1.5 disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Apply & Save Changes'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Permission Guard Banner */}
      {!canCustomize && (
        <div
          className="border rounded-2xl p-4 flex items-center gap-3 text-sm"
          style={{
            backgroundColor: 'var(--app-warning-soft)',
            borderColor: 'var(--app-warning)',
            color: 'var(--app-text)',
          }}
        >
          <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--app-warning)' }} />
          <p>
            Theme customization is currently restricted for your role. Ask the calendar owner to enable <strong>Can Customize Theme</strong> under Family Members to save visual design changes.
          </p>
        </div>
      )}

      {/* Live Instant Preview */}
      <LiveThemePreview
        theme={draft}
        calendarTitle={settings.calendar_title}
        babyName={settings.baby_name}
        heroTitle={settings.hero_title}
        heroSubtitle={settings.hero_subtitle}
        device={previewDevice}
        onChangeDevice={setPreviewDevice}
      />

      {/* Sub-navigation Tabs */}
      <div
        className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl border"
        style={{
          backgroundColor: 'var(--app-surface-tint)',
          borderColor: 'var(--app-border)',
        }}
      >
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors ${
                active ? 'shadow-xs' : ''
              }`}
              style={
                active
                  ? {
                      backgroundColor: 'var(--app-surface)',
                      color: 'var(--app-text)',
                    }
                  : { color: 'var(--app-muted)' }
              }
            >
              <Icon
                className="w-3.5 h-3.5"
                style={{ color: active ? 'var(--app-primary)' : 'var(--app-muted)' }}
              />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. THEME GALLERY */}
      {subTab === 'themes' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Curated Theme Gallery
              </h2>
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                Select any theme below to preview immediately above, then click Apply &amp; Save Changes.
              </p>
            </div>
          </div>
          <ThemeGalleryGrid
            selectedThemeId={draft.theme_id}
            onSelectTheme={applyPresetLocally}
            disabled={!canCustomize}
          />
        </div>
      )}

      {/* 2. CUSTOM BACKGROUND BUILDER */}
      {subTab === 'background' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 app-card p-6 space-y-6">
            <div>
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Background Source
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--app-muted)' }}>
                Customize your backdrop independently of the selected theme.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { id: 'preset', label: 'Preset' },
                  { id: 'image', label: 'Photo Upload' },
                  { id: 'solid', label: 'Solid Color' },
                  { id: 'gradient', label: 'Gradient' },
                  { id: 'pattern', label: 'Pattern' },
                ] as Array<{ id: BackgroundType; label: string }>
              ).map((opt) => {
                const selected =
                  draft.background_type === opt.id ||
                  (opt.id === 'preset' && draft.background_type === 'theme');
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!canCustomize}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        background_type: opt.id,
                      }))
                    }
                    className="min-h-[42px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors"
                    style={
                      selected
                        ? {
                            backgroundColor: 'var(--app-primary-soft)',
                            borderColor: 'var(--app-primary)',
                            color: 'var(--app-text)',
                          }
                        : {
                            backgroundColor: 'var(--app-surface)',
                            borderColor: 'var(--app-border)',
                            color: 'var(--app-muted)',
                          }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Preset Backdrops */}
            {(draft.background_type === 'preset' || draft.background_type === 'theme') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {BACKGROUND_PRESETS.map((preset) => {
                  const selected = draft.background_preset_id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={!canCustomize}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          background_type: 'preset',
                          background_preset_id: preset.id,
                          background_color: preset.isDark ? '#0E1F1A' : '#FAF8F3',
                        }))
                      }
                      className="p-3 rounded-xl border text-left transition-all flex items-center gap-3"
                      style={
                        selected
                          ? {
                              borderColor: 'var(--app-primary)',
                              backgroundColor: 'var(--app-primary-soft)',
                            }
                          : {
                              borderColor: 'var(--app-border)',
                              backgroundColor: 'var(--app-surface)',
                            }
                      }
                    >
                      <span
                        className="w-11 h-11 rounded-lg border border-black/10 shrink-0"
                        style={{ background: preset.backgroundCss }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate" style={{ color: 'var(--app-text)' }}>
                          {preset.name}
                        </p>
                        <p className="text-[11px] line-clamp-1" style={{ color: 'var(--app-muted)' }}>
                          {preset.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Personal Desktop & Mobile Background Uploader */}
            {draft.background_type === 'image' && (
              <div className="space-y-4">
                <label
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--app-background)',
                    borderColor: 'var(--app-border)',
                  }}
                >
                  <div>
                    <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                      Use same background image on Mobile &amp; Desktop
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
                      We automatically generate a lightweight &le; 960px mobile WebP variant from desktop uploads.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canCustomize}
                    checked={draft.use_same_background_on_mobile}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        use_same_background_on_mobile: e.target.checked,
                      }))
                    }
                    className="w-4 h-4"
                    style={{ accentColor: 'var(--app-primary)' }}
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Desktop Image Box */}
                  <div
                    className="p-4 rounded-xl border space-y-3"
                    style={{
                      borderColor: 'var(--app-border)',
                      backgroundColor: 'var(--app-background)',
                    }}
                  >
                    <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                      Desktop Background Image
                    </p>
                    {draft.background_image_url ? (
                      <div
                        className="aspect-[16/9] rounded-lg overflow-hidden border"
                        style={{
                          borderColor: 'var(--app-border)',
                          backgroundColor: 'var(--app-surface)',
                        }}
                      >
                        <img
                          src={draft.background_image_url}
                          alt="Desktop background preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div
                        className="aspect-[16/9] rounded-lg border border-dashed flex items-center justify-center text-xs"
                        style={{
                          borderColor: 'var(--app-border)',
                          backgroundColor: 'var(--app-surface)',
                          color: 'var(--app-muted)',
                        }}
                      >
                        No desktop image uploaded
                      </div>
                    )}

                    <input
                      ref={desktopInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
                      onChange={(e) => {
                        void handleUploadImage(e.target.files?.[0], 'desktop');
                        e.target.value = '';
                      }}
                      className="hidden"
                    />

                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={!canCustomize || uploadingDevice !== null}
                        onClick={() => desktopInputRef.current?.click()}
                        className="app-btn-secondary flex-1 min-h-[38px] px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                        <span>
                          {uploadingDevice === 'desktop'
                            ? `${uploadPercent}%`
                            : draft.background_image_url
                            ? 'Replace'
                            : 'Upload (20MB max)'}
                        </span>
                      </button>
                      {draft.has_desktop_image && (
                        <button
                          type="button"
                          disabled={!canCustomize || saving}
                          onClick={() => handleRemoveUploadedImage('desktop')}
                          aria-label="Remove desktop background image"
                          className="min-h-[38px] px-2.5 rounded-xl border hover:border-rose-300 hover:text-rose-700"
                          style={{
                            borderColor: 'var(--app-border)',
                            color: 'var(--app-muted)',
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Mobile Image Box */}
                  <div
                    className="p-4 rounded-xl border space-y-3"
                    style={{
                      borderColor: 'var(--app-border)',
                      backgroundColor: 'var(--app-background)',
                    }}
                  >
                    <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                      Dedicated Mobile Image
                    </p>
                    {draft.mobile_background_image_url ? (
                      <div
                        className="aspect-[16/9] rounded-lg overflow-hidden border"
                        style={{
                          borderColor: 'var(--app-border)',
                          backgroundColor: 'var(--app-surface)',
                        }}
                      >
                        <img
                          src={draft.mobile_background_image_url}
                          alt="Mobile background preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div
                        className="aspect-[16/9] rounded-lg border border-dashed flex items-center justify-center text-xs text-center px-3"
                        style={{
                          borderColor: 'var(--app-border)',
                          backgroundColor: 'var(--app-surface)',
                          color: 'var(--app-muted)',
                        }}
                      >
                        {draft.use_same_background_on_mobile
                          ? 'Using mobile-optimized desktop variant'
                          : 'No dedicated mobile image uploaded'}
                      </div>
                    )}

                    <input
                      ref={mobileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
                      onChange={(e) => {
                        void handleUploadImage(e.target.files?.[0], 'mobile');
                        e.target.value = '';
                      }}
                      className="hidden"
                    />

                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={!canCustomize || uploadingDevice !== null}
                        onClick={() => mobileInputRef.current?.click()}
                        className="app-btn-secondary flex-1 min-h-[38px] px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                        <span>
                          {uploadingDevice === 'mobile'
                            ? `${uploadPercent}%`
                            : draft.mobile_background_image_url
                            ? 'Replace Mobile'
                            : 'Upload Mobile'}
                        </span>
                      </button>
                      {draft.has_mobile_image && (
                        <button
                          type="button"
                          disabled={!canCustomize || saving}
                          onClick={() => handleRemoveUploadedImage('mobile')}
                          aria-label="Remove mobile background image"
                          className="min-h-[38px] px-2.5 rounded-xl border hover:border-rose-300 hover:text-rose-700"
                          style={{
                            borderColor: 'var(--app-border)',
                            color: 'var(--app-muted)',
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Solid Background Color */}
            {(draft.background_type === 'solid' || draft.background_type === 'pattern') && (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                  Base Background Color
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    disabled={!canCustomize}
                    value={draft.background_color}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, background_color: e.target.value }))
                    }
                    className="w-12 h-11 rounded-xl border cursor-pointer"
                    style={{ borderColor: 'var(--app-border)' }}
                  />
                  <input
                    type="text"
                    disabled={!canCustomize}
                    value={draft.background_color}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, background_color: e.target.value }))
                    }
                    className="app-input w-36 min-h-[42px] px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
            )}

            {/* Multi-Stop Gradient Builder */}
            {draft.background_type === 'gradient' && (
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                    <span>Gradient Angle</span>
                    <span className="tabular-nums">{draft.gradient_settings.angle}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    disabled={!canCustomize}
                    value={draft.gradient_settings.angle}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gradient_settings: {
                          ...prev.gradient_settings,
                          angle: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full"
                    style={{ accentColor: 'var(--app-primary)' }}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                      Gradient Color Stops
                    </span>
                    <div className="flex gap-1.5">
                      {draft.gradient_settings.colors.length > 2 && (
                        <button
                          type="button"
                          disabled={!canCustomize}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              gradient_settings: {
                                ...prev.gradient_settings,
                                colors: prev.gradient_settings.colors.slice(0, -1),
                              },
                            }))
                          }
                          className="app-btn-secondary px-2 py-1 text-xs flex items-center gap-1"
                        >
                          <Minus className="w-3 h-3" /> Stop
                        </button>
                      )}
                      {draft.gradient_settings.colors.length < 4 && (
                        <button
                          type="button"
                          disabled={!canCustomize}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              gradient_settings: {
                                ...prev.gradient_settings,
                                colors: [...prev.gradient_settings.colors, '#E8DED0'],
                              },
                            }))
                          }
                          className="app-btn-secondary px-2 py-1 text-xs flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Add Stop
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {draft.gradient_settings.colors.map((hex, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="color"
                          disabled={!canCustomize}
                          value={hex}
                          onChange={(e) => {
                            const next = [...draft.gradient_settings.colors];
                            next[idx] = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              gradient_settings: { ...prev.gradient_settings, colors: next },
                            }));
                          }}
                          className="w-10 h-10 rounded-lg border cursor-pointer"
                          style={{ borderColor: 'var(--app-border)' }}
                        />
                        <span className="text-[11px] font-mono" style={{ color: 'var(--app-muted)' }}>
                          {hex}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Pattern Overlay Option */}
            <div
              className="pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4"
              style={{ borderColor: 'var(--app-border)' }}
            >
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                  Decorative Pattern Texture
                </label>
                <select
                  disabled={!canCustomize}
                  value={draft.background_effects.pattern}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_effects: {
                        ...prev.background_effects,
                        pattern: e.target.value as BackgroundPatternId,
                      },
                    }))
                  }
                  className="app-input w-full min-h-[42px] px-3 py-2 text-xs"
                >
                  {PATTERN_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex justify-between text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                  <span>Pattern Opacity</span>
                  <span className="tabular-nums">{draft.background_effects.patternOpacity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  disabled={!canCustomize}
                  value={draft.background_effects.patternOpacity}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_effects: {
                        ...prev.background_effects,
                        patternOpacity: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full mt-2"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </div>
            </div>
          </div>

          {/* Right Column: Positioning, Filters & Color Overlay */}
          <div className="lg:col-span-5 app-card p-6 space-y-5">
            <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
              Position, Blur &amp; Scrim Overlay
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                  Image Sizing
                </label>
                <select
                  disabled={!canCustomize}
                  value={draft.background_position.size}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_position: {
                        ...prev.background_position,
                        size: e.target.value as 'cover' | 'contain' | 'auto',
                      },
                    }))
                  }
                  className="app-input w-full min-h-[40px] px-3 text-xs"
                >
                  <option value="cover">Cover (Fill Canvas)</option>
                  <option value="contain">Contain (Fit Inside)</option>
                  <option value="auto">Original Size</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                  Alignment
                </label>
                <select
                  disabled={!canCustomize}
                  value={draft.background_position.alignment}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_position: {
                        ...prev.background_position,
                        alignment: e.target.value as typeof prev.background_position.alignment,
                      },
                    }))
                  }
                  className="app-input w-full min-h-[40px] px-3 text-xs"
                >
                  <option value="center center">Center</option>
                  <option value="top center">Top Center</option>
                  <option value="bottom center">Bottom Center</option>
                  <option value="left center">Left</option>
                  <option value="right center">Right</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--app-text)' }}>
                  Tile Repeat
                </label>
                <select
                  disabled={!canCustomize}
                  value={draft.background_position.repeat}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_position: {
                        ...prev.background_position,
                        repeat: e.target.value as typeof prev.background_position.repeat,
                      },
                    }))
                  }
                  className="app-input w-full min-h-[40px] px-3 text-xs"
                >
                  <option value="no-repeat">No Repeat</option>
                  <option value="repeat">Repeat Grid</option>
                  <option value="repeat-x">Repeat Horizontally</option>
                  <option value="repeat-y">Repeat Vertically</option>
                </select>
              </div>
            </div>

            {/* Sliders */}
            <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--app-border)' }}>
              <div>
                <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--app-text)' }}>
                  <span>Blur Intensity</span>
                  <span className="tabular-nums">{draft.background_position.blur} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={24}
                  disabled={!canCustomize}
                  value={draft.background_position.blur}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_position: {
                        ...prev.background_position,
                        blur: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--app-text)' }}>
                  <span>Brightness</span>
                  <span className="tabular-nums">{draft.background_position.brightness}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={150}
                  disabled={!canCustomize}
                  value={draft.background_position.brightness}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_position: {
                        ...prev.background_position,
                        brightness: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--app-text)' }}>
                  <span>Contrast</span>
                  <span className="tabular-nums">{draft.background_position.contrast}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={140}
                  disabled={!canCustomize}
                  value={draft.background_position.contrast}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_position: {
                        ...prev.background_position,
                        contrast: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </div>
            </div>

            {/* Overlay Scrim */}
            <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--app-border)' }}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                  Overlay Tint Color
                </span>
                <input
                  type="color"
                  disabled={!canCustomize}
                  value={draft.background_overlay.color}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_overlay: {
                        ...prev.background_overlay,
                        color: e.target.value,
                      },
                    }))
                  }
                  className="w-10 h-9 rounded-lg border cursor-pointer"
                  style={{ borderColor: 'var(--app-border)' }}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--app-text)' }}>
                  <span>Overlay Opacity</span>
                  <span className="tabular-nums">{draft.background_overlay.opacity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={85}
                  disabled={!canCustomize}
                  value={draft.background_overlay.opacity}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_overlay: {
                        ...prev.background_overlay,
                        opacity: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. TYPOGRAPHY & COLORS */}
      {subTab === 'typography' && (
        <div className="app-card p-6 space-y-6">
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Typography &amp; Palette
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Title Heading Font
              </label>
              <select
                disabled={!canCustomize}
                value={draft.typography_settings.titleFont}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    typography_settings: {
                      ...prev.typography_settings,
                      titleFont: e.target.value as FontChoice,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                {Object.entries(FONT_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Body Copy Font
              </label>
              <select
                disabled={!canCustomize}
                value={draft.typography_settings.bodyFont}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    typography_settings: {
                      ...prev.typography_settings,
                      bodyFont: e.target.value as FontChoice,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                {Object.entries(FONT_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Door Number Font
              </label>
              <select
                disabled={!canCustomize}
                value={draft.typography_settings.numberFont}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    typography_settings: {
                      ...prev.typography_settings,
                      numberFont: e.target.value as FontChoice,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                {Object.entries(FONT_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Hero Title Scale
              </label>
              <select
                disabled={!canCustomize}
                value={draft.typography_settings.titleSize}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    typography_settings: {
                      ...prev.typography_settings,
                      titleSize: e.target.value as 'sm' | 'md' | 'lg' | 'xl',
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                <option value="sm">Compact</option>
                <option value="md">Balanced</option>
                <option value="lg">Editorial Large</option>
                <option value="xl">Display Grand</option>
              </select>
            </div>
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t"
            style={{ borderColor: 'var(--app-border)' }}
          >
            {[
              { key: 'titleColor' as const, label: 'Title & Heading Color' },
              { key: 'subtitleColor' as const, label: 'Subtitle & Caption Color' },
              { key: 'accentColor' as const, label: 'Accent & Button Color' },
            ].map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 p-3 rounded-xl border"
                style={{
                  backgroundColor: 'var(--app-background)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                    {item.label}
                  </p>
                  <p className="text-[11px] font-mono" style={{ color: 'var(--app-muted)' }}>
                    {draft.typography_settings[item.key]}
                  </p>
                </div>
                <input
                  type="color"
                  disabled={!canCustomize}
                  value={draft.typography_settings[item.key]}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      typography_settings: {
                        ...prev.typography_settings,
                        [item.key]: e.target.value,
                      },
                    }))
                  }
                  className="w-10 h-10 rounded-lg border cursor-pointer"
                  style={{ borderColor: 'var(--app-border)' }}
                />
              </div>
            ))}
          </div>

          <label
            className="flex items-center justify-between gap-3 p-3.5 rounded-xl border cursor-pointer max-w-md"
            style={{
              backgroundColor: 'var(--app-background)',
              borderColor: 'var(--app-border)',
            }}
          >
            <div>
              <p className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                Dark Mode Surface Polarity
              </p>
              <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
                Enable when pairing dark backgrounds (e.g. Midnight Christmas) for optimal frosted header and card contrast.
              </p>
            </div>
            <input
              type="checkbox"
              disabled={!canCustomize}
              checked={Boolean(draft.custom_design_settings.isDark)}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  custom_design_settings: {
                    ...prev.custom_design_settings,
                    isDark: e.target.checked,
                  },
                }))
              }
              className="w-4 h-4"
              style={{ accentColor: 'var(--app-primary)' }}
            />
          </label>
        </div>
      )}

      {/* 4. TILES, FRAMES & BUTTONS */}
      {subTab === 'tiles' && (
        <div className="app-card p-6 space-y-6">
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Calendar Doors, Photo Frames &amp; Buttons
          </h2>

          {/* Color Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { key: 'cardBg' as const, label: 'Door Card Surface' },
              { key: 'lockedBg' as const, label: 'Locked Door BG' },
              { key: 'borderColor' as const, label: 'Border Color' },
              { key: 'numberColor' as const, label: 'Day Number Color' },
              { key: 'lockedNumberColor' as const, label: 'Locked Number' },
            ].map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 p-3 rounded-xl border"
                style={{
                  backgroundColor: 'var(--app-background)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate" style={{ color: 'var(--app-text)' }}>
                    {item.label}
                  </p>
                  <p className="text-[10px] font-mono" style={{ color: 'var(--app-muted)' }}>
                    {draft.tile_settings[item.key]}
                  </p>
                </div>
                <input
                  type="color"
                  disabled={!canCustomize}
                  value={draft.tile_settings[item.key]}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      tile_settings: { ...prev.tile_settings, [item.key]: e.target.value },
                    }))
                  }
                  className="w-9 h-9 rounded-lg border cursor-pointer shrink-0"
                  style={{ borderColor: 'var(--app-border)' }}
                />
              </div>
            ))}
          </div>

          {/* Geometry & Frame Selectors */}
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Door Corner Radius
              </label>
              <select
                disabled={!canCustomize}
                value={draft.tile_settings.radius}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    tile_settings: {
                      ...prev.tile_settings,
                      radius: e.target.value as typeof prev.tile_settings.radius,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                <option value="none">Square (2px)</option>
                <option value="sm">Subtle (8px)</option>
                <option value="md">Medium (12px)</option>
                <option value="lg">Rounded (16px)</option>
                <option value="xl">Extra Pillowy (24px)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Card Border Width
              </label>
              <select
                disabled={!canCustomize}
                value={draft.tile_settings.borderWidth}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    tile_settings: {
                      ...prev.tile_settings,
                      borderWidth: Number(e.target.value) as 0 | 1 | 2,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                <option value={0}>Borderless (0px)</option>
                <option value={1}>Hairline (1px)</option>
                <option value={2}>Framed (2px)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Elevation Shadow
              </label>
              <select
                disabled={!canCustomize}
                value={draft.tile_settings.shadow}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    tile_settings: {
                      ...prev.tile_settings,
                      shadow: e.target.value as typeof prev.tile_settings.shadow,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                <option value="none">Flat (None)</option>
                <option value="soft">Soft Keepsake</option>
                <option value="elevated">Elevated Depth</option>
                <option value="glow">Warm Accent Glow</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Photo Frame Style (Wall &amp; Modal)
              </label>
              <select
                disabled={!canCustomize}
                value={draft.tile_settings.photoFrameStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    tile_settings: {
                      ...prev.tile_settings,
                      photoFrameStyle: e.target.value as PhotoFrameStyle,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                {FRAME_STYLES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Primary Button Style
              </label>
              <select
                disabled={!canCustomize}
                value={draft.tile_settings.buttonStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    tile_settings: {
                      ...prev.tile_settings,
                      buttonStyle: e.target.value as ButtonStyleChoice,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                {BUTTON_STYLES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Header Surface Style
              </label>
              <select
                disabled={!canCustomize}
                value={draft.custom_design_settings.headerStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    custom_design_settings: {
                      ...prev.custom_design_settings,
                      headerStyle: e.target.value as 'frosted' | 'solid' | 'minimal',
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                <option value="frosted">Frosted Glass</option>
                <option value="solid">Solid Background</option>
                <option value="minimal">Transparent Minimal</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* 5. DECORATIONS & ATMOSPHERE EFFECTS */}
      {subTab === 'effects' && (
        <div className="app-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Atmospheric Effects &amp; Door Motifs
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--app-muted)' }}>
                All decorative effects stay non-interactive and automatically honor system reduced-motion preferences.
              </p>
            </div>

            <label
              className="flex items-center gap-2.5 px-4 py-2 rounded-xl border cursor-pointer"
              style={{
                backgroundColor: 'var(--app-background)',
                borderColor: 'var(--app-border)',
              }}
            >
              <span className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                Enable Effects
              </span>
              <input
                type="checkbox"
                disabled={!canCustomize}
                checked={draft.background_effects.enabled}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    background_effects: {
                      ...prev.background_effects,
                      enabled: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4"
                style={{ accentColor: 'var(--app-primary)' }}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { key: 'snow' as const, label: 'Falling Snowflakes' },
              { key: 'stars' as const, label: 'Twinkling Stars' },
              { key: 'bokeh' as const, label: 'Warm Bokeh Lights' },
              { key: 'particles' as const, label: 'Floating Shimmer' },
            ].map((eff) => (
              <label
                key={eff.key}
                className="flex items-center justify-between gap-2 p-3.5 rounded-xl border cursor-pointer"
                style={{
                  backgroundColor: 'var(--app-background)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <span className="text-xs font-medium" style={{ color: 'var(--app-text)' }}>
                  {eff.label}
                </span>
                <input
                  type="checkbox"
                  disabled={!canCustomize || !draft.background_effects.enabled}
                  checked={draft.background_effects[eff.key]}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      background_effects: {
                        ...prev.background_effects,
                        [eff.key]: e.target.checked,
                      },
                    }))
                  }
                  className="w-4 h-4"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
              </label>
            ))}
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Animation Density
              </label>
              <select
                disabled={!canCustomize || !draft.background_effects.enabled}
                value={draft.background_effects.intensity}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    background_effects: {
                      ...prev.background_effects,
                      intensity: e.target.value as 'subtle' | 'medium' | 'festive',
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                <option value="subtle">Subtle &amp; Calm</option>
                <option value="medium">Balanced</option>
                <option value="festive">Festive Holiday</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Door Motif Style
              </label>
              <select
                disabled={!canCustomize}
                value={draft.custom_design_settings.decorativeAccents}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    custom_design_settings: {
                      ...prev.custom_design_settings,
                      decorativeAccents: e.target.value as DecorativeAccentStyle,
                    },
                  }))
                }
                className="app-input w-full min-h-[42px] px-3 text-xs"
              >
                {ACCENT_MOTIFS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Sticky Bar */}
      {isDirty && canCustomize && (
        <div
          className="sticky bottom-4 z-30 rounded-2xl px-5 py-3.5 shadow-xl flex flex-wrap items-center justify-between gap-3 border"
          style={{
            backgroundColor: 'var(--app-text)',
            color: 'var(--app-surface)',
            borderColor: 'var(--app-primary)',
          }}
        >
          <p className="text-xs sm:text-sm">
            You have unsaved visual theme changes in Live Preview.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraft(mergeThemeConfig(savedTheme, calendarId))}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-medium text-white"
            >
              Discard
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="app-btn-primary min-h-[38px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Apply & Save Changes'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
