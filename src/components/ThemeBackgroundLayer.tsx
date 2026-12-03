import { useEffect, useState } from 'react';
import type { CalendarThemeConfig } from '../types/calendar';
import { BACKGROUND_PRESETS, getPatternDataUri } from '../lib/themes';

interface ThemeBackgroundLayerProps {
  theme?: CalendarThemeConfig;
  contained?: boolean;
  forceViewport?: 'auto' | 'desktop' | 'mobile';
}

export function ThemeBackgroundLayer({
  theme,
  contained = false,
  forceViewport = 'auto',
}: ThemeBackgroundLayerProps) {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [webpFailed, setWebpFailed] = useState(false);

  useEffect(() => {
    if (forceViewport !== 'auto') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [forceViewport]);

  const effectiveMobile =
    forceViewport === 'mobile'
      ? true
      : forceViewport === 'desktop'
      ? false
      : isMobileViewport;

  const baseColor = theme?.background_color || '#FAF8F3';
  const bgType = theme?.background_type || 'theme';
  const position = theme?.background_position || {
    size: 'cover',
    alignment: 'center center',
    repeat: 'no-repeat',
    blur: 0,
    brightness: 100,
    contrast: 100,
  };
  const overlay = theme?.background_overlay || { color: '#000000', opacity: 0 };
  const effects = theme?.background_effects;
  const accentColor = theme?.typography_settings?.accentColor || '#C4A477';
  const isDark = Boolean(theme?.custom_design_settings?.isDark);

  // Determine active media URLs safely (mobile uses custom mobile upload OR <= 960px mobile variant)
  const desktopPrimary = theme?.background_image_url || null;
  const desktopFallback = theme?.background_fallback_url || null;
  const desktopMobileVariant = theme?.background_mobile_variant_url || null;
  const dedicatedMobile =
    !theme?.use_same_background_on_mobile && theme?.mobile_background_image_url
      ? theme.mobile_background_image_url
      : null;
  const dedicatedMobileFallback =
    !theme?.use_same_background_on_mobile && theme?.mobile_background_fallback_url
      ? theme.mobile_background_fallback_url
      : null;

  let activeImageUrl: string | null = null;
  if (bgType === 'image') {
    if (effectiveMobile) {
      if (dedicatedMobile) {
        activeImageUrl = webpFailed && dedicatedMobileFallback ? dedicatedMobileFallback : dedicatedMobile;
      } else if (desktopMobileVariant) {
        activeImageUrl = webpFailed && desktopFallback ? desktopFallback : desktopMobileVariant;
      } else {
        activeImageUrl = webpFailed && desktopFallback ? desktopFallback : desktopPrimary;
      }
    } else {
      activeImageUrl = webpFailed && desktopFallback ? desktopFallback : desktopPrimary;
    }
  }

  // Reset webp fallback tracker when URL changes
  useEffect(() => {
    setWebpFailed(false);
  }, [desktopPrimary, dedicatedMobile, effectiveMobile]);

  // Preset background CSS
  const presetOption =
    (theme?.background_preset_id
      ? BACKGROUND_PRESETS.find((p) => p.id === theme.background_preset_id)
      : undefined) || BACKGROUND_PRESETS[0];

  let backgroundImageCss: string | undefined;
  if (bgType === 'gradient') {
    const colors =
      theme?.gradient_settings?.colors && theme.gradient_settings.colors.length >= 2
        ? theme.gradient_settings.colors
        : ['#FAF8F3', '#EFE7DB'];
    const angle = Number(theme?.gradient_settings?.angle ?? 145);
    backgroundImageCss = `linear-gradient(${angle}deg, ${colors.join(', ')})`;
  } else if (bgType === 'preset' || bgType === 'theme') {
    backgroundImageCss = presetOption?.backgroundCss;
  }

  // Pattern selection
  const activePattern =
    effects?.pattern && effects.pattern !== 'none'
      ? effects.pattern
      : bgType === 'preset' || bgType === 'theme'
      ? presetOption?.pattern || 'none'
      : 'none';

  const patternOpacity =
    effects?.pattern && effects.pattern !== 'none'
      ? (effects.patternOpacity ?? 12) / 100
      : bgType === 'preset' || bgType === 'theme'
      ? (presetOption?.patternOpacity ?? 10) / 100
      : 0;

  const patternDataUri =
    activePattern && activePattern !== 'none'
      ? getPatternDataUri(activePattern, isDark ? '#E7C988' : accentColor)
      : null;

  const filterString = `blur(${position.blur || 0}px) brightness(${position.brightness ?? 100}%) contrast(${position.contrast ?? 100}%)`;
  const blurScale = position.blur > 0 ? 1.06 : 1;

  const positionClass = contained ? 'absolute inset-0' : 'fixed inset-0';

  return (
    <div
      aria-hidden="true"
      className={`${positionClass} pointer-events-none overflow-hidden select-none z-0`}
      style={{ backgroundColor: baseColor }}
    >
      {/* Hidden preloader to trigger JPEG fallback seamlessly if WebP fails on ancient browsers */}
      {activeImageUrl && (desktopFallback || dedicatedMobileFallback) && !webpFailed && (
        <img
          src={activeImageUrl}
          alt=""
          onError={() => setWebpFailed(true)}
          className="hidden"
        />
      )}

      {/* Main Background Surface (Image / Gradient / Preset / Solid) */}
      {bgType === 'image' && activeImageUrl ? (
        <div
          className="absolute inset-0 transition-all duration-300"
          style={{
            backgroundImage: `url("${activeImageUrl}")`,
            backgroundSize: position.size || 'cover',
            backgroundPosition: position.alignment || 'center center',
            backgroundRepeat: position.repeat || 'no-repeat',
            filter: filterString,
            transform: blurScale > 1 ? `scale(${blurScale})` : undefined,
          }}
        />
      ) : backgroundImageCss ? (
        <div
          className="absolute inset-0 transition-all duration-300"
          style={{
            backgroundImage: backgroundImageCss,
            filter:
              position.brightness !== 100 || position.contrast !== 100 || position.blur > 0
                ? filterString
                : undefined,
          }}
        />
      ) : null}

      {/* Optional Subtle SVG Pattern Overlay */}
      {patternDataUri && patternOpacity > 0 && (
        <div
          className="absolute inset-0 transition-opacity duration-300"
          style={{
            backgroundImage: patternDataUri,
            backgroundRepeat: 'repeat',
            opacity: patternOpacity,
          }}
        />
      )}

      {/* Optional User-Controlled Color Tint / Scrim Overlay */}
      {overlay.opacity > 0 && (
        <div
          className="absolute inset-0 transition-all duration-200"
          style={{
            backgroundColor: overlay.color || '#000000',
            opacity: Math.max(0, Math.min(0.85, overlay.opacity / 100)),
          }}
        />
      )}
    </div>
  );
}
