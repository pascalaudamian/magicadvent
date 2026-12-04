import { Lock, Check } from 'lucide-react';
import type {
  CalendarThemeConfig,
  DecorativeAccentStyle,
  PublicCalendarDay,
} from '../types/calendar';
import { FONT_FAMILY_MAP, getRadiusPx, getShadowStyle } from '../lib/themes';
import { ResponsivePicture } from './ResponsivePicture';

interface CalendarDoorProps {
  day: PublicCalendarDay;
  isOpenedLocally: boolean;
  onSelect: (day: PublicCalendarDay) => void;
  theme?: CalendarThemeConfig;
}

function DoorMotif({
  dayNumber,
  active,
  accentStyle = 'classic',
  accentColor = '#C4A477',
  mutedColor = 'rgba(169, 139, 104, 0.45)',
}: {
  dayNumber: number;
  active: boolean;
  accentStyle?: DecorativeAccentStyle;
  accentColor?: string;
  mutedColor?: string;
}) {
  if (accentStyle === 'minimal') {
    return (
      <span
        aria-hidden="true"
        className="inline-block w-2 h-2 rounded-full"
        style={{ backgroundColor: active ? accentColor : mutedColor }}
      />
    );
  }

  const color = active ? accentColor : mutedColor;
  const variant = dayNumber % 4;

  if (accentStyle === 'celestial' || variant === 0) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" style={{ color }} aria-hidden="true">
        <path
          d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (accentStyle === 'snowflake' || variant === 2) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" style={{ color }} aria-hidden="true">
        <path
          d="M12 3V21M4.2 7.5L19.8 16.5M19.8 7.5L4.2 16.5"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (accentStyle === 'botanical') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" style={{ color }} aria-hidden="true">
        <path
          d="M12 20V6M12 10C9 7 6 7.5 6 10.5C6 13.5 9 13 12 10ZM12 14C15 11 18 11.5 18 14.5C18 17.5 15 17 12 14Z"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (accentStyle === 'playful' || variant === 3) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" style={{ color }} aria-hidden="true">
        <path
          d="M12 12C9 8.5 5 8 5 11C5 14 9 13.5 12 12ZM12 12C15 8.5 19 8 19 11C19 14 15 13.5 12 12ZM12 12L9 19M12 12L15 19"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" style={{ color }} aria-hidden="true">
      <circle cx="12" cy="14" r="6.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 7.5H14M12 3V7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[monthIdx] || 'Dec'} ${day}`;
}

export function CalendarDoor({
  day,
  isOpenedLocally,
  onSelect,
  theme,
}: CalendarDoorProps) {
  const isLockedFuture = !day.is_unlocked;
  const isToday = day.is_today;
  const isAvailable = day.is_available;

  const tile = theme?.tile_settings;
  const typography = theme?.typography_settings;
  const design = theme?.custom_design_settings;
  const isDark = Boolean(design?.isDark);

  const accentColor = typography?.accentColor || '#C4A477';
  const subtitleColor = typography?.subtitleColor || '#7B7065';
  const numberFont = FONT_FAMILY_MAP[typography?.numberFont || 'cormorant'];
  const radius = getRadiusPx(tile?.radius || 'lg');
  const borderWidth = tile?.borderWidth ?? 1;
  const cardBg = tile?.cardBg || '#FFFFFF';
  const lockedBg = tile?.lockedBg || '#EFE7DB';
  const borderColor = tile?.borderColor || '#E8DED0';
  const numberColor = tile?.numberColor || '#51483F';
  const lockedNumberColor = tile?.lockedNumberColor || '#8B7F73';
  const shadow = getShadowStyle(tile?.shadow || 'soft', isDark);

  const hasVerticalRibbon = day.day_number % 2 === 1;
  const showHairline = design?.decorativeAccents !== 'minimal';

  return (
    <button
      type="button"
      onClick={() => onSelect(day)}
      aria-disabled={isLockedFuture}
      aria-label={
        isLockedFuture
          ? `Day ${day.day_number}, opens on ${formatShortDate(day.scheduled_date)}`
          : isAvailable
          ? `Open Day ${day.day_number} memory`
          : `Day ${day.day_number}, waiting for today's surprise`
      }
      className={`group relative flex flex-col justify-between p-3 sm:p-4 min-h-[108px] sm:min-h-[148px] text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 ${
        isLockedFuture
          ? 'cursor-not-allowed opacity-85'
          : isToday && isAvailable
          ? 'today-door-glow hover:-translate-y-1 active:scale-[0.97] cursor-pointer'
          : 'hover:-translate-y-1 active:scale-[0.97] cursor-pointer'
      }`}
      style={{
        borderRadius: radius,
        backgroundColor: isLockedFuture ? lockedBg : cardBg,
        borderWidth: `${borderWidth}px`,
        borderStyle: !isLockedFuture && !isAvailable ? 'dashed' : 'solid',
        borderColor: isToday && isAvailable ? accentColor : borderColor,
        boxShadow: isLockedFuture ? 'none' : shadow,
      }}
    >
      {/* Delicate theme ribbon hairline */}
      {!isLockedFuture && showHairline && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute opacity-25 ${
            hasVerticalRibbon ? 'inset-y-0 left-1/2 w-px' : 'inset-x-0 top-1/2 h-px'
          }`}
          style={{
            background: hasVerticalRibbon
              ? `linear-gradient(to bottom, transparent, ${accentColor}, transparent)`
              : `linear-gradient(to right, transparent, ${accentColor}, transparent)`,
          }}
        />
      )}

      {/* Top row: Motif + Lock/Opened status */}
      <div className="relative z-10 flex items-center justify-between w-full">
        <DoorMotif
          dayNumber={day.day_number}
          active={!isLockedFuture}
          accentStyle={design?.decorativeAccents || 'classic'}
          accentColor={accentColor}
          mutedColor={lockedNumberColor}
        />

        {isLockedFuture ? (
          <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: lockedNumberColor }} />
        ) : isOpenedLocally && isAvailable ? (
          <span
            className="inline-flex items-center gap-1 text-[11px] font-medium"
            style={{ color: accentColor }}
          >
            <Check className="w-3 h-3" />
            <span className="hidden sm:inline">Opened</span>
          </span>
        ) : isToday ? (
          <span className="text-[11px] font-medium" style={{ color: accentColor }}>
            Today
          </span>
        ) : null}
      </div>

      {/* Center / Bottom: Oversized Editorial Number & Date */}
      <div className="relative z-10 mt-2.5 sm:mt-3 flex items-end justify-between gap-1.5 sm:gap-2">
        <div>
          <span
            className="text-[1.75rem] sm:text-4xl font-medium leading-none tabular-nums transition-colors"
            style={{
              fontFamily: numberFont,
              color: isLockedFuture ? lockedNumberColor : numberColor,
            }}
          >
            {String(day.day_number).padStart(2, '0')}
          </span>
          <p className="mt-1 text-[11px] whitespace-nowrap" style={{ color: subtitleColor }}>
            {formatShortDate(day.scheduled_date)}
          </p>
        </div>

        {/* Tiny thumbnail peek if opened previously and thumbnail exists */}
        {!isLockedFuture && isAvailable && isOpenedLocally && (day.thumbnail_url || day.variants) && (
          <div
            className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg overflow-hidden border shrink-0"
            style={{ borderColor, backgroundColor: lockedBg }}
          >
            <ResponsivePicture
              variants={day.variants}
              photoUrl={day.photo_url}
              thumbnailUrl={day.thumbnail_url}
              context="door"
              loading="lazy"
              alt=""
              className="block w-full h-full"
              imgClassName="w-full h-full object-cover"
            />
          </div>
        )}
      </div>
    </button>
  );
}
