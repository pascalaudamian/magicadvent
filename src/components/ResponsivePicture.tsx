import React, { useEffect, useMemo, useState } from 'react';
import type { SignedImageVariantsMap } from '../types/calendar';
import {
  getViewportMetrics,
  selectOptimalImageConfig,
  type ImageDisplayContext,
  type ViewportMetrics,
} from '../lib/responsiveImage';

interface ResponsivePictureProps {
  variants?: SignedImageVariantsMap | null;
  photoUrl?: string | null;
  thumbnailUrl?: string | null;
  context: ImageDisplayContext;
  alt: string;
  className?: string;
  imgClassName?: string;
  loading?: 'eager' | 'lazy';
  decoding?: 'async' | 'sync' | 'auto';
  onLoad?: () => void;
  onError?: () => void;
  onClick?: (e: React.MouseEvent) => void;
}

export function useViewportMetrics(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => getViewportMetrics());

  useEffect(() => {
    let timer: number | null = null;
    const handleResize = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setMetrics(getViewportMetrics());
      }, 150);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  return metrics;
}

export function ResponsivePicture({
  variants,
  photoUrl,
  thumbnailUrl,
  context,
  alt,
  className = '',
  imgClassName = '',
  loading = 'eager',
  decoding = 'async',
  onLoad,
  onError,
  onClick,
}: ResponsivePictureProps) {
  const metrics = useViewportMetrics();

  const selection = useMemo(
    () =>
      selectOptimalImageConfig({
        variants,
        photoUrl,
        thumbnailUrl,
        context,
        metrics,
      }),
    [variants, photoUrl, thumbnailUrl, context, metrics]
  );

  if (!selection.primarySrc) return null;

  return (
    <picture className={className}>
      {selection.avifSrcSet && (
        <source
          type="image/avif"
          srcSet={selection.avifSrcSet}
          sizes={selection.sizes}
        />
      )}
      {selection.webpSrcSet && (
        <source
          type="image/webp"
          srcSet={selection.webpSrcSet}
          sizes={selection.sizes}
        />
      )}
      <img
        src={selection.primarySrc}
        srcSet={selection.fallbackSrcSet || undefined}
        sizes={selection.fallbackSrcSet ? selection.sizes : undefined}
        alt={alt}
        loading={loading}
        decoding={decoding}
        referrerPolicy="no-referrer"
        onLoad={onLoad}
        onError={onError}
        onClick={onClick}
        className={imgClassName}
      />
    </picture>
  );
}
