import { useState } from 'react';
import { Volume2, VolumeX, Menu, X } from 'lucide-react';
import type { CalendarThemeConfig, UserRole } from '../types/calendar';
import { FONT_FAMILY_MAP, getButtonRadiusPx } from '../lib/themes';

export type AppRoute =
  | 'home'
  | 'calendar'
  | 'memories'
  | 'workspace'
  | 'memory-wall'
  | 'admin'
  | 'login'
  | 'signup'
  | 'forgot-password'
  | 'reset-password'
  | 'invite';

interface HeaderProps {
  title: string;
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  musicEnabled: boolean;
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
  isAuthenticated: boolean;
  userRole?: UserRole | null;
  onLogout?: () => void;
  theme?: CalendarThemeConfig;
}

export function Header({
  title,
  activeRoute,
  onNavigate,
  musicEnabled,
  isMusicPlaying,
  onToggleMusic,
  isAuthenticated,
  onLogout,
  theme,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (route: AppRoute) => {
    setMobileMenuOpen(false);
    onNavigate(route);
  };

  const isWorkspaceActive = activeRoute === 'admin' || activeRoute === 'workspace';

  const hasCustomTheme = Boolean(theme);
  const isDark = Boolean(theme?.custom_design_settings?.isDark);
  const headerStyle = theme?.custom_design_settings?.headerStyle || 'frosted';
  const titleFont = hasCustomTheme
    ? FONT_FAMILY_MAP[theme?.typography_settings?.titleFont || 'cormorant']
    : 'var(--app-heading-font)';
  const titleColor = hasCustomTheme
    ? theme?.typography_settings?.titleColor || '#51483F'
    : 'var(--app-text)';
  const subtitleColor = hasCustomTheme
    ? theme?.typography_settings?.subtitleColor || '#7B7065'
    : 'var(--app-muted)';
  const accentColor = hasCustomTheme
    ? theme?.typography_settings?.accentColor || '#C4A477'
    : 'var(--app-primary)';
  const borderColor = hasCustomTheme
    ? theme?.tile_settings?.borderColor || '#E8DED0'
    : 'var(--app-border)';
  const cardBg = hasCustomTheme
    ? theme?.tile_settings?.cardBg || '#FFFFFF'
    : 'var(--app-surface)';
  const buttonRadius = hasCustomTheme
    ? getButtonRadiusPx(theme?.tile_settings?.buttonStyle || 'rounded')
    : 'var(--app-btn-radius)';

  const headerBg =
    headerStyle === 'minimal'
      ? 'transparent'
      : !hasCustomTheme
      ? 'var(--app-surface-tint)'
      : headerStyle === 'solid'
      ? isDark
        ? '#0E1F1A'
        : theme?.background_color || '#FAF8F3'
      : isDark
      ? 'rgba(14, 31, 26, 0.85)'
      : 'rgba(250, 248, 243, 0.88)';

  return (
    <header
      className={`sticky top-0 z-30 transition-colors ${
        headerStyle === 'frosted' ? 'backdrop-blur-md' : ''
      } ${headerStyle === 'minimal' ? '' : 'border-b'}`}
      style={{
        backgroundColor: headerBg,
        borderColor: headerStyle === 'minimal' ? 'transparent' : borderColor,
      }}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="text-xl sm:text-2xl font-medium tracking-tight transition-colors whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 rounded"
          style={{
            fontFamily: titleFont,
            color: titleColor,
          }}
        >
          {title || '24 Little Moments'}
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="py-1 whitespace-nowrap shrink-0 transition-colors border-b"
            style={{
              color: activeRoute === 'home' ? titleColor : subtitleColor,
              borderColor: activeRoute === 'home' ? accentColor : 'transparent',
            }}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNav('calendar')}
            className="py-1 whitespace-nowrap shrink-0 transition-colors border-b"
            style={{
              color: activeRoute === 'calendar' ? titleColor : subtitleColor,
              borderColor: activeRoute === 'calendar' ? accentColor : 'transparent',
            }}
          >
            Advent Calendar
          </button>
          <button
            type="button"
            onClick={() => handleNav('memories')}
            className="py-1 whitespace-nowrap shrink-0 transition-colors border-b"
            style={{
              color: activeRoute === 'memories' ? titleColor : subtitleColor,
              borderColor: activeRoute === 'memories' ? accentColor : 'transparent',
            }}
          >
            Memory Wall
          </button>
          {isAuthenticated ? (
            <>
              <button
                type="button"
                onClick={() => handleNav('workspace')}
                className="py-1 whitespace-nowrap shrink-0 transition-colors border-b"
                style={{
                  color: isWorkspaceActive ? titleColor : subtitleColor,
                  borderColor: isWorkspaceActive ? accentColor : 'transparent',
                }}
              >
                My Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout?.();
                }}
                className="py-1 whitespace-nowrap shrink-0 transition-colors border-b border-transparent"
                style={{ color: subtitleColor }}
              >
                Sign Out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('login')}
              className="py-1 whitespace-nowrap shrink-0 transition-colors border-b border-transparent"
              style={{ color: subtitleColor }}
            >
              Sign In
            </button>
          )}
        </nav>

        {/* Zone 3: Primary control + Mobile menu trigger */}
        <div className="flex items-center gap-2 shrink-0">
          {musicEnabled && (
            <button
              type="button"
              onClick={onToggleMusic}
              aria-label={isMusicPlaying ? 'Pause holiday music' : 'Play holiday music'}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium border transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              style={{
                borderRadius: buttonRadius,
                backgroundColor: isMusicPlaying ? accentColor : cardBg,
                color: isMusicPlaying ? (isDark ? '#0E1F1A' : '#FFFFFF') : titleColor,
                borderColor: isMusicPlaying ? accentColor : borderColor,
              }}
            >
              {isMusicPlaying ? (
                <Volume2 className="w-4 h-4 shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
              )}
              <span className="hidden sm:inline">
                {isMusicPlaying ? 'Pause Lullaby' : 'Play Lullaby'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors"
            style={{ color: titleColor }}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="md:hidden border-t px-4 py-3 flex flex-col gap-1"
          style={{
            backgroundColor: !hasCustomTheme
              ? 'var(--app-surface)'
              : isDark
              ? '#0E1F1A'
              : theme?.background_color || '#FAF8F3',
            borderColor,
          }}
        >
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors"
            style={{
              backgroundColor: activeRoute === 'home' ? cardBg : 'transparent',
              color: activeRoute === 'home' ? titleColor : subtitleColor,
              border:
                activeRoute === 'home' ? `1px solid ${borderColor}` : '1px solid transparent',
            }}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNav('calendar')}
            className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors"
            style={{
              backgroundColor: activeRoute === 'calendar' ? cardBg : 'transparent',
              color: activeRoute === 'calendar' ? titleColor : subtitleColor,
              border:
                activeRoute === 'calendar' ? `1px solid ${borderColor}` : '1px solid transparent',
            }}
          >
            Advent Calendar
          </button>
          <button
            type="button"
            onClick={() => handleNav('memories')}
            className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors"
            style={{
              backgroundColor: activeRoute === 'memories' ? cardBg : 'transparent',
              color: activeRoute === 'memories' ? titleColor : subtitleColor,
              border:
                activeRoute === 'memories' ? `1px solid ${borderColor}` : '1px solid transparent',
            }}
          >
            Memory Wall
          </button>
          {isAuthenticated ? (
            <>
              <button
                type="button"
                onClick={() => handleNav('workspace')}
                className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors"
                style={{
                  backgroundColor: isWorkspaceActive ? cardBg : 'transparent',
                  color: isWorkspaceActive ? titleColor : subtitleColor,
                  border: isWorkspaceActive
                    ? `1px solid ${borderColor}`
                    : '1px solid transparent',
                }}
              >
                My Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout?.();
                }}
                className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium"
                style={{ color: subtitleColor }}
              >
                Sign Out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('login')}
              className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium"
              style={{ color: subtitleColor }}
            >
              Sign In
            </button>
          )}
        </div>
      )}
    </header>
  );
}
