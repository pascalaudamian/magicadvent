import { ThemeEffectsCanvas } from './ThemeEffectsCanvas';

export function Snowfall({ enabled }: { enabled: boolean }) {
  return (
    <ThemeEffectsCanvas
      effects={{
        enabled,
        snow: enabled,
        stars: false,
        bokeh: false,
        particles: false,
        intensity: 'subtle',
        pattern: 'none',
        patternOpacity: 0,
      }}
    />
  );
}
