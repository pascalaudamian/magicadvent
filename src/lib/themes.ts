import type { CSSProperties } from 'react';
import type {
  BackgroundEffectsSettings,
  BackgroundOverlaySettings,
  BackgroundPatternId,
  BackgroundPositionSettings,
  ButtonStyleChoice,
  CalendarThemeConfig,
  CustomDesignSettings,
  FontChoice,
  GradientSettings,
  PhotoFrameStyle,
  ThemeId,
  TileSettings,
  TypographySettings,
} from '../types/calendar';

export interface ThemePresetDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  description: string;
  swatches: [string, string, string];
  isDark: boolean;
  defaults: {
    background_type: CalendarThemeConfig['background_type'];
    background_preset_id: string | null;
    background_color: string;
    gradient_settings: GradientSettings;
    background_position: BackgroundPositionSettings;
    background_overlay: BackgroundOverlaySettings;
    background_effects: BackgroundEffectsSettings;
    typography_settings: TypographySettings;
    tile_settings: TileSettings;
    custom_design_settings: CustomDesignSettings;
  };
}

export interface BackgroundPresetOption {
  id: string;
  name: string;
  description: string;
  backgroundCss: string;
  pattern: BackgroundPatternId;
  patternOpacity: number;
  isDark: boolean;
}

export const FONT_FAMILY_MAP: Record<FontChoice, string> = {
  cormorant: '"Cormorant Garamond", Georgia, serif',
  playfair: '"Playfair Display", Georgia, serif',
  fraunces: '"Fraunces", Georgia, serif',
  outfit: '"Outfit", "Plus Jakarta Sans", sans-serif',
  'dm-sans': '"DM Sans", "Plus Jakarta Sans", sans-serif',
  'plus-jakarta': '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
  lora: '"Lora", Georgia, serif',
};

export const FONT_LABELS: Record<FontChoice, string> = {
  cormorant: 'Cormorant Garamond (Luxury Serif)',
  playfair: 'Playfair Display (Classic Editorial)',
  fraunces: 'Fraunces (Soft Warm Serif)',
  outfit: 'Outfit (Clean Geometric)',
  'dm-sans': 'DM Sans (Modern Neutral)',
  'plus-jakarta': 'Plus Jakarta Sans (Crisp Sans)',
  lora: 'Lora (Storybook Serif)',
};

export const BACKGROUND_PRESETS: BackgroundPresetOption[] = [
  {
    id: 'champagne-parchment',
    name: 'Champagne Parchment',
    description: 'Soft ivory warmth with delicate golden shimmer',
    backgroundCss: 'linear-gradient(145deg, #FAF8F3 0%, #F4ECE1 55%, #EBE0D0 100%)',
    pattern: 'stars',
    patternOpacity: 8,
    isDark: false,
  },
  {
    id: 'nordic-pine-linen',
    name: 'Nordic Pine & Linen',
    description: 'Natural oat cream with woven Scandinavian texture',
    backgroundCss: 'linear-gradient(155deg, #F6F2EA 0%, #EAE3D5 100%)',
    pattern: 'linen',
    patternOpacity: 14,
    isDark: false,
  },
  {
    id: 'pastel-cloud-nursery',
    name: 'Pastel Nursery Clouds',
    description: 'Blush rose fading softly into baby sky blue',
    backgroundCss: 'linear-gradient(135deg, #FDF5F8 0%, #F8F6FC 50%, #EEF5FB 100%)',
    pattern: 'clouds',
    patternOpacity: 14,
    isDark: false,
  },
  {
    id: 'frosted-glacier',
    name: 'Frosted Glacier Mist',
    description: 'Crisp winter ice gradients with crystal sparkle',
    backgroundCss: 'linear-gradient(160deg, #F4F9FD 0%, #E5F0FA 55%, #D7E7F5 100%)',
    pattern: 'frost',
    patternOpacity: 12,
    isDark: false,
  },
  {
    id: 'midnight-evergreen',
    name: 'Midnight Evergreen Sky',
    description: 'Deep pine forest night illuminated by warm brass stars',
    backgroundCss: 'radial-gradient(circle at 20% 20%, #1C3A30 0%, #0F231C 55%, #091612 100%)',
    pattern: 'stars',
    patternOpacity: 14,
    isDark: true,
  },
  {
    id: 'peppermint-cream',
    name: 'Peppermint Sugar Cream',
    description: 'Warm gingerbread cream with playful candy accents',
    backgroundCss: 'linear-gradient(145deg, #FFF9F6 0%, #FDEEEB 55%, #F5FBF8 100%)',
    pattern: 'dots',
    patternOpacity: 12,
    isDark: false,
  },
];

const DEFAULT_BG_POSITION: BackgroundPositionSettings = {
  size: 'cover',
  alignment: 'center center',
  repeat: 'no-repeat',
  blur: 0,
  brightness: 100,
  contrast: 100,
};

export const THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'elegant-christmas',
    name: 'Elegant Christmas',
    tagline: 'Ivory, champagne & heirloom gold',
    description: 'Warm ivory paper, champagne gold borders, editorial serif typography, and gentle falling snowflakes.',
    swatches: ['#FAF8F3', '#C4A477', '#51483F'],
    isDark: false,
    defaults: {
      background_type: 'theme',
      background_preset_id: 'champagne-parchment',
      background_color: '#FAF8F3',
      gradient_settings: { angle: 145, colors: ['#FAF8F3', '#F5EFE5', '#ECE2D3'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#FAF8F3', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: true,
        stars: false,
        bokeh: false,
        particles: false,
        intensity: 'subtle',
        pattern: 'none',
        patternOpacity: 10,
      },
      typography_settings: {
        titleFont: 'cormorant',
        bodyFont: 'plus-jakarta',
        numberFont: 'cormorant',
        titleSize: 'lg',
        titleColor: '#51483F',
        subtitleColor: '#7B7065',
        accentColor: '#C4A477',
      },
      tile_settings: {
        cardBg: '#FFFFFF',
        lockedBg: '#EFE7DB',
        borderColor: '#E8DED0',
        borderWidth: 1,
        radius: 'lg',
        shadow: 'soft',
        numberColor: '#51483F',
        lockedNumberColor: '#8B7F73',
        photoFrameStyle: 'polaroid',
        buttonStyle: 'rounded',
      },
      custom_design_settings: {
        decorativeAccents: 'classic',
        headerStyle: 'frosted',
        isDark: false,
      },
    },
  },
  {
    id: 'scandinavian-cozy',
    name: 'Scandinavian Cozy',
    tagline: 'Oat cream, forest pine & natural wood',
    description: 'Calm Nordic beige tones, subtle linen texture, deep pine accents, and tactile wooden warmth.',
    swatches: ['#F4EFE6', '#2F5D46', '#B5633F'],
    isDark: false,
    defaults: {
      background_type: 'theme',
      background_preset_id: 'nordic-pine-linen',
      background_color: '#F4EFE6',
      gradient_settings: { angle: 160, colors: ['#F6F2EA', '#EBE3D5'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#F4EFE6', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: true,
        stars: false,
        bokeh: false,
        particles: false,
        intensity: 'subtle',
        pattern: 'linen',
        patternOpacity: 14,
      },
      typography_settings: {
        titleFont: 'fraunces',
        bodyFont: 'dm-sans',
        numberFont: 'fraunces',
        titleSize: 'lg',
        titleColor: '#312B25',
        subtitleColor: '#635A50',
        accentColor: '#2F5D46',
      },
      tile_settings: {
        cardBg: '#FFFDF9',
        lockedBg: '#E8DFD1',
        borderColor: '#D6CCB9',
        borderWidth: 1,
        radius: 'md',
        shadow: 'soft',
        numberColor: '#2F5D46',
        lockedNumberColor: '#7A7064',
        photoFrameStyle: 'minimal-mat',
        buttonStyle: 'rounded',
      },
      custom_design_settings: {
        decorativeAccents: 'botanical',
        headerStyle: 'frosted',
        isDark: false,
      },
    },
  },
  {
    id: 'baby-wonderland',
    name: 'Baby Wonderland',
    tagline: 'Pastel blush, sky blue & starry clouds',
    description: 'Dreamy nursery palette with cloud wisps, twinkling stars, rounded keepsake cards, and soft rose-blue hues.',
    swatches: ['#FDF5F8', '#D98CA3', '#7EA8C9'],
    isDark: false,
    defaults: {
      background_type: 'gradient',
      background_preset_id: 'pastel-cloud-nursery',
      background_color: '#FBF7FA',
      gradient_settings: { angle: 135, colors: ['#FDF5F8', '#F8F6FC', '#EDF5FC'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#FFFFFF', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: false,
        stars: true,
        bokeh: false,
        particles: true,
        intensity: 'subtle',
        pattern: 'clouds',
        patternOpacity: 14,
      },
      typography_settings: {
        titleFont: 'fraunces',
        bodyFont: 'plus-jakarta',
        numberFont: 'fraunces',
        titleSize: 'lg',
        titleColor: '#483D4A',
        subtitleColor: '#746777',
        accentColor: '#C97B95',
      },
      tile_settings: {
        cardBg: '#FFFFFF',
        lockedBg: '#F1EAF3',
        borderColor: '#E4D7E8',
        borderWidth: 1,
        radius: 'xl',
        shadow: 'glow',
        numberColor: '#5B495F',
        lockedNumberColor: '#8B7B90',
        photoFrameStyle: 'rounded-mat',
        buttonStyle: 'pill',
      },
      custom_design_settings: {
        decorativeAccents: 'celestial',
        headerStyle: 'frosted',
        isDark: false,
      },
    },
  },
  {
    id: 'classic-christmas',
    name: 'Classic Christmas',
    tagline: 'Holly crimson, evergreen & antique gold',
    description: 'Heritage holiday warmth pairing rich holly red, spruce green, parchment cream, and gilded accents.',
    swatches: ['#FBF6EE', '#9E2A2B', '#1F4E3D'],
    isDark: false,
    defaults: {
      background_type: 'theme',
      background_preset_id: 'champagne-parchment',
      background_color: '#FBF6EE',
      gradient_settings: { angle: 150, colors: ['#FBF6EE', '#F3E8D8'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#FBF6EE', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: true,
        stars: false,
        bokeh: false,
        particles: false,
        intensity: 'medium',
        pattern: 'plaid',
        patternOpacity: 9,
      },
      typography_settings: {
        titleFont: 'playfair',
        bodyFont: 'lora',
        numberFont: 'playfair',
        titleSize: 'lg',
        titleColor: '#33241D',
        subtitleColor: '#675245',
        accentColor: '#9E2A2B',
      },
      tile_settings: {
        cardBg: '#FFFFFF',
        lockedBg: '#EFE3D3',
        borderColor: '#DEC9AD',
        borderWidth: 1,
        radius: 'md',
        shadow: 'elevated',
        numberColor: '#9E2A2B',
        lockedNumberColor: '#7E6B5D',
        photoFrameStyle: 'gilded',
        buttonStyle: 'rounded',
      },
      custom_design_settings: {
        decorativeAccents: 'heirloom',
        headerStyle: 'frosted',
        isDark: false,
      },
    },
  },
  {
    id: 'winter-magic',
    name: 'Winter Magic',
    tagline: 'Icy glacier blue, silver & frost',
    description: 'Luminous winter sky palette with crisp frost patterns, shimmering snowflakes, and silver-blue elegance.',
    swatches: ['#EFF6FC', '#4B84B4', '#1F354D'],
    isDark: false,
    defaults: {
      background_type: 'gradient',
      background_preset_id: 'frosted-glacier',
      background_color: '#EFF6FC',
      gradient_settings: { angle: 160, colors: ['#F5FAFE', '#E3EFF9', '#D6E7F5'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#FFFFFF', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: true,
        stars: true,
        bokeh: false,
        particles: false,
        intensity: 'medium',
        pattern: 'frost',
        patternOpacity: 12,
      },
      typography_settings: {
        titleFont: 'cormorant',
        bodyFont: 'plus-jakarta',
        numberFont: 'cormorant',
        titleSize: 'lg',
        titleColor: '#1F354D',
        subtitleColor: '#4E6882',
        accentColor: '#4B84B4',
      },
      tile_settings: {
        cardBg: '#FFFFFF',
        lockedBg: '#E1EDF7',
        borderColor: '#C6DCEE',
        borderWidth: 1,
        radius: 'lg',
        shadow: 'glow',
        numberColor: '#2B567D',
        lockedNumberColor: '#69839D',
        photoFrameStyle: 'frosted',
        buttonStyle: 'rounded',
      },
      custom_design_settings: {
        decorativeAccents: 'snowflake',
        headerStyle: 'frosted',
        isDark: false,
      },
    },
  },
  {
    id: 'midnight-christmas',
    name: 'Midnight Christmas',
    tagline: 'Deep forest night & luminous gold stars',
    description: 'Evening luxury featuring deep evergreen twilight, warm bokeh lights, gold starlight, and crisp ivory type.',
    swatches: ['#0E1F1A', '#D8B36A', '#F5EFE2'],
    isDark: true,
    defaults: {
      background_type: 'gradient',
      background_preset_id: 'midnight-evergreen',
      background_color: '#0E1F1A',
      gradient_settings: { angle: 155, colors: ['#18342B', '#0E1F1A', '#091410'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#091410', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: false,
        stars: true,
        bokeh: true,
        particles: false,
        intensity: 'medium',
        pattern: 'stars',
        patternOpacity: 12,
      },
      typography_settings: {
        titleFont: 'cormorant',
        bodyFont: 'plus-jakarta',
        numberFont: 'cormorant',
        titleSize: 'lg',
        titleColor: '#F5EFE2',
        subtitleColor: '#B8C6BD',
        accentColor: '#D8B36A',
      },
      tile_settings: {
        cardBg: '#152C25',
        lockedBg: '#10221C',
        borderColor: '#2B4E42',
        borderWidth: 1,
        radius: 'lg',
        shadow: 'glow',
        numberColor: '#E7C988',
        lockedNumberColor: '#7C9589',
        photoFrameStyle: 'gilded',
        buttonStyle: 'rounded',
      },
      custom_design_settings: {
        decorativeAccents: 'celestial',
        headerStyle: 'frosted',
        isDark: true,
      },
    },
  },
  {
    id: 'minimal-modern',
    name: 'Minimal Modern',
    tagline: 'Crisp gallery white & architectural lines',
    description: 'Clean white canvas, refined hairline borders, bold geometric sans typography, and distraction-free focus.',
    swatches: ['#FAFAFA', '#18181B', '#E4E4E7'],
    isDark: false,
    defaults: {
      background_type: 'solid',
      background_preset_id: null,
      background_color: '#FAFAFA',
      gradient_settings: { angle: 180, colors: ['#FFFFFF', '#F4F4F5'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#FFFFFF', opacity: 0 },
      background_effects: {
        enabled: false,
        snow: false,
        stars: false,
        bokeh: false,
        particles: false,
        intensity: 'subtle',
        pattern: 'grid',
        patternOpacity: 8,
      },
      typography_settings: {
        titleFont: 'outfit',
        bodyFont: 'dm-sans',
        numberFont: 'outfit',
        titleSize: 'lg',
        titleColor: '#18181B',
        subtitleColor: '#52525B',
        accentColor: '#18181B',
      },
      tile_settings: {
        cardBg: '#FFFFFF',
        lockedBg: '#F1F1F4',
        borderColor: '#E4E4E7',
        borderWidth: 1,
        radius: 'sm',
        shadow: 'none',
        numberColor: '#18181B',
        lockedNumberColor: '#71717A',
        photoFrameStyle: 'gallery-border',
        buttonStyle: 'sharp',
      },
      custom_design_settings: {
        decorativeAccents: 'minimal',
        headerStyle: 'solid',
        isDark: false,
      },
    },
  },
  {
    id: 'candy-christmas',
    name: 'Candy Christmas',
    tagline: 'Peppermint berry, mint & sugar cream',
    description: 'Cheerful holiday confection with pastel candy hues, subtle stripe texture, floating shimmer, and playful charm.',
    swatches: ['#FFF8F5', '#D95F76', '#4E9A81'],
    isDark: false,
    defaults: {
      background_type: 'gradient',
      background_preset_id: 'peppermint-cream',
      background_color: '#FFF8F5',
      gradient_settings: { angle: 135, colors: ['#FFF8F5', '#FDEEEC', '#F2FAF6'] },
      background_position: { ...DEFAULT_BG_POSITION },
      background_overlay: { color: '#FFF8F5', opacity: 0 },
      background_effects: {
        enabled: true,
        snow: false,
        stars: false,
        bokeh: false,
        particles: true,
        intensity: 'medium',
        pattern: 'candystripe',
        patternOpacity: 9,
      },
      typography_settings: {
        titleFont: 'fraunces',
        bodyFont: 'plus-jakarta',
        numberFont: 'fraunces',
        titleSize: 'lg',
        titleColor: '#4A2E2B',
        subtitleColor: '#7A5954',
        accentColor: '#D95F76',
      },
      tile_settings: {
        cardBg: '#FFFFFF',
        lockedBg: '#FCEBE7',
        borderColor: '#F2C9C2',
        borderWidth: 1,
        radius: 'xl',
        shadow: 'soft',
        numberColor: '#C94B63',
        lockedNumberColor: '#9E7B75',
        photoFrameStyle: 'rounded-mat',
        buttonStyle: 'pill',
      },
      custom_design_settings: {
        decorativeAccents: 'playful',
        headerStyle: 'frosted',
        isDark: false,
      },
    },
  },
];

export function getThemePreset(themeId?: string | null): ThemePresetDefinition {
  return (
    THEME_PRESETS.find((t) => t.id === themeId) || THEME_PRESETS[0]
  );
}

export function buildDefaultThemeConfig(
  themeId: ThemeId = 'elegant-christmas',
  calendarId = '',
  ownerId: string | null = null
): CalendarThemeConfig {
  const preset = getThemePreset(themeId);
  return {
    calendar_id: calendarId,
    owner_id: ownerId,
    theme_id: preset.id,
    background_type: preset.defaults.background_type,
    background_preset_id: preset.defaults.background_preset_id,
    use_same_background_on_mobile: true,
    background_color: preset.defaults.background_color,
    gradient_settings: {
      angle: preset.defaults.gradient_settings.angle,
      colors: [...preset.defaults.gradient_settings.colors],
    },
    background_position: { ...preset.defaults.background_position },
    background_overlay: { ...preset.defaults.background_overlay },
    background_effects: { ...preset.defaults.background_effects },
    typography_settings: { ...preset.defaults.typography_settings },
    tile_settings: { ...preset.defaults.tile_settings },
    custom_design_settings: { ...preset.defaults.custom_design_settings },
  };
}

export function mergeThemeConfig(
  stored?: Partial<CalendarThemeConfig> | null,
  calendarId = ''
): CalendarThemeConfig {
  const base = buildDefaultThemeConfig(stored?.theme_id || 'elegant-christmas', calendarId || stored?.calendar_id || '');
  if (!stored) return base;
  return {
    ...base,
    ...stored,
    calendar_id: calendarId || stored.calendar_id || base.calendar_id,
    theme_id: getThemePreset(stored.theme_id).id,
    gradient_settings: {
      ...base.gradient_settings,
      ...(stored.gradient_settings || {}),
      colors:
        Array.isArray(stored.gradient_settings?.colors) && stored.gradient_settings.colors.length >= 2
          ? stored.gradient_settings.colors
          : base.gradient_settings.colors,
    },
    background_position: {
      ...base.background_position,
      ...(stored.background_position || {}),
    },
    background_overlay: {
      ...base.background_overlay,
      ...(stored.background_overlay || {}),
    },
    background_effects: {
      ...base.background_effects,
      ...(stored.background_effects || {}),
    },
    typography_settings: {
      ...base.typography_settings,
      ...(stored.typography_settings || {}),
    },
    tile_settings: {
      ...base.tile_settings,
      ...(stored.tile_settings || {}),
    },
    custom_design_settings: {
      ...base.custom_design_settings,
      ...(stored.custom_design_settings || {}),
    },
  };
}

export function getRadiusPx(radius: TileSettings['radius']): string {
  switch (radius) {
    case 'none':
      return '2px';
    case 'sm':
      return '8px';
    case 'md':
      return '12px';
    case 'xl':
      return '24px';
    case 'lg':
    default:
      return '16px';
  }
}

export function getButtonRadiusPx(style: ButtonStyleChoice): string {
  switch (style) {
    case 'pill':
      return '9999px';
    case 'sharp':
      return '6px';
    case 'outline':
    case 'rounded':
    default:
      return '12px';
  }
}

export function getShadowStyle(shadow: TileSettings['shadow'], isDark = false): string {
  switch (shadow) {
    case 'none':
      return 'none';
    case 'elevated':
      return isDark
        ? '0 16px 36px -14px rgba(0, 0, 0, 0.6)'
        : '0 14px 32px -12px rgba(45, 38, 30, 0.22)';
    case 'glow':
      return isDark
        ? '0 12px 32px -10px rgba(216, 179, 106, 0.28)'
        : '0 12px 28px -10px rgba(196, 164, 119, 0.35)';
    case 'soft':
    default:
      return isDark
        ? '0 8px 22px -12px rgba(0, 0, 0, 0.45)'
        : '0 8px 22px -14px rgba(81, 72, 63, 0.16)';
  }
}

export function getPhotoFrameStyles(
  frame: PhotoFrameStyle,
  tile: TileSettings,
  accentColor: string,
  isDark = false
): {
  containerStyle: CSSProperties;
  imageRadius: string;
} {
  switch (frame) {
    case 'minimal-mat':
      return {
        containerStyle: {
          backgroundColor: tile.cardBg,
          border: `1px solid ${tile.borderColor}`,
          padding: '10px',
          borderRadius: getRadiusPx(tile.radius),
        },
        imageRadius: '6px',
      };
    case 'gilded':
      return {
        containerStyle: {
          backgroundColor: tile.cardBg,
          border: `2px solid ${accentColor}`,
          boxShadow: `0 10px 30px -12px ${accentColor}55`,
          padding: '14px',
          borderRadius: getRadiusPx(tile.radius),
        },
        imageRadius: '8px',
      };
    case 'frosted':
      return {
        containerStyle: {
          backgroundColor: isDark ? 'rgba(21, 44, 37, 0.85)' : 'rgba(255, 255, 255, 0.86)',
          backdropFilter: 'blur(10px)',
          border: `1.5px solid ${tile.borderColor}`,
          padding: '14px',
          borderRadius: getRadiusPx(tile.radius),
        },
        imageRadius: '10px',
      };
    case 'gallery-border':
      return {
        containerStyle: {
          backgroundColor: tile.cardBg,
          border: `1px solid ${tile.borderColor}`,
          padding: '6px',
          borderRadius: '6px',
        },
        imageRadius: '2px',
      };
    case 'rounded-mat':
      return {
        containerStyle: {
          backgroundColor: tile.cardBg,
          border: `2px solid ${tile.borderColor}`,
          padding: '14px 14px 20px',
          borderRadius: '24px',
        },
        imageRadius: '16px',
      };
    case 'polaroid':
    default:
      return {
        containerStyle: {
          backgroundColor: tile.cardBg,
          border: `1px solid ${tile.borderColor}`,
          padding: '14px 14px 22px',
          borderRadius: getRadiusPx(tile.radius),
        },
        imageRadius: '10px',
      };
  }
}

export function getHeroTitleClass(size: TypographySettings['titleSize']): string {
  switch (size) {
    case 'sm':
      return 'text-[1.85rem] sm:text-4xl lg:text-[2.75rem]';
    case 'md':
      return 'text-[2.1rem] sm:text-[2.75rem] lg:text-[3.1rem]';
    case 'xl':
      return 'text-[2.5rem] sm:text-[3.4rem] lg:text-[4rem]';
    case 'lg':
    default:
      return 'text-[2.25rem] sm:text-5xl lg:text-[3.5rem]';
  }
}

export function getPatternDataUri(
  pattern: BackgroundPatternId,
  strokeHex: string
): string | null {
  const color = encodeURIComponent(strokeHex);
  switch (pattern) {
    case 'snowflakes':
      return `url("data:image/svg+xml,%3Csvg width='64' height='64' viewBox='0 0 64 64' xmlns='http://www.w3.org/2000/svg'%3E%3Cg stroke='${color}' stroke-width='1.2' fill='none' stroke-linecap='round'%3E%3Cpath d='M16 8v16M9 12l14 8M23 12L9 20'/%3E%3Cpath d='M48 40v12M43 43l10 6M53 43l-10 6'/%3E%3Ccircle cx='48' cy='16' r='1.5' fill='${color}'/%3E%3C/g%3E%3C/svg%3E")`;
    case 'stars':
      return `url("data:image/svg+xml,%3Csvg width='72' height='72' viewBox='0 0 72 72' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='${color}'%3E%3Cpath d='M18 10l1.6 4.4L24 16l-4.4 1.6L18 22l-1.6-4.4L12 16l4.4-1.6L18 10z'/%3E%3Cpath d='M52 44l1.2 3.2 3.2 1.2-3.2 1.2L52 53l-1.2-3.4-3.2-1.2 3.2-1.2L52 44z'/%3E%3Ccircle cx='54' cy='18' r='1.3'/%3E%3Ccircle cx='20' cy='54' r='1.1'/%3E%3C/g%3E%3C/svg%3E")`;
    case 'linen':
      return `url("data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 6h24M0 18h24M6 0v24M18 0v24' stroke='${color}' stroke-width='0.75' opacity='0.7'/%3E%3C/svg%3E")`;
    case 'plaid':
      return `url("data:image/svg+xml,%3Csvg width='48' height='48' viewBox='0 0 48 48' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 12h48M0 36h48M12 0v48M36 0v48' stroke='${color}' stroke-width='1.5' opacity='0.55'/%3E%3Cpath d='M0 24h48M24 0v48' stroke='${color}' stroke-width='0.7' opacity='0.4'/%3E%3C/svg%3E")`;
    case 'candystripe':
      return `url("data:image/svg+xml,%3Csvg width='32' height='32' viewBox='0 0 32 32' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M-8 8L8-8M0 32L32 0M24 40L40 24' stroke='${color}' stroke-width='3' opacity='0.45'/%3E%3C/svg%3E")`;
    case 'dots':
      return `url("data:image/svg+xml,%3Csvg width='28' height='28' viewBox='0 0 28 28' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='7' cy='7' r='1.5' fill='${color}'/%3E%3Ccircle cx='21' cy='21' r='1.5' fill='${color}'/%3E%3C/svg%3E")`;
    case 'grid':
      return `url("data:image/svg+xml,%3Csvg width='32' height='32' viewBox='0 0 32 32' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M32 0H0v32' fill='none' stroke='${color}' stroke-width='0.8'/%3E%3C/svg%3E")`;
    case 'clouds':
      return `url("data:image/svg+xml,%3Csvg width='96' height='64' viewBox='0 0 96 64' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M18 32a7 7 0 0113-3 6 6 0 019 4 5 5 0 01-2 9H19a5 5 0 01-1-10zm46-12a6 6 0 0111-2 5 5 0 017 3 4 4 0 01-1 7H65a4 4 0 01-1-8z' fill='none' stroke='${color}' stroke-width='1.1'/%3E%3C/svg%3E")`;
    case 'frost':
      return `url("data:image/svg+xml,%3Csvg width='80' height='80' viewBox='0 0 80 80' xmlns='http://www.w3.org/2000/svg'%3E%3Cg stroke='${color}' stroke-width='1' fill='none'%3E%3Cpath d='M20 10v20M11 15l18 10M29 15L11 25M20 10l-3 3M20 10l3 3M20 30l-3-3M20 30l3-3'/%3E%3Cpath d='M60 48v16M53 52l14 8M67 52l-14 8'/%3E%3C/g%3E%3C/svg%3E")`;
    case 'none':
    default:
      return null;
  }
}

export function isHexLight(hex: string): boolean {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length !== 3 && clean.length !== 6) return true;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return true;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55;
}
