import React, { useState } from 'react';
import { Lock, ArrowRight } from 'lucide-react';
import type { AccessMode, CalendarThemeConfig } from '../types/calendar';
import {
  FONT_FAMILY_MAP,
  buildDefaultThemeConfig,
  getButtonRadiusPx,
  getShadowStyle,
  isHexLight,
} from '../lib/themes';

const ORNAMENT_IMAGE = '/src/assets/images/ornament_ribbon_detail_1796115385220.jpg';

interface FamilyAccessGateProps {
  calendarTitle: string;
  babyName: string;
  accessMode: AccessMode;
  publicEnabled: boolean;
  accessReason?: string;
  onUnlockPassword: (password: string) => Promise<void>;
  onGoToLogin: () => void;
  onGoToSignUp: () => void;
  theme?: CalendarThemeConfig;
}

export function FamilyAccessGate({
  calendarTitle,
  babyName,
  accessMode,
  publicEnabled,
  accessReason,
  onUnlockPassword,
  onGoToLogin,
  onGoToSignUp,
  theme,
}: FamilyAccessGateProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  const resolvedTheme = theme || buildDefaultThemeConfig('elegant-christmas');
  const isDark = Boolean(resolvedTheme.custom_design_settings?.isDark);
  const typo = resolvedTheme.typography_settings;
  const tile = resolvedTheme.tile_settings;
  const titleFont = FONT_FAMILY_MAP[typo.titleFont];
  const buttonRadius = getButtonRadiusPx(tile.buttonStyle);
  const primaryBtnText = isHexLight(typo.accentColor) ? '#1B1714' : '#FFFFFF';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter your family passphrase.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onUnlockPassword(password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
      <div
        className="max-w-3xl w-full border rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12"
        style={{
          backgroundColor: tile.cardBg,
          borderColor: tile.borderColor,
          boxShadow: getShadowStyle(tile.shadow, isDark),
        }}
      >
        <div
          className="md:col-span-5 relative min-h-[200px]"
          style={{ backgroundColor: tile.lockedBg }}
        >
          {!imgError ? (
            <img
              src={ORNAMENT_IMAGE}
              alt="Gold star Christmas ornament with silk ribbon"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-6">
              <Lock className="w-8 h-8" style={{ color: typo.accentColor }} />
            </div>
          )}
        </div>

        <div className="md:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wide" style={{ color: typo.accentColor }}>
            Private Family Keepsake
          </p>
          <h1
            className="mt-2 text-3xl sm:text-4xl font-medium"
            style={{ fontFamily: titleFont, color: typo.titleColor }}
          >
            {calendarTitle || '24 Little Moments'}
          </h1>
          {babyName && (
            <p className="mt-1 font-handwritten text-2xl" style={{ color: typo.accentColor }}>
              {babyName}&apos;s First Christmas
            </p>
          )}

          {!publicEnabled ? (
            <p className="mt-4 text-sm leading-relaxed" style={{ color: typo.subtitleColor }}>
              This private advent calendar is currently paused by the parents while new memories are being prepared.
            </p>
          ) : accessMode === 'invite' ? (
            <div className="mt-4 space-y-4">
              <p className="text-sm leading-relaxed" style={{ color: typo.subtitleColor }}>
                {accessReason === 'revoked'
                  ? 'Your previous invitation session is no longer active. Please open a valid invitation link from the parents or sign in.'
                  : 'This calendar is private and shared by invitation link only. Open the personal link sent by the parents, or sign in with your family account.'}
              </p>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="button"
                  onClick={onGoToLogin}
                  className="min-h-[44px] px-5 py-2.5 text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  style={{
                    borderRadius: buttonRadius,
                    backgroundColor: typo.accentColor,
                    color: primaryBtnText,
                  }}
                >
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onGoToSignUp}
                  className="min-h-[44px] px-5 py-2.5 border text-sm font-medium transition-colors"
                  style={{
                    borderRadius: buttonRadius,
                    backgroundColor: tile.lockedBg,
                    borderColor: tile.borderColor,
                    color: typo.titleColor,
                  }}
                >
                  Create Family Account
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <p className="text-sm leading-relaxed" style={{ color: typo.subtitleColor }}>
                Enter the family passphrase to unwrap today&apos;s photograph and message.
              </p>

              <div>
                <label
                  htmlFor="family-passphrase"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: typo.titleColor }}
                >
                  Family Passphrase
                </label>
                <input
                  id="family-passphrase"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter passphrase"
                  autoComplete="current-password"
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border text-base sm:text-sm focus:outline-none"
                  style={{
                    backgroundColor: isDark ? '#0E1F1A' : '#FAF8F3',
                    borderColor: tile.borderColor,
                    color: typo.titleColor,
                  }}
                />
              </div>

              {error && (
                <p className="text-xs text-rose-500" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] px-5 py-2.5 text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                style={{
                  borderRadius: buttonRadius,
                  backgroundColor: typo.accentColor,
                  color: primaryBtnText,
                }}
              >
                <span>{submitting ? 'Unlocking...' : 'Open Family Calendar'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          <div
            className="mt-6 pt-5 border-t flex items-center justify-between text-xs"
            style={{ borderColor: tile.borderColor, color: typo.subtitleColor }}
          >
            <span>Private · Never indexed</span>
            <button
              type="button"
              onClick={onGoToLogin}
              className="font-medium transition-colors"
              style={{ color: typo.accentColor }}
            >
              Account Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
