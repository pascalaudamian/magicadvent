import { useState } from 'react';
import { ArrowUpDown, Image as ImageIcon } from 'lucide-react';
import type { CalendarThemeConfig, PublicCalendarDay } from '../types/calendar';
import {
  FONT_FAMILY_MAP,
  buildDefaultThemeConfig,
  getButtonRadiusPx,
  getPhotoFrameStyles,
  getShadowStyle,
  isHexLight,
} from '../lib/themes';
import { ResponsivePicture } from './ResponsivePicture';

interface PhotoGalleryProps {
  days: PublicCalendarDay[];
  babyName?: string;
  loading: boolean;
  onOpenMemory: (day: PublicCalendarDay) => void;
  onBackToCalendar: () => void;
  theme?: CalendarThemeConfig;
}

function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function PhotoGallery({
  days,
  babyName,
  loading,
  onOpenMemory,
  onBackToCalendar,
  theme,
}: PhotoGalleryProps) {
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const resolvedTheme = theme || buildDefaultThemeConfig('elegant-christmas');
  const isDark = Boolean(resolvedTheme.custom_design_settings?.isDark);
  const typo = resolvedTheme.typography_settings;
  const tile = resolvedTheme.tile_settings;
  const titleFont = FONT_FAMILY_MAP[typo.titleFont];
  const frameStyles = getPhotoFrameStyles(
    tile.photoFrameStyle,
    tile,
    typo.accentColor,
    isDark
  );
  const buttonRadius = getButtonRadiusPx(tile.buttonStyle);
  const primaryBtnText = isHexLight(typo.accentColor) ? '#1B1714' : '#FFFFFF';

  const unlockedMemories = days
    .filter((d) => d.is_available && d.photo_url)
    .sort((a, b) =>
      sortOrder === 'asc'
        ? a.scheduled_date.localeCompare(b.scheduled_date)
        : b.scheduled_date.localeCompare(a.scheduled_date)
    );

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b"
        style={{ borderColor: tile.borderColor }}
      >
        <div>
          <p className="text-xs sm:text-sm font-medium" style={{ color: typo.accentColor }}>
            {babyName ? `${babyName}'s Keepsake Wall` : 'Memory Wall'}
          </p>
          <h1
            className="mt-1 text-4xl sm:text-5xl font-medium"
            style={{ fontFamily: titleFont, color: typo.titleColor }}
          >
            Our Little Memories
          </h1>
          <p className="mt-2 text-sm max-w-xl" style={{ color: typo.subtitleColor }}>
            Every photograph unlocked so far this December, preserved in chronological order.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSortOrder((s) => (s === 'asc' ? 'desc' : 'asc'))}
          className="self-start sm:self-auto min-h-[44px] px-4 py-2 border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          style={{
            backgroundColor: tile.cardBg,
            borderColor: tile.borderColor,
            color: typo.titleColor,
            borderRadius: buttonRadius,
          }}
        >
          <ArrowUpDown className="w-3.5 h-3.5" style={{ color: typo.accentColor }} />
          <span>{sortOrder === 'asc' ? 'Oldest to Newest' : 'Newest First'}</span>
        </button>
      </div>

      {loading ? (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="aspect-[4/4.6] rounded-2xl animate-pulse opacity-60"
              style={{ backgroundColor: tile.lockedBg }}
            />
          ))}
        </div>
      ) : unlockedMemories.length === 0 ? (
        <div
          className="mt-12 border rounded-3xl p-8 sm:p-14 text-center max-w-xl mx-auto"
          style={{
            backgroundColor: tile.cardBg,
            borderColor: tile.borderColor,
            boxShadow: getShadowStyle(tile.shadow, isDark),
          }}
        >
          <div
            className="w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto"
            style={{
              backgroundColor: tile.lockedBg,
              borderColor: tile.borderColor,
              color: typo.accentColor,
            }}
          >
            <ImageIcon className="w-5 h-5" />
          </div>
          <h2
            className="mt-4 text-2xl sm:text-3xl"
            style={{ fontFamily: titleFont, color: typo.titleColor }}
          >
            The first memory is waiting
          </h2>
          <p className="mt-2 text-sm leading-relaxed" style={{ color: typo.subtitleColor }}>
            As each December morning arrives and its door is unwrapped, photographs and notes will appear here automatically.
          </p>
          <button
            type="button"
            onClick={onBackToCalendar}
            className="mt-6 min-h-[44px] px-6 py-2.5 text-sm font-medium transition-colors"
            style={{
              backgroundColor: typo.accentColor,
              color: primaryBtnText,
              borderRadius: buttonRadius,
            }}
          >
            Return to Calendar
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {unlockedMemories.map((memory) => (
            <article
              key={memory.day_number}
              onClick={() => onOpenMemory(memory)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenMemory(memory);
                }
              }}
              tabIndex={0}
              role="button"
              className="group cursor-pointer hover:-translate-y-1 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2"
              style={{
                ...frameStyles.containerStyle,
                boxShadow:
                  frameStyles.containerStyle.boxShadow ||
                  getShadowStyle(tile.shadow, isDark),
              }}
            >
              <div
                className="aspect-[4/3] overflow-hidden"
                style={{
                  borderRadius: frameStyles.imageRadius,
                  backgroundColor: tile.lockedBg,
                }}
              >
                <ResponsivePicture
                  variants={memory.variants}
                  photoUrl={memory.photo_url}
                  thumbnailUrl={memory.thumbnail_url}
                  context="grid"
                  loading="lazy"
                  alt={memory.photo_title || `Day ${memory.day_number} memory`}
                  className="block w-full h-full"
                  imgClassName="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              </div>

              <div className="mt-4 px-1">
                <div className="flex items-center gap-2 text-xs" style={{ color: typo.accentColor }}>
                  <span>Day {String(memory.day_number).padStart(2, '0')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateLabel(memory.scheduled_date)}</span>
                </div>
                <h3
                  className="mt-1 font-handwritten text-2xl leading-snug"
                  style={{ color: typo.titleColor }}
                >
                  {memory.photo_title || `Memory ${memory.day_number}`}
                </h3>
                {memory.message && (
                  <p
                    className="mt-1.5 text-sm line-clamp-2 leading-relaxed"
                    style={{ color: typo.subtitleColor }}
                  >
                    {memory.message}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
