import { useState } from 'react';
import { ArrowDown, Sparkles } from 'lucide-react';
import type { CalendarThemeConfig } from '../types/calendar';
import {
  FONT_FAMILY_MAP,
  getButtonRadiusPx,
  getHeroTitleClass,
  getShadowStyle,
  isHexLight,
} from '../lib/themes';
import { CountdownTimer } from './CountdownTimer';

const HERO_IMAGE = '/src/assets/images/hero_christmas_keepsake_1796115383770.jpg';

interface HeroSectionProps {
  babyName: string;
  calendarYear: number;
  heroTitle: string;
  heroSubtitle: string;
  timezone: string;
  countdownVisible: boolean;
  todayAvailableNumber: number | null;
  onOpenToday: () => void;
  onExploreCalendar: () => void;
  theme?: CalendarThemeConfig;
}

export function HeroSection({
  babyName,
  calendarYear,
  heroTitle,
  heroSubtitle,
  timezone,
  countdownVisible,
  todayAvailableNumber,
  onOpenToday,
  onExploreCalendar,
  theme,
}: HeroSectionProps) {
  const [imgError, setImgError] = useState(false);

  const typography = theme?.typography_settings;
  const tile = theme?.tile_settings;
  const isDark = Boolean(theme?.custom_design_settings?.isDark);
  const titleFont = FONT_FAMILY_MAP[typography?.titleFont || 'cormorant'];
  const titleSizeClass = getHeroTitleClass(typography?.titleSize || 'lg');
  const titleColor = typography?.titleColor || '#51483F';
  const subtitleColor = typography?.subtitleColor || '#7B7065';
  const accentColor = typography?.accentColor || '#C4A477';
  const borderColor = tile?.borderColor || '#E8DED0';
  const cardBg = tile?.cardBg || '#FFFFFF';
  const buttonStyle = tile?.buttonStyle || 'rounded';
  const buttonRadius = getButtonRadiusPx(buttonStyle);
  const buttonText =
    buttonStyle === 'outline'
      ? accentColor
      : isHexLight(accentColor)
      ? '#1B1714'
      : '#FFFFFF';

  const buttonInlineStyle =
    buttonStyle === 'outline'
      ? {
          borderRadius: buttonRadius,
          backgroundColor: 'transparent',
          border: `1.5px solid ${accentColor}`,
          color: buttonText,
        }
      : {
          borderRadius: buttonRadius,
          backgroundColor: accentColor,
          border: `1px solid ${accentColor}`,
          color: buttonText,
        };

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-10 sm:pt-12 sm:pb-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-12 items-stretch">
        {/* Left Column: Editorial Hierarchy */}
        <div className="lg:col-span-6 flex flex-col justify-center">
          <div
            className="flex items-center gap-2 text-xs sm:text-sm font-medium tracking-wide"
            style={{ color: accentColor }}
          >
            <span>Baby&apos;s First Christmas</span>
            <span aria-hidden="true">·</span>
            <span>December {calendarYear}</span>
          </div>

          {babyName.trim() && (
            <p
              className="mt-1.5 font-handwritten text-2xl sm:text-3xl"
              style={{ color: accentColor }}
            >
              For {babyName.trim()}
            </p>
          )}

          <h1
            className={`mt-2.5 ${titleSizeClass} font-medium leading-[1.08] tracking-tight`}
            style={{
              fontFamily: titleFont,
              color: titleColor,
              textWrap: 'balance',
            }}
          >
            {heroTitle || 'A Little Surprise Every Day'}
          </h1>

          <p
            className="mt-3 sm:mt-4 text-sm sm:text-lg leading-relaxed max-w-xl"
            style={{ color: subtitleColor }}
          >
            {heroSubtitle || '24 days. 24 little memories. One beautiful story.'}
          </p>

          {countdownVisible && (
            <div className="mt-5 sm:mt-7">
              <CountdownTimer year={calendarYear} timezone={timezone} theme={theme} />
            </div>
          )}

          <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
            {todayAvailableNumber ? (
              <button
                type="button"
                onClick={onOpenToday}
                className="w-full sm:w-auto min-h-[48px] px-6 py-3 active:scale-[0.99] text-sm font-medium transition-all shadow-sm flex items-center justify-center gap-2.5 whitespace-nowrap"
                style={buttonInlineStyle}
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Open Day {todayAvailableNumber}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onExploreCalendar}
                className="w-full sm:w-auto min-h-[48px] px-6 py-3 active:scale-[0.99] text-sm font-medium transition-all shadow-sm flex items-center justify-center gap-2.5 whitespace-nowrap"
                style={buttonInlineStyle}
              >
                <span>Explore the 24 Doors</span>
                <ArrowDown className="w-4 h-4 shrink-0" />
              </button>
            )}
          </div>
        </div>

        {/* Right Column: Editorial Keepsake Image */}
        <div className="lg:col-span-6 flex">
          <div
            className="relative w-full rounded-2xl sm:rounded-3xl overflow-hidden border aspect-[16/11] sm:aspect-[4/3] lg:aspect-auto lg:min-h-[380px] lg:h-full"
            style={{
              backgroundColor: cardBg,
              borderColor,
              boxShadow: getShadowStyle(tile?.shadow || 'elevated', isDark),
            }}
          >
            {!imgError ? (
              <img
                src={HERO_IMAGE}
                alt="Baby's first Christmas cashmere blanket, heirloom wooden rocking horse, and champagne glass ornament"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div
                className="w-full h-full flex flex-col items-center justify-center p-8 text-center"
                style={{ backgroundColor: cardBg }}
              >
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 48 48"
                  fill="none"
                  aria-hidden="true"
                  className="mb-3"
                  style={{ color: accentColor }}
                >
                  <path
                    d="M24 4L27.5 18.5L42 22L27.5 25.5L24 40L20.5 25.5L6 22L20.5 18.5L24 4Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
                <p className="text-2xl" style={{ fontFamily: titleFont, color: titleColor }}>
                  Baby&apos;s First Christmas
                </p>
                <p className="mt-1 text-sm" style={{ color: subtitleColor }}>
                  A keepsake advent calendar for December {calendarYear}
                </p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 via-black/25 to-transparent p-4 sm:p-6">
              <p className="font-handwritten text-xl sm:text-2xl text-white/95">
                Twenty-four mornings wrapped in love
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
