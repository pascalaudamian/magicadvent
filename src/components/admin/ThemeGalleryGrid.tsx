import { Check, Sparkles } from 'lucide-react';
import type { ThemeId } from '../../types/calendar';
import { THEME_PRESETS, getPatternDataUri, isHexLight } from '../../lib/themes';

interface ThemeGalleryGridProps {
  selectedThemeId: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function ThemeGalleryGrid({
  selectedThemeId,
  onSelectTheme,
  disabled = false,
  compact = false,
}: ThemeGalleryGridProps) {
  return (
    <div
      className={`grid gap-4 ${
        compact
          ? 'grid-cols-1 sm:grid-cols-2'
          : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4'
      }`}
    >
      {THEME_PRESETS.map((preset) => {
        const active = preset.id === selectedThemeId;
        const d = preset.defaults;
        const patternUri = getPatternDataUri(
          d.background_effects.pattern,
          preset.isDark ? '#E7C988' : d.typography_settings.accentColor
        );

        return (
          <div
            key={preset.id}
            onClick={() => !disabled && onSelectTheme(preset.id)}
            onKeyDown={(e) => {
              if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onSelectTheme(preset.id);
              }
            }}
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-pressed={active}
            className={`group rounded-2xl border overflow-hidden text-left transition-all flex flex-col ${
              disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:-translate-y-0.5'
            } ${
              active
                ? 'border-[#C4A477] ring-2 ring-[#C4A477]/35 shadow-md bg-white'
                : 'border-[#E8DED0] hover:border-[#C4A477] bg-white'
            }`}
          >
            {/* Visual Mini-Calendar Preview Thumbnail */}
            <div
              className="relative h-32 p-3 flex flex-col justify-between overflow-hidden"
              style={{
                backgroundColor: d.background_color,
                backgroundImage:
                  d.gradient_settings.colors.length >= 2
                    ? `linear-gradient(${d.gradient_settings.angle}deg, ${d.gradient_settings.colors.join(', ')})`
                    : undefined,
              }}
            >
              {patternUri && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundImage: patternUri,
                    backgroundRepeat: 'repeat',
                    opacity: Math.max(0.1, d.background_effects.patternOpacity / 100),
                  }}
                />
              )}

              {/* Top Mini Header Bar */}
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span
                  className="text-[11px] font-semibold truncate"
                  style={{ color: d.typography_settings.titleColor }}
                >
                  {preset.name}
                </span>
                {active && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0"
                    style={{
                      backgroundColor: d.typography_settings.accentColor,
                      color: isHexLight(d.typography_settings.accentColor)
                        ? '#1B1714'
                        : '#FFFFFF',
                    }}
                  >
                    <Check className="w-2.5 h-2.5" />
                    Active
                  </span>
                )}
              </div>

              {/* Miniature 4-Tile Advent Grid inside Thumbnail */}
              <div className="relative z-10 grid grid-cols-4 gap-1.5 mt-2">
                {[1, 2, 3, 4].map((num) => {
                  const locked = num === 4;
                  return (
                    <div
                      key={num}
                      className="h-11 rounded-lg px-1.5 py-1 flex flex-col justify-between border"
                      style={{
                        backgroundColor: locked
                          ? d.tile_settings.lockedBg
                          : d.tile_settings.cardBg,
                        borderColor:
                          num === 3
                            ? d.typography_settings.accentColor
                            : d.tile_settings.borderColor,
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{
                          backgroundColor: d.typography_settings.accentColor,
                          opacity: locked ? 0.4 : 0.9,
                        }}
                      />
                      <span
                        className="text-xs font-semibold tabular-nums leading-none"
                        style={{
                          color: locked
                            ? d.tile_settings.lockedNumberColor
                            : d.tile_settings.numberColor,
                        }}
                      >
                        0{num}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Theme Info + Apply Action */}
            <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-serif-display text-lg font-medium text-[#51483F] leading-tight">
                    {preset.name}
                  </h3>
                  <div className="flex items-center gap-1 shrink-0">
                    {preset.swatches.map((swatch, idx) => (
                      <span
                        key={idx}
                        className="w-3 h-3 rounded-full border border-black/10"
                        style={{ backgroundColor: swatch }}
                        title={swatch}
                      />
                    ))}
                  </div>
                </div>
                <p className="mt-0.5 text-[11px] font-medium text-[#A98B68]">
                  {preset.tagline}
                </p>
                {!compact && (
                  <p className="mt-1.5 text-xs text-[#7B7065] line-clamp-2 leading-relaxed">
                    {preset.description}
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!disabled) onSelectTheme(preset.id);
                }}
                className={`w-full min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#FAF8F3] border border-[#C4A477] text-[#51483F]'
                    : 'bg-[#C4A477] hover:bg-[#A98B68] text-white'
                }`}
              >
                {active ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#A98B68]" />
                    <span>Selected Theme</span>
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
        );
      })}
    </div>
  );
}
