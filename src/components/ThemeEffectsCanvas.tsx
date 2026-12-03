import { useEffect, useRef } from 'react';
import type { BackgroundEffectsSettings } from '../types/calendar';

interface Particle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  opacity: number;
  phase: number;
  kind: 'snow' | 'star' | 'bokeh' | 'sparkle';
}

interface ThemeEffectsCanvasProps {
  effects?: BackgroundEffectsSettings;
  accentColor?: string;
  isDark?: boolean;
  contained?: boolean;
}

export function ThemeEffectsCanvas({
  effects,
  accentColor = '#C4A477',
  isDark = false,
  contained = false,
}: ThemeEffectsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const enabled = Boolean(
    effects?.enabled &&
      (effects.snow || effects.stars || effects.bokeh || effects.particles)
  );

  useEffect(() => {
    if (!enabled) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const measureSize = () => {
      if (contained && canvas.parentElement) {
        return {
          w: Math.max(100, canvas.parentElement.clientWidth),
          h: Math.max(100, canvas.parentElement.clientHeight),
        };
      }
      return { w: window.innerWidth, h: window.innerHeight };
    };

    let animId = 0;
    let { w: width, h: height } = measureSize();
    canvas.width = width;
    canvas.height = height;

    const intensityScale =
      effects?.intensity === 'festive' ? 1.55 : effects?.intensity === 'medium' ? 1.15 : 0.75;
    const baseFactor = (contained ? 0.45 : width < 640 ? 0.58 : 1) * intensityScale;

    const particles: Particle[] = [];

    if (effects?.snow) {
      const count = Math.round(36 * baseFactor);
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius: 1.2 + Math.random() * 2.2,
          speedY: 0.32 + Math.random() * 0.55,
          speedX: -0.2 + Math.random() * 0.4,
          opacity: 0.3 + Math.random() * 0.45,
          phase: Math.random() * Math.PI * 2,
          kind: 'snow',
        });
      }
    }

    if (effects?.stars) {
      const count = Math.round(28 * baseFactor);
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius: 1 + Math.random() * 1.8,
          speedY: 0,
          speedX: 0,
          opacity: 0.35 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
          kind: 'star',
        });
      }
    }

    if (effects?.bokeh) {
      const count = Math.round(14 * baseFactor);
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius: 10 + Math.random() * 22,
          speedY: -0.08 - Math.random() * 0.14,
          speedX: -0.08 + Math.random() * 0.16,
          opacity: 0.08 + Math.random() * 0.12,
          phase: Math.random() * Math.PI * 2,
          kind: 'bokeh',
        });
      }
    }

    if (effects?.particles) {
      const count = Math.round(22 * baseFactor);
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius: 1.4 + Math.random() * 2,
          speedY: -0.22 - Math.random() * 0.25,
          speedX: -0.18 + Math.random() * 0.36,
          opacity: 0.28 + Math.random() * 0.42,
          phase: Math.random() * Math.PI * 2,
          kind: 'sparkle',
        });
      }
    }

    const handleResize = () => {
      const next = measureSize();
      width = canvas.width = next.w;
      height = canvas.height = next.h;
    };
    window.addEventListener('resize', handleResize);

    let tick = 0;
    const render = () => {
      tick += 0.02;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.x += p.speedX;
        p.y += p.speedY;
        if (p.y > height + 24) {
          p.y = -12;
          p.x = Math.random() * width;
        }
        if (p.y < -28) {
          p.y = height + 20;
          p.x = Math.random() * width;
        }
        if (p.x > width + 24) p.x = -20;
        if (p.x < -24) p.x = width + 20;

        if (p.kind === 'snow') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fillStyle = isDark
            ? `rgba(245, 239, 226, ${p.opacity * 0.72})`
            : `rgba(196, 164, 119, ${p.opacity * 0.65})`;
          ctx.fill();
        } else if (p.kind === 'star') {
          const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(tick * 1.1 + p.phase));
          ctx.save();
          ctx.globalAlpha = p.opacity * twinkle;
          ctx.fillStyle = isDark ? '#F3D999' : accentColor;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - p.radius * 2);
          ctx.lineTo(p.x + p.radius * 0.55, p.y - p.radius * 0.55);
          ctx.lineTo(p.x + p.radius * 2, p.y);
          ctx.lineTo(p.x + p.radius * 0.55, p.y + p.radius * 0.55);
          ctx.lineTo(p.x, p.y + p.radius * 2);
          ctx.lineTo(p.x - p.radius * 0.55, p.y + p.radius * 0.55);
          ctx.lineTo(p.x - p.radius * 2, p.y);
          ctx.lineTo(p.x - p.radius * 0.55, p.y - p.radius * 0.55);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'bokeh') {
          const pulse = 0.8 + 0.2 * Math.sin(tick * 0.7 + p.phase);
          ctx.save();
          ctx.globalAlpha = p.opacity * pulse;
          ctx.fillStyle = isDark ? '#E7C988' : accentColor;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          // Floating sparkle particle
          const shimmer = 0.5 + 0.5 * Math.sin(tick * 1.5 + p.phase);
          ctx.save();
          ctx.globalAlpha = p.opacity * shimmer;
          ctx.fillStyle = isDark ? '#F5EFE2' : accentColor;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
    };
  }, [
    enabled,
    effects?.snow,
    effects?.stars,
    effects?.bokeh,
    effects?.particles,
    effects?.intensity,
    accentColor,
    isDark,
    contained,
  ]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`${contained ? 'absolute' : 'fixed'} inset-0 pointer-events-none z-10`}
    />
  );
}
