import type { CalendarThemeConfig, PublicCalendarDay } from '../types/calendar';
import { FONT_FAMILY_MAP, getRadiusPx } from '../lib/themes';
import { CalendarDoor } from './CalendarDoor';

interface AdventCalendarProps {
  days: PublicCalendarDay[];
  openedDayNumbers: number[];
  loading: boolean;
  onSelectDay: (day: PublicCalendarDay) => void;
  theme?: CalendarThemeConfig;
}

export function AdventCalendar({
  days,
  openedDayNumbers,
  loading,
  onSelectDay,
  theme,
}: AdventCalendarProps) {
  const titleFont = FONT_FAMILY_MAP[theme?.typography_settings?.titleFont || 'cormorant'];
  const titleColor = theme?.typography_settings?.titleColor || '#51483F';
  const subtitleColor = theme?.typography_settings?.subtitleColor || '#7B7065';
  const borderColor = theme?.tile_settings?.borderColor || '#E8DED0';
  const lockedBg = theme?.tile_settings?.lockedBg || '#E8DED0';
  const radius = getRadiusPx(theme?.tile_settings?.radius || 'lg');

  return (
    <section id="advent-grid" className="max-w-6xl mx-auto px-4 sm:px-6 pb-16 sm:pb-24">
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-6 border-b"
        style={{ borderColor }}
      >
        <div>
          <h2
            className="text-3xl sm:text-4xl font-medium"
            style={{ fontFamily: titleFont, color: titleColor }}
          >
            The 24 Doors of December
          </h2>
          <p className="mt-1 text-sm" style={{ color: subtitleColor }}>
            Tap today&apos;s illuminated door or revisit any unlocked memory.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs" style={{ color: subtitleColor }}>
          <span>{days.filter((d) => d.is_available).length} unlocked</span>
          <span aria-hidden="true">·</span>
          <span>{days.length || 24} total doors</span>
        </div>
      </div>

      {loading ? (
        <div className="mt-6 sm:mt-8 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4 lg:gap-5">
          {Array.from({ length: 24 }, (_, idx) => (
            <div
              key={idx}
              className="min-h-[108px] sm:min-h-[148px] animate-pulse opacity-60"
              style={{ backgroundColor: lockedBg, borderRadius: radius }}
            />
          ))}
        </div>
      ) : (
        <div className="mt-6 sm:mt-8 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4 lg:gap-5">
          {days.map((day) => (
            <CalendarDoor
              key={day.day_number}
              day={day}
              isOpenedLocally={openedDayNumbers.includes(day.day_number)}
              onSelect={onSelectDay}
              theme={theme}
            />
          ))}
        </div>
      )}
    </section>
  );
}
