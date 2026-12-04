import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, X, Image as ImageIcon } from 'lucide-react';
import type { CalendarThemeConfig, PublicCalendarDay } from '../types/calendar';
import {
  FONT_FAMILY_MAP,
  buildDefaultThemeConfig,
  getButtonRadiusPx,
  getPhotoFrameStyles,
} from '../lib/themes';
import { ResponsivePicture } from './ResponsivePicture';
import { useOverlayBack } from '../lib/overlayHistory';

interface PhotoModalProps {
  day: PublicCalendarDay | null;
  availableDays: PublicCalendarDay[];
  babyName?: string;
  onClose: () => void;
  onNavigateDay: (day: PublicCalendarDay) => void;
  theme?: CalendarThemeConfig;
}

function formatLongDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function PhotoModal({
  day,
  availableDays,
  babyName,
  onClose,
  onNavigateDay,
  theme,
}: PhotoModalProps) {
  const [isUnwrapping, setIsUnwrapping] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useOverlayBack('photo-modal', Boolean(day), onClose);
  useOverlayBack('photo-fullscreen', Boolean(day && fullscreen), () => setFullscreen(false));

  useEffect(() => {
    if (!day) return;
    setImgLoaded(false);
    setImgError(false);
    setFullscreen(false);
    setIsUnwrapping(true);
    const t = window.setTimeout(() => setIsUnwrapping(false), 620);
    return () => window.clearTimeout(t);
  }, [day?.day_number]);

  useEffect(() => {
    if (!day) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fullscreen) {
          setFullscreen(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        const idx = availableDays.findIndex((d) => d.day_number === day.day_number);
        if (idx > 0) onNavigateDay(availableDays[idx - 1]);
      } else if (e.key === 'ArrowRight') {
        const idx = availableDays.findIndex((d) => d.day_number === day.day_number);
        if (idx >= 0 && idx < availableDays.length - 1) onNavigateDay(availableDays[idx + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [day, fullscreen, availableDays, onClose, onNavigateDay]);

  if (!day) return null;

  const resolvedTheme = theme || buildDefaultThemeConfig('elegant-christmas');
  const isDark = Boolean(resolvedTheme.custom_design_settings?.isDark);
  const typo = resolvedTheme.typography_settings;
  const tile = resolvedTheme.tile_settings;
  const titleFont = FONT_FAMILY_MAP[typo.titleFont];
  const numberFont = FONT_FAMILY_MAP[typo.numberFont];
  const surfaceBg = isDark ? '#10231C' : resolvedTheme.background_color || '#FAF8F3';
  const frameStyles = getPhotoFrameStyles(tile.photoFrameStyle, tile, typo.accentColor, isDark);
  const buttonRadius = getButtonRadiusPx(tile.buttonStyle);

  const currentIdx = availableDays.findIndex((d) => d.day_number === day.day_number);
  const prevDay = currentIdx > 0 ? availableDays[currentIdx - 1] : null;
  const nextDay =
    currentIdx >= 0 && currentIdx < availableDays.length - 1 ? availableDays[currentIdx + 1] : null;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 48) return;
    if (delta > 0 && prevDay) {
      onNavigateDay(prevDay);
    } else if (delta < 0 && nextDay) {
      onNavigateDay(nextDay);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={`Day ${day.day_number} Memory`}
      >
        {/* Fullscreen Lightbox View */}
        {fullscreen && (day.photo_url || day.thumbnail_url || day.variants) ? (
          <div
            className="fixed inset-0 z-60 h-[100dvh] w-screen bg-[#111111]/95 flex flex-col items-center justify-center p-4"
            onClick={(e) => {
              e.stopPropagation();
              setFullscreen(false);
            }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              aria-label="Exit fullscreen photo"
              className="absolute top-4 right-4 min-h-[48px] min-w-[48px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
            >
              <Minimize2 className="w-5 h-5" />
            </button>
            <ResponsivePicture
              variants={day.variants}
              photoUrl={day.photo_url}
              thumbnailUrl={day.thumbnail_url}
              context="fullscreen"
              alt={day.photo_title || `Day ${day.day_number} baby memory`}
              className="flex items-center justify-center"
              imgClassName="max-h-[80dvh] max-w-[94vw] object-contain rounded-lg shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
            {(day.photo_title || day.caption) && (
              <p className="mt-4 font-handwritten text-2xl text-white/90 text-center px-4">
                {day.photo_title || day.caption}
              </p>
            )}
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="relative w-full max-w-2xl max-h-[92dvh] flex flex-col border-t sm:border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
            style={{ backgroundColor: surfaceBg, borderColor: tile.borderColor }}
          >
            {/* Mobile Sheet Grab Indicator */}
            <div
              className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0"
              style={{ backgroundColor: tile.cardBg }}
            >
              <span
                className="w-10 h-1 rounded-full"
                style={{ backgroundColor: tile.borderColor }}
                aria-hidden="true"
              />
            </div>

            {/* Door Unwrapping Animation Overlay */}
            <AnimatePresence>
              {isUnwrapping && (
                <motion.div
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35 }}
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center"
                  style={{ backgroundColor: surfaceBg }}
                >
                  <motion.div
                    initial={{ scale: 0.85, rotateY: 0 }}
                    animate={{ scale: 1.05, rotateY: -75, opacity: 0 }}
                    transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                    className="w-36 h-48 sm:w-40 sm:h-52 rounded-2xl border shadow-lg flex flex-col items-center justify-center"
                    style={{ backgroundColor: tile.cardBg, borderColor: typo.accentColor }}
                  >
                    <span
                      className="text-5xl"
                      style={{ fontFamily: numberFont, color: typo.accentColor }}
                    >
                      {String(day.day_number).padStart(2, '0')}
                    </span>
                    <span
                      className="mt-2 font-handwritten text-xl"
                      style={{ color: typo.accentColor }}
                    >
                      Opening...
                    </span>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Sticky Modal Header */}
            <div
              className="flex items-center justify-between px-4 sm:px-7 py-3 sm:py-4 border-b shrink-0"
              style={{ backgroundColor: tile.cardBg, borderColor: tile.borderColor }}
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm" style={{ color: typo.subtitleColor }}>
                <span className="font-medium" style={{ color: typo.accentColor }}>
                  Day {String(day.day_number).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatLongDate(day.scheduled_date)}</span>
              </div>

              <div className="flex items-center gap-1">
                {day.photo_url && !imgError && (
                  <button
                    type="button"
                    onClick={() => setFullscreen(true)}
                    aria-label="View photo in fullscreen"
                    className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors"
                    style={{ color: typo.titleColor }}
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close memory modal"
                  className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors"
                  style={{ color: typo.titleColor }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Framed Photo & Message Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-8">
              <div
                style={{
                  ...frameStyles.containerStyle,
                  boxShadow:
                    frameStyles.containerStyle.boxShadow ||
                    '0 14px 34px -16px rgba(0, 0, 0, 0.25)',
                }}
              >
                <div
                  className="relative aspect-[4/3] w-full overflow-hidden"
                  style={{
                    borderRadius: frameStyles.imageRadius,
                    backgroundColor: tile.lockedBg,
                  }}
                >
                  {(day.photo_url || day.thumbnail_url || day.variants) && !imgError ? (
                    <>
                      {!imgLoaded && (
                        <div
                          className="absolute inset-0 animate-pulse opacity-60"
                          style={{ backgroundColor: tile.lockedBg }}
                        />
                      )}
                      <ResponsivePicture
                        variants={day.variants}
                        photoUrl={day.photo_url}
                        thumbnailUrl={day.thumbnail_url}
                        context="modal"
                        alt={day.photo_title || `Day ${day.day_number} photograph`}
                        className="block w-full h-full"
                        imgClassName={`w-full h-full object-cover cursor-zoom-in transition-opacity duration-300 ${
                          imgLoaded ? 'opacity-100' : 'opacity-0'
                        }`}
                        onLoad={() => setImgLoaded(true)}
                        onError={() => setImgError(true)}
                        onClick={() => setFullscreen(true)}
                      />
                    </>
                  ) : (
                    <div
                      className="w-full h-full flex flex-col items-center justify-center p-6 text-center"
                      style={{ color: typo.subtitleColor }}
                    >
                      <ImageIcon className="w-8 h-8 mb-2" style={{ color: typo.accentColor }} />
                      <p className="text-sm">Photograph unavailable</p>
                    </div>
                  )}
                </div>

                {/* Handwritten Footnote */}
                <div className="mt-3.5 sm:mt-5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-0.5 sm:gap-2 px-1">
                  <p
                    className="font-handwritten text-2xl sm:text-3xl"
                    style={{ color: typo.titleColor }}
                  >
                    {day.photo_title || `Moment ${day.day_number}`}
                  </p>
                  <p className="font-handwritten text-lg" style={{ color: typo.accentColor }}>
                    {day.caption || (babyName ? `${babyName}'s 1st Christmas` : 'December keepsake')}
                  </p>
                </div>
              </div>

              {/* Personalized Message */}
              {day.message && (
                <div className="mt-5 sm:mt-6 text-center max-w-lg mx-auto px-1">
                  <p
                    className="text-xl sm:text-2xl italic leading-relaxed"
                    style={{ fontFamily: titleFont, color: typo.titleColor }}
                  >
                    &ldquo;{day.message}&rdquo;
                  </p>
                </div>
              )}
            </div>

            {/* Sticky Thumb-Zone Footer Navigation */}
            <div
              className="px-4 sm:px-8 py-3.5 border-t flex items-center justify-between gap-3 shrink-0 pb-safe sm:pb-4"
              style={{ backgroundColor: surfaceBg, borderColor: tile.borderColor }}
            >
              <button
                type="button"
                disabled={!prevDay}
                onClick={() => prevDay && onNavigateDay(prevDay)}
                className="min-h-[46px] px-4 py-2 text-sm font-medium flex items-center gap-1.5 border disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                style={{
                  borderRadius: buttonRadius,
                  backgroundColor: tile.cardBg,
                  borderColor: tile.borderColor,
                  color: typo.titleColor,
                }}
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{prevDay ? `Day ${prevDay.day_number}` : 'Prev'}</span>
              </button>

              <span className="text-xs tabular-nums text-center" style={{ color: typo.subtitleColor }}>
                {currentIdx >= 0 ? `${currentIdx + 1} / ${availableDays.length}` : ''}
              </span>

              <button
                type="button"
                disabled={!nextDay}
                onClick={() => nextDay && onNavigateDay(nextDay)}
                className="min-h-[46px] px-4 py-2 text-sm font-medium flex items-center gap-1.5 border disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                style={{
                  borderRadius: buttonRadius,
                  backgroundColor: tile.cardBg,
                  borderColor: tile.borderColor,
                  color: typo.titleColor,
                }}
              >
                <span>{nextDay ? `Day ${nextDay.day_number}` : 'Next'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
