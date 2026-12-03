import type {
  FontChoice,
  GlobalAppearanceConfig,
  GlobalBorderStyle,
  GlobalButtonRadius,
  GlobalButtonStyle,
  GlobalCardRadius,
  GlobalColorTokens,
  GlobalInterfaceDensity,
  GlobalInterfaceSettings,
  GlobalShadowIntensity,
  GlobalThemeId,
  GlobalTypographySettings,
} from '../types/calendar';
import { FONT_FAMILY_MAP } from './themes';

export interface GlobalThemeDefinition {
  id: GlobalThemeId;
  name: string;
  tagline: string;
  description: string;
  personality: string[];
  colors: GlobalColorTokens;
  typography: GlobalTypographySettings;
  interface: GlobalInterfaceSettings;
}

export const GLOBAL_THEMES: GlobalThemeDefinition[] = [
  {
    id: 'ruby-christmas',
    name: 'Ruby Christmas',
    tagline: 'Vibrant, festive & refined',
    description:
      'Rich ruby red primary controls paired with raspberry hover states, warm candlelight cream canvases, golden accents, and evergreen confirmations.',
    personality: ['Vibrant', 'Premium', 'Festive', 'Energetic'],
    colors: {
      primary: '#8F1238',
      secondary: '#D72650',
      accent: '#F04E68',
      highlight: '#F7B844',
      christmasGreen: '#176B50',
      background: '#FFF8F3',
      surface: '#FFFFFF',
      text: '#54202D',
      muted: '#806C72',
      border: '#EBD9DD',
      success: '#176B50',
      warning: '#C87D12',
      error: '#B91C3B',
    },
    typography: {
      headingFont: 'cormorant',
      bodyFont: 'plus-jakarta',
    },
    interface: {
      buttonRadius: 'lg',
      cardRadius: 'xl',
      borderStyle: 'subtle',
      shadowIntensity: 'soft',
      buttonStyle: 'solid',
      density: 'comfortable',
    },
  },
  {
    id: 'nordic-festive',
    name: 'Nordic Festive',
    tagline: 'Calm Scandinavian modern',
    description:
      'Deep winter teal navigation, bright spruce secondary accents, cool mint highlights, soft brushed gold borders, and snow-cream surfaces.',
    personality: ['Sophisticated', 'Fresh', 'Scandinavian', 'Calm'],
    colors: {
      primary: '#173F46',
      secondary: '#087E78',
      accent: '#54B8A7',
      highlight: '#E9B96E',
      christmasGreen: '#087E78',
      background: '#F5F0E7',
      surface: '#FFFFFF',
      text: '#173F46',
      muted: '#64736F',
      border: '#DCE2DE',
      success: '#087E78',
      warning: '#B87616',
      error: '#B4233C',
    },
    typography: {
      headingFont: 'playfair',
      bodyFont: 'dm-sans',
    },
    interface: {
      buttonRadius: 'md',
      cardRadius: 'lg',
      borderStyle: 'crisp',
      shadowIntensity: 'soft',
      buttonStyle: 'solid',
      density: 'comfortable',
    },
  },
  {
    id: 'candy-christmas',
    name: 'Candy Christmas',
    tagline: 'Joyful, playful & warm',
    description:
      'Cheerful raspberry primary actions with bubblegum pink highlights, soft blush snow backdrops, candy gold sparkles, and fresh peppermint green states.',
    personality: ['Joyful', 'Playful', 'Colorful', 'Family-Oriented'],
    colors: {
      primary: '#C51F55',
      secondary: '#FF5277',
      accent: '#F5A6B8',
      highlight: '#FFD166',
      christmasGreen: '#50A878',
      background: '#FFF7F5',
      surface: '#FFFFFF',
      text: '#542A3B',
      muted: '#856A77',
      border: '#F0D7DF',
      success: '#2E7D54',
      warning: '#B97212',
      error: '#C51F55',
    },
    typography: {
      headingFont: 'fraunces',
      bodyFont: 'outfit',
    },
    interface: {
      buttonRadius: 'full',
      cardRadius: 'xl',
      borderStyle: 'subtle',
      shadowIntensity: 'soft',
      buttonStyle: 'solid',
      density: 'comfortable',
    },
  },
];

export const DEFAULT_GLOBAL_THEME_ID: GlobalThemeId = 'ruby-christmas';

export function getGlobalThemeDefinition(id?: string | null): GlobalThemeDefinition {
  return GLOBAL_THEMES.find((t) => t.id === id) || GLOBAL_THEMES[0];
}

export function buildDefaultGlobalAppearance(
  themeId: GlobalThemeId = DEFAULT_GLOBAL_THEME_ID
): GlobalAppearanceConfig {
  const def = getGlobalThemeDefinition(themeId);
  return {
    active_theme_id: def.id,
    custom_color_tokens: { ...def.colors },
    typography_settings: { ...def.typography },
    interface_settings: { ...def.interface },
  };
}

export function isValidHexColor(value: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test((value || '').trim());
}

export function normalizeHexColor(value: string, fallback: string): string {
  const trimmed = (value || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9A-Fa-f]{6}$/.test(trimmed)) return `#${trimmed.toUpperCase()}`;
  return fallback.toUpperCase();
}

export function mergeGlobalAppearance(
  partial?: Partial<GlobalAppearanceConfig> | null
): GlobalAppearanceConfig {
  const base = buildDefaultGlobalAppearance(partial?.active_theme_id || DEFAULT_GLOBAL_THEME_ID);
  if (!partial) return base;

  const rawColors = (partial.custom_color_tokens || {}) as Partial<GlobalColorTokens>;
  const custom_color_tokens: GlobalColorTokens = {
    primary: normalizeHexColor(rawColors.primary || '', base.custom_color_tokens.primary),
    secondary: normalizeHexColor(rawColors.secondary || '', base.custom_color_tokens.secondary),
    accent: normalizeHexColor(rawColors.accent || '', base.custom_color_tokens.accent),
    highlight: normalizeHexColor(rawColors.highlight || '', base.custom_color_tokens.highlight),
    christmasGreen: normalizeHexColor(
      rawColors.christmasGreen || '',
      base.custom_color_tokens.christmasGreen
    ),
    background: normalizeHexColor(rawColors.background || '', base.custom_color_tokens.background),
    surface: normalizeHexColor(rawColors.surface || '', base.custom_color_tokens.surface),
    text: normalizeHexColor(rawColors.text || '', base.custom_color_tokens.text),
    muted: normalizeHexColor(rawColors.muted || '', base.custom_color_tokens.muted),
    border: normalizeHexColor(rawColors.border || '', base.custom_color_tokens.border),
    success: normalizeHexColor(rawColors.success || '', base.custom_color_tokens.success),
    warning: normalizeHexColor(rawColors.warning || '', base.custom_color_tokens.warning),
    error: normalizeHexColor(rawColors.error || '', base.custom_color_tokens.error),
  };

  const validFonts: FontChoice[] = [
    'cormorant',
    'playfair',
    'fraunces',
    'outfit',
    'dm-sans',
    'plus-jakarta',
    'lora',
  ];

  const rawTypo = partial.typography_settings;
  const typography_settings: GlobalTypographySettings = {
    headingFont:
      rawTypo?.headingFont && validFonts.includes(rawTypo.headingFont)
        ? rawTypo.headingFont
        : base.typography_settings.headingFont,
    bodyFont:
      rawTypo?.bodyFont && validFonts.includes(rawTypo.bodyFont)
        ? rawTypo.bodyFont
        : base.typography_settings.bodyFont,
  };

  const rawIface = partial.interface_settings;
  const interface_settings: GlobalInterfaceSettings = {
    buttonRadius: (['none', 'sm', 'md', 'lg', 'full'].includes(
      String(rawIface?.buttonRadius)
    )
      ? rawIface?.buttonRadius
      : base.interface_settings.buttonRadius) as GlobalButtonRadius,
    cardRadius: (['none', 'md', 'lg', 'xl'].includes(String(rawIface?.cardRadius))
      ? rawIface?.cardRadius
      : base.interface_settings.cardRadius) as GlobalCardRadius,
    borderStyle: (['subtle', 'crisp', 'bold'].includes(String(rawIface?.borderStyle))
      ? rawIface?.borderStyle
      : base.interface_settings.borderStyle) as GlobalBorderStyle,
    shadowIntensity: (['none', 'soft', 'elevated'].includes(
      String(rawIface?.shadowIntensity)
    )
      ? rawIface?.shadowIntensity
      : base.interface_settings.shadowIntensity) as GlobalShadowIntensity,
    buttonStyle: (['solid', 'soft', 'outline'].includes(String(rawIface?.buttonStyle))
      ? rawIface?.buttonStyle
      : base.interface_settings.buttonStyle) as GlobalButtonStyle,
    density: (['compact', 'comfortable', 'spacious'].includes(String(rawIface?.density))
      ? rawIface?.density
      : base.interface_settings.density) as GlobalInterfaceDensity,
  };

  return {
    id: partial.id,
    active_theme_id: base.active_theme_id,
    custom_color_tokens,
    typography_settings,
    interface_settings,
    updated_by: partial.updated_by,
    updated_at: partial.updated_at,
  };
}

// -----------------------------------------------------------------------------
// WCAG 2.1 Luminance & Contrast Checking
// -----------------------------------------------------------------------------
export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = hex.trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(normalized)) return null;
  const intVal = parseInt(normalized, 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(143, 18, 56, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function getRelativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const transform = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * transform(rgb.r) + 0.7152 * transform(rgb.g) + 0.0722 * transform(rgb.b);
}

export function getContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = getRelativeLuminance(fgHex);
  const l2 = getRelativeLuminance(bgHex);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function getReadableForegroundForBg(bgHex: string, darkFallback = '#1C1917'): string {
  const whiteContrast = getContrastRatio('#FFFFFF', bgHex);
  const darkContrast = getContrastRatio(darkFallback, bgHex);
  return whiteContrast >= darkContrast ? '#FFFFFF' : darkFallback;
}

export interface ContrastWarningItem {
  id: string;
  label: string;
  ratio: number;
  required: number;
  foreground: string;
  background: string;
}

export function evaluateGlobalContrastIssues(
  tokens: GlobalColorTokens
): ContrastWarningItem[] {
  const primaryFg = getReadableForegroundForBg(tokens.primary, tokens.text);
  const secondaryFg = getReadableForegroundForBg(tokens.secondary, tokens.text);

  const checks: Array<{
    id: string;
    label: string;
    fg: string;
    bg: string;
    min: number;
  }> = [
    {
      id: 'text-surface',
      label: 'Deep Text on Surface Cards',
      fg: tokens.text,
      bg: tokens.surface,
      min: 4.5,
    },
    {
      id: 'text-bg',
      label: 'Deep Text on Page Background',
      fg: tokens.text,
      bg: tokens.background,
      min: 4.5,
    },
    {
      id: 'muted-surface',
      label: 'Muted Text on Surface Cards',
      fg: tokens.muted,
      bg: tokens.surface,
      min: 4.5,
    },
    {
      id: 'muted-bg',
      label: 'Muted Text on Page Background',
      fg: tokens.muted,
      bg: tokens.background,
      min: 4.5,
    },
    {
      id: 'primary-contrast',
      label: 'Primary Button Label Readability',
      fg: primaryFg,
      bg: tokens.primary,
      min: 4.5,
    },
    {
      id: 'secondary-contrast',
      label: 'Secondary Button Label Readability',
      fg: secondaryFg,
      bg: tokens.secondary,
      min: 4.5,
    },
    {
      id: 'primary-on-surface',
      label: 'Primary Links on Surface Cards',
      fg: tokens.primary,
      bg: tokens.surface,
      min: 3.0,
    },
  ];

  const warnings: ContrastWarningItem[] = [];
  for (const c of checks) {
    const ratio = getContrastRatio(c.fg, c.bg);
    if (ratio < c.min) {
      warnings.push({
        id: c.id,
        label: c.label,
        ratio,
        required: c.min,
        foreground: c.fg,
        background: c.bg,
      });
    }
  }
  return warnings;
}

// -----------------------------------------------------------------------------
// Global CSS Variable Mapping (--app-* and --color-*)
// -----------------------------------------------------------------------------
export function getGlobalButtonRadiusCss(r: GlobalButtonRadius): string {
  if (r === 'none') return '0px';
  if (r === 'sm') return '6px';
  if (r === 'md') return '10px';
  if (r === 'full') return '9999px';
  return '12px';
}

export function getGlobalCardRadiusCss(r: GlobalCardRadius): string {
  if (r === 'none') return '0px';
  if (r === 'md') return '12px';
  if (r === 'lg') return '16px';
  return '22px';
}

export function getGlobalShadowCss(
  intensity: GlobalShadowIntensity,
  textHex: string
): string {
  if (intensity === 'none') return 'none';
  if (intensity === 'elevated') {
    return `0 22px 48px -22px ${hexToRgba(textHex, 0.24)}, 0 4px 12px -4px ${hexToRgba(textHex, 0.08)}`;
  }
  return `0 14px 34px -20px ${hexToRgba(textHex, 0.16)}, 0 2px 6px -2px ${hexToRgba(textHex, 0.05)}`;
}

export function getGlobalBorderWidthCss(style: GlobalBorderStyle): string {
  if (style === 'bold') return '2px';
  return '1px';
}

export function buildGlobalCssVariables(
  config: GlobalAppearanceConfig
): Record<string, string> {
  const c = config.custom_color_tokens;
  const iface = config.interface_settings;
  const typo = config.typography_settings;

  const primaryFg = getReadableForegroundForBg(c.primary, c.text);
  const secondaryFg = getReadableForegroundForBg(c.secondary, c.text);

  const btnBg =
    iface.buttonStyle === 'solid'
      ? c.primary
      : iface.buttonStyle === 'soft'
      ? hexToRgba(c.primary, 0.12)
      : 'transparent';
  const btnText =
    iface.buttonStyle === 'solid' ? primaryFg : c.primary;
  const btnBorder =
    iface.buttonStyle === 'outline'
      ? c.primary
      : iface.buttonStyle === 'soft'
      ? hexToRgba(c.primary, 0.25)
      : c.primary;

  const densityPad =
    iface.density === 'compact'
      ? '0.875rem'
      : iface.density === 'spacious'
      ? '1.65rem'
      : '1.25rem';

  const borderColorResolved =
    iface.borderStyle === 'crisp'
      ? hexToRgba(c.text, 0.2)
      : iface.borderStyle === 'bold'
      ? hexToRgba(c.primary, 0.32)
      : c.border;

  return {
    '--app-theme-id': config.active_theme_id,
    '--app-primary': c.primary,
    '--app-primary-fg': primaryFg,
    '--app-primary-soft': hexToRgba(c.primary, 0.1),
    '--app-secondary': c.secondary,
    '--app-secondary-fg': secondaryFg,
    '--app-secondary-soft': hexToRgba(c.secondary, 0.12),
    '--app-accent': c.accent,
    '--app-accent-soft': hexToRgba(c.accent, 0.16),
    '--app-highlight': c.highlight,
    '--app-highlight-soft': hexToRgba(c.highlight, 0.2),
    '--app-christmas-green': c.christmasGreen,
    '--app-background': c.background,
    '--app-surface': c.surface,
    '--app-surface-tint': hexToRgba(c.background, 0.72),
    '--app-text': c.text,
    '--app-muted': c.muted,
    '--app-border': borderColorResolved,
    '--app-border-width': getGlobalBorderWidthCss(iface.borderStyle),
    '--app-success': c.success,
    '--app-success-soft': hexToRgba(c.success, 0.12),
    '--app-warning': c.warning,
    '--app-warning-soft': hexToRgba(c.warning, 0.14),
    '--app-error': c.error,
    '--app-error-soft': hexToRgba(c.error, 0.12),
    '--app-heading-font': FONT_FAMILY_MAP[typo.headingFont],
    '--app-body-font': FONT_FAMILY_MAP[typo.bodyFont],
    '--app-btn-radius': getGlobalButtonRadiusCss(iface.buttonRadius),
    '--app-card-radius': getGlobalCardRadiusCss(iface.cardRadius),
    '--app-shadow': getGlobalShadowCss(iface.shadowIntensity, c.text),
    '--app-btn-bg': btnBg,
    '--app-btn-text': btnText,
    '--app-btn-border': btnBorder,
    '--app-density-pad': densityPad,
    // Semantic aliases (--color-*) strictly bound to --app-* (never --calendar-*)
    '--color-primary': c.primary,
    '--color-secondary': c.secondary,
    '--color-accent': c.accent,
    '--color-highlight': c.highlight,
    '--color-background': c.background,
    '--color-surface': c.surface,
    '--color-text': c.text,
    '--color-muted': c.muted,
    '--color-border': borderColorResolved,
    '--color-success': c.success,
    '--color-warning': c.warning,
    '--color-error': c.error,
  };
}
