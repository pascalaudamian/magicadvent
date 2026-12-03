import { useEffect, useState } from 'react';
import type { CalendarThemeConfig } from '../types/calendar';
import { FONT_FAMILY_MAP, getRadiusPx } from '../lib/themes';

interface CountdownTimerProps {
  year: number;
  timezone: string;
  theme?: CalendarThemeConfig;
}

interface TimeRemaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isChristmasOrPast: boolean;
}

function getZoneTimeParts(timezone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'Europe/Bucharest',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  }).formatToParts(new Date());

  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  return {
    year: map.year || 2026,
    month: map.month || 12,
    day: map.day || 1,
    hour: (map.hour || 0) % 24,
    minute: map.minute || 0,
    second: map.second || 0,
  };
}

function computeCountdown(targetYear: number, timezone: string): TimeRemaining {
  const nowParts = getZoneTimeParts(timezone);
  const nowPseudoUtc = Date.UTC(
    nowParts.year,
    nowParts.month - 1,
    nowParts.day,
    nowParts.hour,
    nowParts.minute,
    nowParts.second
  );
  const christmasPseudoUtc = Date.UTC(targetYear, 11, 25, 0, 0, 0);
  const diffMs = christmasPseudoUtc - nowPseudoUtc;

  if (diffMs <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, isChristmasOrPast: true };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return { days, hours, minutes, seconds, isChristmasOrPast: false };
}

export function CountdownTimer({ year, timezone, theme }: CountdownTimerProps) {
  const [remaining, setRemaining] = useState<TimeRemaining>(() =>
    computeCountdown(year, timezone)
  );

  useEffect(() => {
    setRemaining(computeCountdown(year, timezone));
    const timer = window.setInterval(() => {
      setRemaining(computeCountdown(year, timezone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [year, timezone]);

  const cardBg = theme?.tile_settings?.cardBg || '#FFFFFF';
  const borderColor = theme?.tile_settings?.borderColor || '#E8DED0';
  const titleColor = theme?.typography_settings?.titleColor || '#51483F';
  const subtitleColor = theme?.typography_settings?.subtitleColor || '#7B7065';
  const accentColor = theme?.typography_settings?.accentColor || '#A98B68';
  const numberFont = FONT_FAMILY_MAP[theme?.typography_settings?.numberFont || 'cormorant'];
  const radius = getRadiusPx(theme?.tile_settings?.radius || 'md');

  if (remaining.isChristmasOrPast) {
    return (
      <div
        className="inline-flex items-center gap-3 py-3 px-5 border"
        style={{ backgroundColor: cardBg, borderColor, color: titleColor, borderRadius: radius }}
      >
        <span className="font-handwritten text-2xl" style={{ color: accentColor }}>
          Merry Christmas
        </span>
        <span className="text-xs" style={{ color: subtitleColor }}>
          · {year}
        </span>
      </div>
    );
  }

  const units = [
    { label: 'Days', value: remaining.days },
    { label: 'Hours', value: remaining.hours },
    { label: 'Minutes', value: remaining.minutes },
    { label: 'Seconds', value: remaining.seconds },
  ];

  return (
    <div aria-label="Countdown to Christmas">
      <p className="text-xs tracking-wide mb-2.5" style={{ color: subtitleColor }}>
        Countdown to Christmas Day · {timezone.replace('_', ' ')}
      </p>
      <div className="grid grid-cols-4 gap-2.5 sm:gap-3 max-w-sm">
        {units.map((u) => (
          <div
            key={u.label}
            className="border py-2.5 px-2 text-center shadow-[0_2px_10px_-6px_rgba(0,0,0,0.12)]"
            style={{
              backgroundColor: cardBg,
              borderColor,
              borderRadius: radius,
            }}
          >
            <div
              className="text-2xl sm:text-3xl font-medium tabular-nums leading-none"
              style={{ fontFamily: numberFont, color: titleColor }}
            >
              {String(u.value).padStart(2, '0')}
            </div>
            <div className="mt-1 text-[11px]" style={{ color: subtitleColor }}>
              {u.label}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
