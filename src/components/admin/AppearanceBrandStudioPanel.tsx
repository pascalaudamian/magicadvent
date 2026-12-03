import React, { useEffect, useMemo, useState } from 'react';
import {
  Palette,
  Sparkles,
  Sliders,
  Type,
  LayoutTemplate,
  Eye,
  Settings2,
  Check,
  RotateCcw,
  History,
  AlertTriangle,
  ShieldCheck,
  Undo2,
  Layers,
} from 'lucide-react';
import type {
  FontChoice,
  GlobalAppearanceConfig,
  GlobalBorderStyle,
  GlobalButtonRadius,
  GlobalButtonStyle,
  GlobalCardRadius,
  GlobalColorTokens,
  GlobalInterfaceDensity,
  GlobalShadowIntensity,
  GlobalThemeId,
} from '../../types/calendar';
import {
  GLOBAL_THEMES,
  buildDefaultGlobalAppearance,
  evaluateGlobalContrastIssues,
  getGlobalThemeDefinition,
  getReadableForegroundForBg,
  isValidHexColor,
  mergeGlobalAppearance,
} from '../../lib/globalThemes';
import { FONT_FAMILY_MAP, FONT_LABELS } from '../../lib/themes';
import { useGlobalAppearance } from '../GlobalAppearanceContext';
import { useToast } from '../ToastContext';
import { GlobalThemeInteractivePreview } from './GlobalThemeInteractivePreview';

type StudioSection =
  | 'overview'
  | 'themes'
  | 'colors'
  | 'typography'
  | 'interface'
  | 'preview'
  | 'settings';

const STUDIO_TABS: Array<{
  id: StudioSection;
  label: string;
  icon: typeof Palette;
}> = [
  { id: 'overview', label: 'Overview', icon: Layers },
  { id: 'themes', label: 'Global Color Themes', icon: Palette },
  { id: 'colors', label: 'Custom Colors', icon: Sliders },
  { id: 'typography', label: 'Typography', icon: Type },
  { id: 'interface', label: 'Interface Styling', icon: LayoutTemplate },
  { id: 'preview', label: 'Theme Preview', icon: Eye },
  { id: 'settings', label: 'Appearance Settings', icon: Settings2 },
];

const COLOR_TOKEN_FIELDS: Array<{
  key: keyof GlobalColorTokens;
  label: string;
  purpose: string;
}> = [
  { key: 'primary', label: 'Primary Brand', purpose: 'Primary buttons, active navigation, key focus accents' },
  { key: 'secondary', label: 'Secondary / Hover', purpose: 'Hover states, secondary CTAs, interactive fills' },
  { key: 'accent', label: 'Festive Accent', purpose: 'Badges, highlights, soft decorative trims' },
  { key: 'highlight', label: 'Golden Highlight', purpose: 'Small decorative icons, star sparks, featured callouts' },
  { key: 'christmasGreen', label: 'Christmas Green', purpose: 'Seasonal evergreen accents and positive confirmations' },
  { key: 'background', label: 'Canvas Background', purpose: 'Main dashboard, login, and studio page background' },
  { key: 'surface', label: 'Card Surface', purpose: 'Cards, sidebars, modals, and elevated containers' },
  { key: 'text', label: 'Deep Text', purpose: 'Primary headings and body copy' },
  { key: 'muted', label: 'Muted Text', purpose: 'Helper labels, captions, and secondary metadata' },
  { key: 'border', label: 'Border Token', purpose: 'Dividers, card outlines, and form borders' },
  { key: 'success', label: 'Success State', purpose: 'Saved states and positive toast notifications' },
  { key: 'warning', label: 'Warning State', purpose: 'Notices and WCAG readability reminders' },
  { key: 'error', label: 'Error / Destructive', purpose: 'Validation errors and revoke actions' },
];

const GLOBAL_FONT_CHOICES: FontChoice[] = [
  'cormorant',
  'playfair',
  'fraunces',
  'lora',
  'plus-jakarta',
  'dm-sans',
  'outfit',
];

export function AppearanceBrandStudioPanel() {
  const { notify } = useToast();
  const {
    savedAppearance,
    previewAppearance,
    history,
    hasPrevious,
    saving,
    refreshAdminAppearance,
    startPreview,
    exitPreview,
    applyTheme,
    saveCustomAppearance,
    restorePrevious,
    resetAppearance,
  } = useGlobalAppearance();

  const [section, setSection] = useState<StudioSection>('overview');
  const [draft, setDraft] = useState<GlobalAppearanceConfig>(() =>
    mergeGlobalAppearance(savedAppearance)
  );
  const [hexInputs, setHexInputs] = useState<Record<keyof GlobalColorTokens, string>>(
    () => ({ ...savedAppearance.custom_color_tokens })
  );
  const [previewModeTarget, setPreviewModeTarget] = useState<GlobalThemeId | 'draft'>('draft');

  useEffect(() => {
    void refreshAdminAppearance();
  }, [refreshAdminAppearance]);

  useEffect(() => {
    const merged = mergeGlobalAppearance(savedAppearance);
    setDraft(merged);
    setHexInputs({ ...merged.custom_color_tokens });
  }, [savedAppearance]);

  const activeThemeDef = useMemo(
    () => getGlobalThemeDefinition(savedAppearance.active_theme_id),
    [savedAppearance.active_theme_id]
  );

  const draftThemeDef = useMemo(
    () => getGlobalThemeDefinition(draft.active_theme_id),
    [draft.active_theme_id]
  );

  const invalidHexKeys = useMemo(() => {
    return (Object.keys(hexInputs) as Array<keyof GlobalColorTokens>).filter(
      (k) => !isValidHexColor(hexInputs[k] || '')
    );
  }, [hexInputs]);

  const contrastWarnings = useMemo(
    () => evaluateGlobalContrastIssues(draft.custom_color_tokens),
    [draft.custom_color_tokens]
  );

  const hasUnsavedDraftChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedAppearance),
    [draft, savedAppearance]
  );

  const handleColorInputChange = (key: keyof GlobalColorTokens, rawValue: string) => {
    const normalizedInput = rawValue.startsWith('#') ? rawValue : `#${rawValue}`;
    setHexInputs((prev) => ({ ...prev, [key]: normalizedInput.toUpperCase() }));
    if (isValidHexColor(normalizedInput)) {
      setDraft((prev) => ({
        ...prev,
        custom_color_tokens: {
          ...prev.custom_color_tokens,
          [key]: normalizedInput.toUpperCase(),
        },
      }));
    }
  };

  const handleResetSingleToken = (key: keyof GlobalColorTokens) => {
    const themeDefault = draftThemeDef.colors[key];
    setHexInputs((prev) => ({ ...prev, [key]: themeDefault }));
    setDraft((prev) => ({
      ...prev,
      custom_color_tokens: {
        ...prev.custom_color_tokens,
        [key]: themeDefault,
      },
    }));
  };

  const handleSaveCustomColorsOrSettings = async () => {
    if (invalidHexKeys.length > 0) {
      notify(
        `Please enter valid 6-digit HEX colors (e.g. #8F1238) for: ${invalidHexKeys.join(', ')}.`,
        'error'
      );
      return;
    }
    try {
      await saveCustomAppearance({
        active_theme_id: draft.active_theme_id,
        custom_color_tokens: draft.custom_color_tokens,
        typography_settings: draft.typography_settings,
        interface_settings: draft.interface_settings,
      });
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const previewConfigForPlayground: GlobalAppearanceConfig = useMemo(() => {
    if (previewModeTarget === 'draft') return draft;
    return buildDefaultGlobalAppearance(previewModeTarget);
  }, [draft, previewModeTarget]);

  return (
    <div className="space-y-6 pb-16">
      {/* Studio Header */}
      <div
        className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <p
            className="text-xs font-medium flex items-center gap-1.5"
            style={{ color: 'var(--app-primary)' }}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Platform Admin Exclusive · Global Application Branding</span>
          </p>
          <h1
            className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Appearance &amp; Brand Studio
          </h1>
          <p className="mt-1 text-sm max-w-2xl" style={{ color: 'var(--app-muted)' }}>
            Configure global color palettes, typography, and interface styling across the dashboard, navigation, authentication screens, and dialogs. Individual Advent Calendars remain completely independent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasPrevious && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void restorePrevious()}
              className="app-btn-secondary min-h-[42px] px-3.5 py-2 text-xs font-medium flex items-center gap-1.5"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Restore Previous</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void resetAppearance('all', 'ruby-christmas')}
            className="app-btn-secondary min-h-[42px] px-3.5 py-2 text-xs font-medium flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Default</span>
          </button>
        </div>
      </div>

      {/* Studio Sub-Navigation */}
      <nav
        aria-label="Appearance and Brand Studio sections"
        className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl border"
        style={{
          backgroundColor: 'var(--app-surface)',
          borderColor: 'var(--app-border)',
        }}
      >
        {STUDIO_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap"
              style={{
                borderRadius: 'var(--app-btn-radius)',
                backgroundColor: active ? 'var(--app-primary)' : 'transparent',
                color: active ? 'var(--app-primary-fg)' : 'var(--app-muted)',
              }}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* ===================================================================== */}
      {/* 1. OVERVIEW                                                           */}
      {/* ===================================================================== */}
      {section === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Active Theme Summary Card */}
            <div className="lg:col-span-7 app-card p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
                    Active Global Brand Theme
                  </p>
                  <h2
                    className="mt-1 font-serif-display text-3xl font-medium"
                    style={{ color: 'var(--app-text)' }}
                  >
                    {activeThemeDef.name}
                  </h2>
                  <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
                    {activeThemeDef.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('themes')}
                  className="app-btn-primary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Switch Global Theme</span>
                </button>
              </div>

              {/* Active Color Swatches */}
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                {(
                  [
                    { key: 'primary', label: 'Primary' },
                    { key: 'secondary', label: 'Secondary' },
                    { key: 'accent', label: 'Accent' },
                    { key: 'highlight', label: 'Highlight' },
                    { key: 'christmasGreen', label: 'Evergreen' },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="p-2.5 rounded-xl border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--app-background)',
                      borderColor: 'var(--app-border)',
                    }}
                  >
                    <div
                      className="h-7 rounded-lg border border-black/10"
                      style={{
                        backgroundColor: savedAppearance.custom_color_tokens[item.key],
                      }}
                    />
                    <p className="text-[11px] font-medium truncate" style={{ color: 'var(--app-text)' }}>
                      {item.label}
                    </p>
                    <p className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--app-muted)' }}>
                      {savedAppearance.custom_color_tokens[item.key]}
                    </p>
                  </div>
                ))}
              </div>

              {/* Quick Studio Shortcuts */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                {[
                  { id: 'themes' as const, label: '3 Global Themes', icon: Palette },
                  { id: 'colors' as const, label: 'Edit Custom Colors', icon: Sliders },
                  { id: 'typography' as const, label: 'Typography Pairings', icon: Type },
                  { id: 'preview' as const, label: 'Interactive Preview', icon: Eye },
                ].map((shortcut) => {
                  const Icon = shortcut.icon;
                  return (
                    <button
                      key={shortcut.id}
                      type="button"
                      onClick={() => setSection(shortcut.id)}
                      className="app-btn-secondary p-3 text-left flex flex-col gap-2"
                    >
                      <Icon className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
                      <span className="text-xs font-medium">{shortcut.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Strict Architectural Separation Card */}
            <div className="lg:col-span-5 app-card p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <p className="text-xs font-medium" style={{ color: 'var(--app-christmas-green)' }}>
                  System Architecture Separation
                </p>
                <h3
                  className="font-serif-display text-2xl font-medium"
                  style={{ color: 'var(--app-text)' }}
                >
                  Global Branding vs. Calendar Designs
                </h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                  Your global appearance theme styles the shared platform shell while strictly protecting every family&apos;s bespoke Advent Calendar design.
                </p>

                <div className="space-y-2.5 pt-1">
                  <div
                    className="p-3 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--app-primary-soft)',
                      borderColor: 'var(--app-border)',
                    }}
                  >
                    <p className="text-xs font-semibold" style={{ color: 'var(--app-primary)' }}>
                      Global Application Branding (--app-*)
                    </p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--app-text)' }}>
                      Applies to Admin Panel, Navigation, Login, Sign Up, Invitation Landing, Modals &amp; Notifications.
                    </p>
                  </div>

                  <div
                    className="p-3 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--app-background)',
                      borderColor: 'var(--app-border)',
                    }}
                  >
                    <p className="text-xs font-semibold" style={{ color: 'var(--app-text)' }}>
                      Individual Calendar Themes (--calendar-*)
                    </p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--app-muted)' }}>
                      Controlled per calendar under Design &amp; Themes. Custom backgrounds, door tiles, and typography never overwrite.
                    </p>
                  </div>
                </div>
              </div>

              <div
                className="pt-3 border-t flex items-center justify-between text-xs"
                style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
              >
                <span>Typography: {FONT_LABELS[savedAppearance.typography_settings.headingFont]}</span>
                <span className="capitalize">{savedAppearance.interface_settings.density}</span>
              </div>
            </div>
          </div>

          {/* Recent Audit History */}
          <div className="app-card p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
                <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                  Recent Branding Changes
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSection('settings')}
                className="text-xs font-medium"
                style={{ color: 'var(--app-primary)' }}
              >
                Full Audit Log
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs py-4" style={{ color: 'var(--app-muted)' }}>
                No global branding switches recorded yet. Apply a theme or save custom tokens to record history for one-click restore.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
                {history.slice(0, 4).map((entry) => {
                  const newDef = getGlobalThemeDefinition(entry.new_theme_id);
                  const prevDef = entry.previous_theme_id
                    ? getGlobalThemeDefinition(entry.previous_theme_id)
                    : null;
                  const summaryLabel =
                    prevDef && entry.previous_theme_id !== entry.new_theme_id
                      ? `Switched ${prevDef.name} → ${newDef.name}`
                      : `Updated ${newDef.name}`;
                  return (
                    <div
                      key={entry.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      style={{ borderColor: 'var(--app-border)' }}
                    >
                      <div>
                        <span className="font-medium" style={{ color: 'var(--app-text)' }}>
                          {summaryLabel}
                        </span>
                        {entry.changed_by_email && (
                          <span style={{ color: 'var(--app-muted)' }}>
                            {' '}
                            · {entry.changed_by_email}
                          </span>
                        )}
                      </div>
                      <span className="tabular-nums" style={{ color: 'var(--app-muted)' }}>
                        {entry.changed_at.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. GLOBAL COLOR THEMES (3 Built-in Themes)                            */}
      {/* ===================================================================== */}
      {section === 'themes' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif-display text-2xl sm:text-3xl" style={{ color: 'var(--app-text)' }}>
                Built-In Global Color Themes
              </h2>
              <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--app-muted)' }}>
                Preview any theme safely before saving, or apply directly across the platform.
              </p>
            </div>
            {previewAppearance && (
              <button
                type="button"
                onClick={exitPreview}
                className="app-btn-secondary min-h-[38px] px-3.5 py-1.5 text-xs font-medium"
              >
                Exit Active Preview
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {GLOBAL_THEMES.map((theme) => {
              const isActive = savedAppearance.active_theme_id === theme.id;
              const isPreviewing = previewAppearance?.active_theme_id === theme.id;
              const c = theme.colors;
              const primaryFg = getReadableForegroundForBg(c.primary, c.text);

              return (
                <article
                  key={theme.id}
                  className="app-card overflow-hidden flex flex-col justify-between transition-all"
                  style={{
                    borderColor: isActive
                      ? c.primary
                      : isPreviewing
                      ? c.highlight
                      : 'var(--app-border)',
                    boxShadow: isActive ? `0 0 0 2px ${c.primary}33, var(--app-shadow)` : 'var(--app-shadow)',
                  }}
                >
                  {/* Mini-UI Visual Preview Header */}
                  <div
                    className="p-4 border-b space-y-3"
                    style={{
                      backgroundColor: c.background,
                      borderColor: c.border,
                    }}
                  >
                    {/* Mini Navbar */}
                    <div
                      className="px-3 py-2 rounded-xl border flex items-center justify-between gap-2"
                      style={{ backgroundColor: c.surface, borderColor: c.border }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-semibold shrink-0"
                          style={{ backgroundColor: c.primary, color: primaryFg }}
                        >
                          24
                        </span>
                        <span
                          className="text-xs font-medium truncate"
                          style={{
                            fontFamily: FONT_FAMILY_MAP[theme.typography.headingFont],
                            color: c.text,
                          }}
                        >
                          {theme.name}
                        </span>
                      </div>
                      {isActive && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0"
                          style={{ backgroundColor: c.christmasGreen, color: '#FFFFFF' }}
                        >
                          <Check className="w-2.5 h-2.5" />
                          Active
                        </span>
                      )}
                    </div>

                    {/* Mini Cards, Buttons & Sample Tiles */}
                    <div
                      className="p-3 rounded-xl border space-y-2.5"
                      style={{ backgroundColor: c.surface, borderColor: c.border }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-xs font-medium"
                          style={{
                            fontFamily: FONT_FAMILY_MAP[theme.typography.headingFont],
                            color: c.text,
                          }}
                        >
                          Parent Studio Preview
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: c.highlight }}
                          title={`Highlight ${c.highlight}`}
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { label: '01', bg: c.primary, fg: primaryFg, border: c.primary },
                          { label: '02', bg: c.surface, fg: c.text, border: c.secondary },
                          { label: '03', bg: c.background, fg: c.muted, border: c.border },
                        ].map((tile) => (
                          <div
                            key={tile.label}
                            className="py-1.5 rounded-lg border text-center text-xs font-semibold tabular-nums"
                            style={{
                              backgroundColor: tile.bg,
                              color: tile.fg,
                              borderColor: tile.border,
                            }}
                          >
                            {tile.label}
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5 pt-0.5">
                        <span
                          className="flex-1 py-1.5 rounded-lg text-[10px] font-medium text-center"
                          style={{ backgroundColor: c.primary, color: primaryFg }}
                        >
                          Primary CTA
                        </span>
                        <span
                          className="px-2.5 py-1.5 rounded-lg text-[10px] font-medium text-center"
                          style={{
                            backgroundColor: c.secondary,
                            color: getReadableForegroundForBg(c.secondary, c.text),
                          }}
                        >
                          Hover
                        </span>
                        <span
                          className="px-2 py-1.5 rounded-lg text-[10px] font-medium text-center"
                          style={{ backgroundColor: `${c.christmasGreen}1F`, color: c.christmasGreen }}
                        >
                          OK
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Details & Actions */}
                  <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3
                            className="font-serif-display text-2xl font-medium"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {theme.name}
                          </h3>
                          <span className="text-[11px] font-mono" style={{ color: 'var(--app-muted)' }}>
                            {theme.id}
                          </span>
                        </div>
                        <p className="text-xs font-medium mt-0.5" style={{ color: 'var(--app-primary)' }}>
                          {theme.tagline}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                          {theme.description}
                        </p>
                      </div>

                      {/* Full Palette Swatch Row */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {[
                          { label: 'Primary', hex: c.primary },
                          { label: 'Secondary', hex: c.secondary },
                          { label: 'Accent', hex: c.accent },
                          { label: 'Highlight', hex: c.highlight },
                          { label: 'Green', hex: c.christmasGreen },
                          { label: 'Background', hex: c.background },
                          { label: 'Text', hex: c.text },
                        ].map((sw) => (
                          <div
                            key={sw.label}
                            title={`${sw.label}: ${sw.hex}`}
                            className="w-6 h-6 rounded-lg border border-black/15"
                            style={{ backgroundColor: sw.hex }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          const previewCfg = buildDefaultGlobalAppearance(theme.id);
                          startPreview(previewCfg);
                          setPreviewModeTarget(theme.id);
                          notify(`Previewing ${theme.name} across the app.`, 'info');
                        }}
                        className="app-btn-secondary flex-1 min-h-[42px] px-3 py-2 text-xs font-medium flex items-center justify-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isPreviewing ? 'Previewing' : 'Preview'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={saving || isActive}
                        onClick={() => void applyTheme(theme.id)}
                        className="app-btn-primary flex-1 min-h-[42px] px-3 py-2 text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        {isActive ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Active Theme</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Apply Theme</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. CUSTOM COLORS                                                      */}
      {/* ===================================================================== */}
      {section === 'colors' && (
        <div className="space-y-6">
          <div className="app-card p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-serif-display text-2xl sm:text-3xl" style={{ color: 'var(--app-text)' }}>
                  Custom Color Tokens
                </h2>
                <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--app-muted)' }}>
                  Fine-tune any HEX token for {draftThemeDef.name} with live WCAG 2.1 contrast auditing.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (invalidHexKeys.length > 0) {
                      notify('Fix invalid HEX colors before previewing.', 'error');
                      return;
                    }
                    startPreview(draft);
                    notify('Live draft preview enabled.', 'info');
                  }}
                  className="app-btn-secondary min-h-[40px] px-3.5 py-2 text-xs font-medium flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview Draft</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void resetAppearance('theme', draft.active_theme_id)}
                  className="app-btn-secondary min-h-[40px] px-3.5 py-2 text-xs font-medium flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Theme</span>
                </button>
                <button
                  type="button"
                  disabled={saving || invalidHexKeys.length > 0}
                  onClick={() => void handleSaveCustomColorsOrSettings()}
                  className="app-btn-primary min-h-[40px] px-4 py-2 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save Custom Theme'}</span>
                </button>
              </div>
            </div>

            {/* WCAG Contrast Warnings */}
            {contrastWarnings.length > 0 ? (
              <div
                role="status"
                className="p-4 rounded-xl border space-y-2"
                style={{
                  backgroundColor: 'var(--app-warning-soft)',
                  borderColor: 'var(--app-warning)',
                }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--app-warning)' }}>
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Accessibility Contrast Advisory ({contrastWarnings.length} pair
                    {contrastWarnings.length > 1 ? 's' : ''} below WCAG target)
                  </span>
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs" style={{ color: 'var(--app-text)' }}>
                  {contrastWarnings.map((w) => (
                    <li key={w.id} className="tabular-nums">
                      • {w.label}: <strong>{w.ratio}:1</strong> (recommended &ge; {w.required}:1)
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div
                className="p-3.5 rounded-xl border flex items-center gap-2 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--app-success-soft)',
                  borderColor: 'var(--app-success)',
                  color: 'var(--app-success)',
                }}
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>All foreground, muted text, and CTA button pairs pass WCAG readability checks.</span>
              </div>
            )}

            {/* Color Token Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {COLOR_TOKEN_FIELDS.map((field) => {
                const rawHex = hexInputs[field.key] || '';
                const valid = isValidHexColor(rawHex);
                const defaultHex = draftThemeDef.colors[field.key];
                const isModified =
                  draft.custom_color_tokens[field.key].toUpperCase() !== defaultHex.toUpperCase();

                return (
                  <div
                    key={field.key}
                    className="p-4 rounded-xl border space-y-2.5"
                    style={{
                      backgroundColor: 'var(--app-background)',
                      borderColor: valid ? 'var(--app-border)' : 'var(--app-error)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold" style={{ color: 'var(--app-text)' }}>
                          {field.label}
                        </p>
                        <p className="text-[11px] leading-snug" style={{ color: 'var(--app-muted)' }}>
                          {field.purpose}
                        </p>
                      </div>
                      {isModified && (
                        <button
                          type="button"
                          onClick={() => handleResetSingleToken(field.key)}
                          title={`Reset ${field.label} to ${defaultHex}`}
                          className="text-[11px] font-medium shrink-0 underline"
                          style={{ color: 'var(--app-primary)' }}
                        >
                          Reset
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <input
                        type="color"
                        aria-label={`${field.label} color picker`}
                        value={
                          isValidHexColor(draft.custom_color_tokens[field.key])
                            ? draft.custom_color_tokens[field.key]
                            : defaultHex
                        }
                        onChange={(e) => handleColorInputChange(field.key, e.target.value)}
                        className="w-11 h-10 rounded-lg border cursor-pointer shrink-0"
                        style={{ borderColor: 'var(--app-border)' }}
                      />
                      <input
                        type="text"
                        aria-label={`${field.label} HEX code`}
                        value={rawHex}
                        onChange={(e) => handleColorInputChange(field.key, e.target.value)}
                        maxLength={7}
                        placeholder="#8F1238"
                        className="app-input flex-1 min-h-[40px] px-3 py-1.5 text-xs font-mono uppercase"
                      />
                    </div>
                    {!valid && (
                      <p className="text-[11px]" style={{ color: 'var(--app-error)' }}>
                        Enter a valid 6-digit HEX code (e.g. {defaultHex}).
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. TYPOGRAPHY                                                         */}
      {/* ===================================================================== */}
      {section === 'typography' && (
        <div className="app-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif-display text-2xl sm:text-3xl" style={{ color: 'var(--app-text)' }}>
                Global Typography Pairings
              </h2>
              <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--app-muted)' }}>
                Select heading and body fonts for the Admin Studio, navigation, login, and global cards. Calendar fonts remain per-calendar.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCustomColorsOrSettings()}
              className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Typography'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Global Heading Font
              </label>
              <select
                value={draft.typography_settings.headingFont}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    typography_settings: {
                      ...prev.typography_settings,
                      headingFont: e.target.value as FontChoice,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                {GLOBAL_FONT_CHOICES.map((f) => (
                  <option key={f} value={f}>
                    {FONT_LABELS[f]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Global Body Font
              </label>
              <select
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
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                {GLOBAL_FONT_CHOICES.map((f) => (
                  <option key={f} value={f}>
                    {FONT_LABELS[f]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Typographic Specimen */}
          <div
            className="p-6 rounded-2xl border space-y-2"
            style={{
              backgroundColor: 'var(--app-background)',
              borderColor: 'var(--app-border)',
            }}
          >
            <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Typographic Specimen Preview
            </p>
            <h3
              className="text-3xl sm:text-4xl font-medium leading-tight"
              style={{
                fontFamily: FONT_FAMILY_MAP[draft.typography_settings.headingFont],
                color: 'var(--app-text)',
              }}
            >
              24 Little Moments – Luxury Keepsake Studio
            </h3>
            <p
              className="text-sm leading-relaxed max-w-2xl"
              style={{
                fontFamily: FONT_FAMILY_MAP[draft.typography_settings.bodyFont],
                color: 'var(--app-muted)',
              }}
            >
              Thoughtfully curated typography ensures administrative controls, family invitations, and onboarding screens feel warm, legible, and unmistakably crafted for heirloom holiday keepsakes.
            </p>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 5. INTERFACE STYLING                                                  */}
      {/* ===================================================================== */}
      {section === 'interface' && (
        <div className="app-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif-display text-2xl sm:text-3xl" style={{ color: 'var(--app-text)' }}>
                Interface Geometry &amp; Surface Controls
              </h2>
              <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--app-muted)' }}>
                Customize global button corners, card radii, borders, elevation shadows, button fill style, and spacing density.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  startPreview(draft);
                  notify('Previewing interface styling.', 'info');
                }}
                className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveCustomColorsOrSettings()}
                className="app-btn-primary min-h-[42px] px-5 py-2 text-xs font-medium flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Interface Style'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Button Corner Radius
              </label>
              <select
                value={draft.interface_settings.buttonRadius}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    interface_settings: {
                      ...prev.interface_settings,
                      buttonRadius: e.target.value as GlobalButtonRadius,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                <option value="none">Sharp Square (0px)</option>
                <option value="sm">Crisp Small (6px)</option>
                <option value="md">Balanced Medium (10px)</option>
                <option value="lg">Soft Rounded (12px)</option>
                <option value="full">Capsule Pill (Full)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Card Corner Radius
              </label>
              <select
                value={draft.interface_settings.cardRadius}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    interface_settings: {
                      ...prev.interface_settings,
                      cardRadius: e.target.value as GlobalCardRadius,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                <option value="none">Architectural (0px)</option>
                <option value="md">Modern Medium (12px)</option>
                <option value="lg">Rounded (16px)</option>
                <option value="xl">Luxury Soft (22px)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Border Style
              </label>
              <select
                value={draft.interface_settings.borderStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    interface_settings: {
                      ...prev.interface_settings,
                      borderStyle: e.target.value as GlobalBorderStyle,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                <option value="subtle">Subtle Hairline</option>
                <option value="crisp">Crisp Contrast</option>
                <option value="bold">Bold Framed (2px)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Shadow Intensity
              </label>
              <select
                value={draft.interface_settings.shadowIntensity}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    interface_settings: {
                      ...prev.interface_settings,
                      shadowIntensity: e.target.value as GlobalShadowIntensity,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                <option value="none">Flat (No Shadow)</option>
                <option value="soft">Soft Ambient</option>
                <option value="elevated">Elevated Depth</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Primary Button Style
              </label>
              <select
                value={draft.interface_settings.buttonStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    interface_settings: {
                      ...prev.interface_settings,
                      buttonStyle: e.target.value as GlobalButtonStyle,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                <option value="solid">Solid Brand Fill</option>
                <option value="soft">Soft Tinted Surface</option>
                <option value="outline">Minimal Bordered Outline</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Interface Spacing Density
              </label>
              <select
                value={draft.interface_settings.density}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    interface_settings: {
                      ...prev.interface_settings,
                      density: e.target.value as GlobalInterfaceDensity,
                    },
                  }))
                }
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-sm"
              >
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="spacious">Spacious</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 6. THEME PREVIEW                                                      */}
      {/* ===================================================================== */}
      {section === 'preview' && (
        <div className="space-y-4">
          <div className="app-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'draft', label: 'Current Draft' },
                  { id: 'ruby-christmas', label: 'Ruby Christmas' },
                  { id: 'nordic-festive', label: 'Nordic Festive' },
                  { id: 'candy-christmas', label: 'Candy Christmas' },
                ] as const
              ).map((opt) => {
                const selected = previewModeTarget === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreviewModeTarget(opt.id)}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium transition-colors"
                    style={{
                      borderRadius: 'var(--app-btn-radius)',
                      backgroundColor: selected
                        ? 'var(--app-primary)'
                        : 'var(--app-background)',
                      color: selected ? 'var(--app-primary-fg)' : 'var(--app-text)',
                      border: `1px solid ${
                        selected ? 'var(--app-primary)' : 'var(--app-border)'
                      }`,
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  startPreview(previewConfigForPlayground);
                  notify('Applied to live browser preview.', 'info');
                }}
                className="app-btn-secondary min-h-[38px] px-3.5 py-1.5 text-xs font-medium flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Test Live Across App</span>
              </button>
              {previewModeTarget !== 'draft' ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void applyTheme(previewModeTarget)}
                  className="app-btn-primary min-h-[38px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply {getGlobalThemeDefinition(previewModeTarget).name}</span>
                </button>
              ) : (
                hasUnsavedDraftChanges && (
                  <button
                    type="button"
                    disabled={saving || invalidHexKeys.length > 0}
                    onClick={() => void handleSaveCustomColorsOrSettings()}
                    className="app-btn-primary min-h-[38px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save Draft Globally</span>
                  </button>
                )
              )}
            </div>
          </div>

          <GlobalThemeInteractivePreview config={previewConfigForPlayground} />
        </div>
      )}

      {/* ===================================================================== */}
      {/* 7. APPEARANCE SETTINGS & AUDIT HISTORY                                */}
      {/* ===================================================================== */}
      {section === 'settings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="app-card p-6 space-y-4">
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Recovery &amp; Defaults
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                Safely restore the previous global theme snapshot or return the platform shell to Ruby Christmas defaults. Existing users, calendars, photos, invitations, and per-calendar themes are never touched.
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  disabled={saving || !hasPrevious}
                  onClick={() => void restorePrevious()}
                  className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Restore Previous Theme</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void resetAppearance('all', 'ruby-christmas')}
                  className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset to Ruby Christmas</span>
                </button>
              </div>
            </div>

            <div className="app-card p-6 space-y-3">
              <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Scope &amp; Isolation Guarantees
              </h2>
              <ul className="space-y-2 text-xs" style={{ color: 'var(--app-muted)' }}>
                <li>
                  • <strong style={{ color: 'var(--app-text)' }}>Role Guard:</strong> Only platform administrators (<code className="font-mono">role = admin</code>) can access or modify Global Appearance &amp; Brand Studio.
                </li>
                <li>
                  • <strong style={{ color: 'var(--app-text)' }}>Cross-Session Persistence:</strong> Saved in <code className="font-mono">global_appearance_settings</code> and synced to all visitors on load.
                </li>
                <li>
                  • <strong style={{ color: 'var(--app-text)' }}>Calendar Independence:</strong> Individual calendars keep their own <code className="font-mono">calendar_settings</code> themes, uploaded desktop/mobile backgrounds, fonts, and snow/star effects.
                </li>
              </ul>
            </div>
          </div>

          <div className="app-card overflow-hidden">
            <div
              className="px-5 py-4 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--app-border)' }}
            >
              <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Global Appearance Change History
              </h3>
              <span className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                {history.length} recorded event{history.length === 1 ? '' : 's'}
              </span>
            </div>

            {history.length === 0 ? (
              <p className="p-6 text-xs text-center" style={{ color: 'var(--app-muted)' }}>
                No global appearance history entries yet.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
                {history.map((entry) => {
                  const def = getGlobalThemeDefinition(entry.new_theme_id);
                  const prevDef = entry.previous_theme_id
                    ? getGlobalThemeDefinition(entry.previous_theme_id)
                    : null;
                  return (
                    <div
                      key={entry.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      style={{ borderColor: 'var(--app-border)' }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-4 h-4 rounded border border-black/15 shrink-0"
                          style={{
                            backgroundColor:
                              entry.new_snapshot?.custom_color_tokens?.primary ||
                              entry.previous_snapshot?.custom_color_tokens?.primary ||
                              def.colors.primary,
                          }}
                        />
                        <div className="min-w-0">
                          <p className="font-medium" style={{ color: 'var(--app-text)' }}>
                            {prevDef && entry.previous_theme_id !== entry.new_theme_id
                              ? `${prevDef.name} → ${def.name}`
                              : `Updated ${def.name}`}
                          </p>
                          <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
                            ID: {entry.new_theme_id} · Previous snapshot preserved
                            {entry.changed_by_email ? ` · by ${entry.changed_by_email}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="tabular-nums" style={{ color: 'var(--app-muted)' }}>
                        {entry.changed_at.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
