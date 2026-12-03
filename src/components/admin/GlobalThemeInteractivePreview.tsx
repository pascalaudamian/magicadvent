import React, { useState } from 'react';
import {
  Monitor,
  Tablet,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Lock,
  Sparkles,
  Image as ImageIcon,
  CalendarDays,
  X,
} from 'lucide-react';
import type { GlobalAppearanceConfig } from '../../types/calendar';
import {
  buildGlobalCssVariables,
  getGlobalThemeDefinition,
} from '../../lib/globalThemes';
import { FONT_FAMILY_MAP } from '../../lib/themes';

interface GlobalThemeInteractivePreviewProps {
  config: GlobalAppearanceConfig;
  title?: string;
}

const SAMPLE_IMG = '/src/assets/images/hero_christmas_keepsake_1796115383770.jpg';

export function GlobalThemeInteractivePreview({
  config,
  title = 'Interactive Global Theme Preview',
}: GlobalThemeInteractivePreviewProps) {
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [sampleInput, setSampleInput] = useState('Grandma & Grandpa');
  const [selectedTileDay, setSelectedTileDay] = useState<number>(8);
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const vars = buildGlobalCssVariables(config) as React.CSSProperties;
  const def = getGlobalThemeDefinition(config.active_theme_id);
  const c = config.custom_color_tokens;
  const headingFont = FONT_FAMILY_MAP[config.typography_settings.headingFont];
  const bodyFont = FONT_FAMILY_MAP[config.typography_settings.bodyFont];

  const containerWidth =
    viewport === 'mobile'
      ? 'max-w-[340px]'
      : viewport === 'tablet'
      ? 'max-w-[680px]'
      : 'w-full';

  return (
    <div className="app-card overflow-hidden">
      {/* Preview Toolbar */}
      <div
        className="px-4 sm:px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
        style={{
          borderColor: 'var(--app-border)',
          backgroundColor: 'var(--app-background)',
        }}
      >
        <div>
          <p className="text-xs font-semibold" style={{ color: 'var(--app-text)' }}>
            {title} · {def.name}
          </p>
          <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
            Interactive sandbox previewing global navigation, cards, buttons, forms, dialogs &amp; notifications.
          </p>
        </div>

        <div
          className="flex items-center gap-1 p-1 border rounded-xl"
          style={{
            backgroundColor: 'var(--app-surface)',
            borderColor: 'var(--app-border)',
          }}
        >
          {[
            { id: 'desktop' as const, label: 'Desktop', icon: Monitor },
            { id: 'tablet' as const, label: 'Tablet', icon: Tablet },
            { id: 'mobile' as const, label: 'Mobile', icon: Smartphone },
          ].map((vp) => {
            const Icon = vp.icon;
            const active = viewport === vp.id;
            return (
              <button
                key={vp.id}
                type="button"
                onClick={() => setViewport(vp.id)}
                className="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors"
                style={{
                  backgroundColor: active ? 'var(--app-primary)' : 'transparent',
                  color: active ? 'var(--app-primary-fg)' : 'var(--app-muted)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{vp.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Preview Canvas Frame */}
      <div
        className="p-4 sm:p-6 flex justify-center overflow-x-auto"
        style={{ backgroundColor: 'var(--app-surface-tint)' }}
      >
        <div
          style={{
            ...vars,
            fontFamily: bodyFont,
            backgroundColor: c.background,
            color: c.text,
            borderRadius: 'var(--app-card-radius)',
            border: `var(--app-border-width) solid var(--app-border)`,
            boxShadow: 'var(--app-shadow)',
          }}
          className={`${containerWidth} mx-auto relative overflow-hidden transition-all duration-300`}
        >
          {/* Main Top Navigation */}
          <div
            className="px-4 py-3 border-b flex items-center justify-between gap-3"
            style={{
              backgroundColor: c.surface,
              borderColor: 'var(--app-border)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-7 h-7 flex items-center justify-center text-xs font-semibold shrink-0"
                style={{
                  backgroundColor: c.primary,
                  color: 'var(--app-primary-fg)',
                  borderRadius: 'var(--app-btn-radius)',
                }}
              >
                24
              </span>
              <span
                className="text-base font-medium truncate"
                style={{ fontFamily: headingFont, color: c.text }}
              >
                24 Little Moments
              </span>
            </div>

            {viewport !== 'mobile' && (
              <div className="flex items-center gap-4 text-xs font-medium">
                <span style={{ color: c.primary }}>Dashboard</span>
                <span style={{ color: c.muted }}>Calendars</span>
                <span style={{ color: c.muted }}>Brand Studio</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="px-3 py-1.5 text-xs font-medium shrink-0 transition-colors"
              style={{
                backgroundColor: 'var(--app-btn-bg)',
                color: 'var(--app-btn-text)',
                border: '1px solid var(--app-btn-border)',
                borderRadius: 'var(--app-btn-radius)',
              }}
            >
              Preview Dialog
            </button>
          </div>

          {/* Mini Workspace Grid: Sidebar + Main */}
          <div
            className={`grid ${
              viewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-12'
            }`}
          >
            {/* Sidebar Snippet */}
            {viewport !== 'mobile' && (
              <div
                className="col-span-4 lg:col-span-3 p-3.5 border-r space-y-2"
                style={{
                  backgroundColor: c.surface,
                  borderColor: 'var(--app-border)',
                }}
              >
                <p
                  className="text-[10px] font-semibold uppercase tracking-wider px-2"
                  style={{ color: c.muted }}
                >
                  Admin Studio
                </p>
                {[
                  { label: 'Overview', active: true },
                  { label: 'Brand Studio', active: false },
                  { label: 'Family Invites', active: false },
                  { label: 'Settings', active: false },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="px-2.5 py-2 text-xs font-medium flex items-center gap-2"
                    style={{
                      borderRadius: 'var(--app-btn-radius)',
                      backgroundColor: item.active ? 'var(--app-primary-soft)' : 'transparent',
                      color: item.active ? c.primary : c.muted,
                    }}
                  >
                    <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Main Showcase Area */}
            <div
              className={`${
                viewport === 'mobile' ? '' : 'col-span-8 lg:col-span-9'
              } p-4 sm:p-5 space-y-4`}
            >
              {/* KPI Stats Row */}
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: 'Published', value: '18' },
                  { label: 'Photos', value: '24' },
                  { label: 'Invites', value: '12' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-3 border"
                    style={{
                      backgroundColor: c.surface,
                      borderColor: 'var(--app-border)',
                      borderRadius: 'var(--app-card-radius)',
                    }}
                  >
                    <p className="text-[11px]" style={{ color: c.muted }}>
                      {stat.label}
                    </p>
                    <p
                      className="text-xl font-medium tabular-nums mt-0.5"
                      style={{ fontFamily: headingFont, color: c.text }}
                    >
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Action Buttons & Form Input */}
              <div
                className="p-4 border space-y-3"
                style={{
                  backgroundColor: c.surface,
                  borderColor: 'var(--app-border)',
                  borderRadius: 'var(--app-card-radius)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4
                    className="text-lg font-medium"
                    style={{ fontFamily: headingFont, color: c.text }}
                  >
                    Buttons &amp; Form Field
                  </h4>
                  <span
                    className="text-[11px] font-medium flex items-center gap-1"
                    style={{ color: c.christmasGreen }}
                  >
                    <Sparkles className="w-3 h-3" style={{ color: c.highlight }} />
                    Festive Token Active
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="px-3.5 py-2 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: 'var(--app-btn-bg)',
                      color: 'var(--app-btn-text)',
                      border: '1px solid var(--app-btn-border)',
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    Primary Action
                  </button>
                  <button
                    type="button"
                    className="px-3.5 py-2 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: c.secondary,
                      color: 'var(--app-secondary-fg)',
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    Secondary Hover
                  </button>
                  <button
                    type="button"
                    className="px-3.5 py-2 text-xs font-medium border"
                    style={{
                      backgroundColor: c.surface,
                      color: c.text,
                      borderColor: 'var(--app-border)',
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    Outline Button
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <input
                    type="text"
                    value={sampleInput}
                    onChange={(e) => setSampleInput(e.target.value)}
                    aria-label="Sample recipient input"
                    className="px-3 py-2 text-xs border focus:outline-none"
                    style={{
                      backgroundColor: c.background,
                      color: c.text,
                      borderColor: 'var(--app-border)',
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  />
                  <div
                    className="px-3 py-2 text-xs border flex items-center justify-between"
                    style={{
                      backgroundColor: 'var(--app-highlight-soft)',
                      borderColor: c.highlight,
                      color: c.text,
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    <span>Highlight Accent</span>
                    <span className="font-mono text-[10px]">{c.highlight}</span>
                  </div>
                </div>
              </div>

              {/* Sample Calendar Tiles + Photo Viewer Card */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  className="p-3.5 border space-y-2.5"
                  style={{
                    backgroundColor: c.surface,
                    borderColor: 'var(--app-border)',
                    borderRadius: 'var(--app-card-radius)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium" style={{ color: c.text }}>
                      Calendar Day Tiles
                    </p>
                    <span className="text-[10px]" style={{ color: c.muted }}>
                      Click to test
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTileDay(8);
                        setLockedNotice(null);
                      }}
                      className="p-2.5 border text-center transition-colors"
                      style={{
                        backgroundColor:
                          selectedTileDay === 8 ? 'var(--app-primary-soft)' : c.surface,
                        borderColor:
                          selectedTileDay === 8 ? c.primary : 'var(--app-border)',
                        borderRadius: 'var(--app-btn-radius)',
                      }}
                    >
                      <span
                        className="block text-[10px] font-medium"
                        style={{ color: selectedTileDay === 8 ? c.primary : c.christmasGreen }}
                      >
                        {selectedTileDay === 8 ? 'Selected' : 'Today'}
                      </span>
                      <span
                        className="text-base font-medium tabular-nums"
                        style={{ fontFamily: headingFont, color: c.text }}
                      >
                        08
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTileDay(7);
                        setLockedNotice(null);
                      }}
                      className="p-2.5 border text-center transition-colors"
                      style={{
                        backgroundColor:
                          selectedTileDay === 7 ? 'var(--app-primary-soft)' : c.surface,
                        borderColor:
                          selectedTileDay === 7 ? c.primary : 'var(--app-border)',
                        borderRadius: 'var(--app-btn-radius)',
                      }}
                    >
                      <span
                        className="block text-[10px] font-medium"
                        style={{ color: selectedTileDay === 7 ? c.primary : c.christmasGreen }}
                      >
                        {selectedTileDay === 7 ? 'Selected' : 'Open'}
                      </span>
                      <span
                        className="text-base font-medium tabular-nums"
                        style={{ fontFamily: headingFont, color: c.text }}
                      >
                        07
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLockedNotice('Door 09 unlocks on December 9.')}
                      className="p-2.5 border text-center opacity-75 transition-opacity hover:opacity-100"
                      style={{
                        backgroundColor: c.background,
                        borderColor: 'var(--app-border)',
                        borderRadius: 'var(--app-btn-radius)',
                      }}
                    >
                      <Lock className="w-3 h-3 mx-auto mb-0.5" style={{ color: c.muted }} />
                      <span
                        className="text-base font-medium tabular-nums"
                        style={{ fontFamily: headingFont, color: c.muted }}
                      >
                        09
                      </span>
                    </button>
                  </div>
                  {lockedNotice && (
                    <p className="text-[11px] font-medium" style={{ color: c.warning }}>
                      {lockedNotice}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setPhotoViewerOpen(true)}
                  className="p-3 border flex items-center gap-3 text-left transition-colors hover:opacity-95"
                  style={{
                    backgroundColor: c.surface,
                    borderColor: 'var(--app-border)',
                    borderRadius: 'var(--app-card-radius)',
                  }}
                >
                  <div
                    className="w-16 h-16 overflow-hidden shrink-0 border"
                    style={{
                      borderColor: 'var(--app-border)',
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    <img
                      src={SAMPLE_IMG}
                      alt="Sample keepsake preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-[11px]" style={{ color: c.primary }}>
                      <ImageIcon className="w-3 h-3" />
                      <span>Open Photo Viewer</span>
                    </div>
                    <p
                      className="text-sm font-medium truncate"
                      style={{ fontFamily: headingFont, color: c.text }}
                    >
                      Baby&apos;s First Morning
                    </p>
                    <p className="text-[11px] truncate" style={{ color: c.muted }}>
                      Warm candlelight memory
                    </p>
                  </div>
                </button>
              </div>

              {/* Status Notification Samples */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div
                  className="px-3 py-2 border text-xs flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--app-success-soft)',
                    borderColor: c.success,
                    color: c.success,
                    borderRadius: 'var(--app-btn-radius)',
                  }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-medium">Saved cleanly</span>
                </div>
                <div
                  className="px-3 py-2 border text-xs flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--app-warning-soft)',
                    borderColor: c.warning,
                    color: c.warning,
                    borderRadius: 'var(--app-btn-radius)',
                  }}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-medium">Review contrast</span>
                </div>
                <div
                  className="px-3 py-2 border text-xs flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--app-error-soft)',
                    borderColor: c.error,
                    color: c.error,
                    borderRadius: 'var(--app-btn-radius)',
                  }}
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-medium">Action required</span>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Photo Viewer Preview Overlay inside sandbox */}
          {photoViewerOpen && (
            <div
              className="absolute inset-0 z-30 flex items-center justify-center p-4"
              style={{ backgroundColor: 'rgba(27, 23, 20, 0.55)' }}
              onClick={() => setPhotoViewerOpen(false)}
            >
              <div
                className="w-full max-w-md overflow-hidden border shadow-2xl"
                style={{
                  backgroundColor: c.surface,
                  borderColor: 'var(--app-border)',
                  borderRadius: 'var(--app-card-radius)',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="relative h-44 overflow-hidden">
                  <img
                    src={SAMPLE_IMG}
                    alt="Photo Viewer keepsake preview"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoViewerOpen(false)}
                    aria-label="Close photo viewer preview"
                    className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-black/50 text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 space-y-1.5">
                  <p className="text-[11px] font-medium" style={{ color: c.primary }}>
                    Day 0{selectedTileDay} · Photo Viewer Preview
                  </p>
                  <h5
                    className="text-xl font-medium"
                    style={{ fontFamily: headingFont, color: c.text }}
                  >
                    Baby&apos;s First Morning
                  </h5>
                  <p className="text-xs leading-relaxed" style={{ color: c.muted }}>
                    A cozy December morning by the Christmas tree, framed with your active global surface, typography, and corner tokens.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Interactive Modal Preview Overlay inside sandbox */}
          {modalOpen && (
            <div
              className="absolute inset-0 z-30 flex items-center justify-center p-4"
              style={{ backgroundColor: 'rgba(27, 23, 20, 0.45)' }}
              onClick={() => setModalOpen(false)}
            >
              <div
                className="w-full max-w-sm p-5 border space-y-3 shadow-2xl"
                style={{
                  backgroundColor: c.surface,
                  borderColor: 'var(--app-border)',
                  borderRadius: 'var(--app-card-radius)',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2">
                  <h5
                    className="text-xl font-medium"
                    style={{ fontFamily: headingFont, color: c.text }}
                  >
                    Sample Modal Dialog
                  </h5>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    aria-label="Close sample modal"
                    className="p-1 rounded-lg"
                    style={{ color: c.muted }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: c.muted }}>
                  Modals, confirmation prompts, and share dialogs automatically inherit your active global surface, border, and button tokens.
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-3 py-1.5 text-xs font-medium border"
                    style={{
                      backgroundColor: c.background,
                      borderColor: 'var(--app-border)',
                      color: c.text,
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-3.5 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--app-btn-bg)',
                      color: 'var(--app-btn-text)',
                      borderRadius: 'var(--app-btn-radius)',
                    }}
                  >
                    Confirm
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
