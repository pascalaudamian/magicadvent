import type { ImageVariantTier, SignedImageVariantUrls, SignedImageVariantsMap } from '../types/calendar';

export type ImageDisplayContext = 'door' | 'grid' | 'modal' | 'fullscreen';

export interface ViewportMetrics {
  width: number;
  height: number;
  dpr: number;
  effectiveType?: string;
  saveData?: boolean;
}

export interface OptimalImageSelection {
  deviceType: 'mobile' | 'tablet' | 'desktop';
  selectedTier: ImageVariantTier | 'legacy';
  targetPhysicalWidth: number;
  sizes: string;
  avifSrcSet: string;
  webpSrcSet: string;
  fallbackSrcSet: string;
  primarySrc: string;
  placeholderSrc: string | null;
}

const ORDERED_TIERS: Array<{ tier: ImageVariantTier; nominalWidth: number }> = [
  { tier: 'thumb_320', nominalWidth: 320 },
  { tier: 'small_640', nominalWidth: 640 },
  { tier: 'mobile_1080', nominalWidth: 1080 },
  { tier: 'tablet_1440', nominalWidth: 1440 },
  { tier: 'desktop_1920', nominalWidth: 1920 },
];

export function getViewportMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800, dpr: 1 };
  }
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  };
  return {
    width: window.innerWidth || document.documentElement.clientWidth || 390,
    height: window.innerHeight || document.documentElement.clientHeight || 844,
    dpr: Math.min(3, Math.max(1, window.devicePixelRatio || 1)),
    effectiveType: nav.connection?.effectiveType,
    saveData: Boolean(nav.connection?.saveData),
  };
}

export function classifyDevice(viewportWidth: number): 'mobile' | 'tablet' | 'desktop' {
  if (viewportWidth < 640) return 'mobile';
  if (viewportWidth < 1100) return 'tablet';
  return 'desktop';
}

function isSlowNetwork(metrics: ViewportMetrics): boolean {
  if (metrics.saveData) return true;
  return (
    metrics.effectiveType === 'slow-2g' ||
    metrics.effectiveType === '2g' ||
    metrics.effectiveType === '3g'
  );
}

function chooseCeilingTier(
  context: ImageDisplayContext,
  metrics: ViewportMetrics
): { ceilingTier: ImageVariantTier; targetPhysicalWidth: number; sizes: string } {
  const device = classifyDevice(metrics.width);
  const slow = isSlowNetwork(metrics);

  if (context === 'door') {
    return {
      ceilingTier: 'thumb_320',
      targetPhysicalWidth: Math.round(40 * metrics.dpr),
      sizes: '44px',
    };
  }

  if (context === 'grid') {
    const cssWidth = device === 'mobile' ? metrics.width * 0.92 : device === 'tablet' ? metrics.width * 0.45 : 380;
    const physical = Math.round(cssWidth * Math.min(metrics.dpr, 2));
    const ceiling: ImageVariantTier = slow
      ? 'thumb_320'
      : physical <= 400
      ? 'thumb_320'
      : 'small_640';
    return {
      ceilingTier: ceiling,
      targetPhysicalWidth: physical,
      sizes: '(max-width: 639px) 92vw, (max-width: 1099px) 46vw, 380px',
    };
  }

  if (context === 'fullscreen') {
    const physical = Math.round(metrics.width * Math.min(metrics.dpr, 2.5));
    if (slow) {
      return {
        ceilingTier: device === 'mobile' ? 'small_640' : 'mobile_1080',
        targetPhysicalWidth: physical,
        sizes: '96vw',
      };
    }
    if (device === 'mobile') {
      const ceiling: ImageVariantTier = physical > 1250 ? 'tablet_1440' : 'mobile_1080';
      return { ceilingTier: ceiling, targetPhysicalWidth: physical, sizes: '96vw' };
    }
    if (device === 'tablet') {
      const ceiling: ImageVariantTier = physical > 1650 ? 'desktop_1920' : 'tablet_1440';
      return { ceilingTier: ceiling, targetPhysicalWidth: physical, sizes: '96vw' };
    }
    return {
      ceilingTier: 'desktop_1920',
      targetPhysicalWidth: physical,
      sizes: '96vw',
    };
  }

  // Standard modal viewer
  if (device === 'mobile') {
    const containerCss = Math.max(280, metrics.width - 32);
    const physical = Math.round(containerCss * metrics.dpr);
    if (slow) {
      return {
        ceilingTier: 'small_640',
        targetPhysicalWidth: physical,
        sizes: 'calc(100vw - 32px)',
      };
    }
    const ceiling: ImageVariantTier =
      physical <= 500 ? 'small_640' : physical > 1250 ? 'tablet_1440' : 'mobile_1080';
    return {
      ceilingTier: ceiling,
      targetPhysicalWidth: physical,
      sizes: 'calc(100vw - 32px)',
    };
  }

  if (device === 'tablet') {
    const containerCss = Math.min(720, metrics.width - 48);
    const physical = Math.round(containerCss * Math.min(metrics.dpr, 2));
    const ceiling: ImageVariantTier = slow
      ? 'mobile_1080'
      : physical > 1520
      ? 'desktop_1920'
      : 'tablet_1440';
    return {
      ceilingTier: ceiling,
      targetPhysicalWidth: physical,
      sizes: 'min(92vw, 720px)',
    };
  }

  // Desktop modal
  const containerCss = Math.min(768, metrics.width - 64);
  const physical = Math.round(containerCss * Math.min(metrics.dpr, 2));
  const ceiling: ImageVariantTier = slow
    ? 'mobile_1080'
    : physical <= 1100
    ? 'mobile_1080'
    : physical <= 1500
    ? 'tablet_1440'
    : 'desktop_1920';
  return {
    ceilingTier: ceiling,
    targetPhysicalWidth: physical,
    sizes: '768px',
  };
}

export function selectOptimalImageConfig(input: {
  variants?: SignedImageVariantsMap | null;
  photoUrl?: string | null;
  thumbnailUrl?: string | null;
  context: ImageDisplayContext;
  metrics?: ViewportMetrics;
}): OptimalImageSelection {
  const metrics = input.metrics || getViewportMetrics();
  const deviceType = classifyDevice(metrics.width);
  const { ceilingTier, targetPhysicalWidth, sizes } = chooseCeilingTier(input.context, metrics);

  const placeholderSrc =
    input.variants?.thumb_320?.webp_url ||
    input.variants?.thumb_320?.fallback_url ||
    input.thumbnailUrl ||
    null;

  if (!input.variants || Object.keys(input.variants).length === 0) {
    const legacySrc =
      input.context === 'door'
        ? input.thumbnailUrl || input.photoUrl || ''
        : input.context === 'grid'
        ? input.thumbnailUrl || input.photoUrl || ''
        : input.photoUrl || input.thumbnailUrl || '';
    return {
      deviceType,
      selectedTier: 'legacy',
      targetPhysicalWidth,
      sizes,
      avifSrcSet: '',
      webpSrcSet: '',
      fallbackSrcSet: '',
      primarySrc: legacySrc,
      placeholderSrc,
    };
  }

  const ceilingIdx = ORDERED_TIERS.findIndex((t) => t.tier === ceilingTier);
  const allowedEntries: Array<{ tier: ImageVariantTier; data: SignedImageVariantUrls }> = [];
  for (let i = 0; i <= ceilingIdx; i++) {
    const t = ORDERED_TIERS[i].tier;
    const entry = input.variants[t];
    if (entry && entry.fallback_url) {
      allowedEntries.push({ tier: t, data: entry });
    }
  }

  // If no variant exists <= ceilingTier (e.g. a very small legacy record), pick smallest available
  if (allowedEntries.length === 0) {
    for (const spec of ORDERED_TIERS) {
      const entry = input.variants[spec.tier];
      if (entry && entry.fallback_url) {
        allowedEntries.push({ tier: spec.tier, data: entry });
        break;
      }
    }
  }

  if (allowedEntries.length === 0) {
    return {
      deviceType,
      selectedTier: 'legacy',
      targetPhysicalWidth,
      sizes,
      avifSrcSet: '',
      webpSrcSet: '',
      fallbackSrcSet: '',
      primarySrc: input.photoUrl || input.thumbnailUrl || '',
      placeholderSrc,
    };
  }

  const chosen = allowedEntries[allowedEntries.length - 1];
  const avifSrcSet = allowedEntries
    .filter((e) => Boolean(e.data.avif_url))
    .map((e) => `${e.data.avif_url} ${e.data.width}w`)
    .join(', ');
  const webpSrcSet = allowedEntries
    .filter((e) => Boolean(e.data.webp_url))
    .map((e) => `${e.data.webp_url} ${e.data.width}w`)
    .join(', ');
  const fallbackSrcSet = allowedEntries
    .map((e) => `${e.data.fallback_url} ${e.data.width}w`)
    .join(', ');

  return {
    deviceType,
    selectedTier: chosen.tier,
    targetPhysicalWidth,
    sizes,
    avifSrcSet,
    webpSrcSet,
    fallbackSrcSet,
    primarySrc: chosen.data.fallback_url,
    placeholderSrc,
  };
}

export function getBestDirectVariantUrl(
  variants: SignedImageVariantsMap | null | undefined,
  tier: ImageVariantTier | 'legacy',
  fallback: string
): string {
  if (!variants || tier === 'legacy') return fallback;
  const v = variants[tier];
  if (!v) return fallback;
  return v.webp_url || v.fallback_url || fallback;
}

const preloadedUrls = new Set<string>();

export function preloadImageCandidate(
  variants: SignedImageVariantsMap | null | undefined,
  photoUrl: string | null | undefined,
  thumbnailUrl: string | null | undefined,
  context: ImageDisplayContext = 'modal'
): void {
  if (typeof window === 'undefined') return;
  const selection = selectOptimalImageConfig({
    variants,
    photoUrl,
    thumbnailUrl,
    context,
  });
  const target = getBestDirectVariantUrl(
    variants,
    selection.selectedTier,
    selection.primarySrc
  );
  if (!target || preloadedUrls.has(target)) return;
  preloadedUrls.add(target);
  if (preloadedUrls.size > 48) {
    const first = preloadedUrls.values().next().value;
    if (first) preloadedUrls.delete(first);
  }
  const img = new Image();
  img.decoding = 'async';
  img.src = target;
}
