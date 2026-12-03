import React, { useEffect, useState } from 'react';
import { Gift, Sparkles, AlertCircle, ArrowRight, UserPlus, LogIn, CalendarHeart } from 'lucide-react';
import { acceptInvitationToken, fetchInvitationPreview } from '../lib/api';
import type { InvitationPreviewResponse, UserProfile } from '../types/calendar';
import { useToast } from './ToastContext';

const ORNAMENT_IMAGE = '/src/assets/images/ornament_ribbon_detail_1796115385220.jpg';

interface InvitationLandingPageProps {
  token: string;
  authChecking?: boolean;
  isAuthenticated: boolean;
  user?: UserProfile | null;
  onAccepted: (calendarId?: string) => Promise<void> | void;
  onNavigateLogin: () => void;
  onNavigateSignUp: () => void;
}

export function InvitationLandingPage({
  token,
  authChecking = false,
  isAuthenticated,
  user,
  onAccepted,
  onNavigateLogin,
  onNavigateSignUp,
}: InvitationLandingPageProps) {
  const { notify } = useToast();
  const [preview, setPreview] = useState<InvitationPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchInvitationPreview(token)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch(() => {
        if (active) {
          setPreview({
            valid: false,
            reason: 'invalid',
            invited_name: '',
            calendar_title: '24 Little Moments',
            baby_name: '',
            calendar_year: 2026,
            expires_at: null,
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleAccept = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isAuthenticated) {
      onNavigateLogin();
      return;
    }
    setAccepting(true);
    try {
      const accepted = await acceptInvitationToken(token, displayName.trim());
      notify('Invitation accepted. Welcome to the family calendar!', 'success');
      await onAccepted(accepted.calendarId);
    } catch (err) {
      notify((err as Error).message, 'error');
      const refreshed = await fetchInvitationPreview(token).catch(() => null);
      if (refreshed) setPreview(refreshed);
    } finally {
      setAccepting(false);
    }
  };

  const invalidReasonCopy: Record<InvitationPreviewResponse['reason'], string> = {
    valid: '',
    invalid: 'This private invitation link is not recognized. Please ask the parents for a fresh link.',
    expired: 'This invitation link has expired. Please ask the parents to create a new invitation.',
    revoked: 'Access for this invitation link has been revoked by the calendar administrators.',
    exhausted: 'This invitation link has reached its maximum number of uses.',
  };

  const fallbackNamePreview = user?.full_name?.trim() || 'Family Member';
  const isBusyLoading = loading || authChecking;

  return (
    <div
      className="min-h-screen flex items-center justify-center px-4 py-12"
      style={{ backgroundColor: 'var(--app-background)' }}
    >
      <div className="app-surface max-w-3xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-12">
        <div
          className="md:col-span-5 relative min-h-[220px]"
          style={{ backgroundColor: 'var(--app-primary-soft)' }}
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
            <div className="w-full h-full flex items-center justify-center p-8">
              <Gift className="w-10 h-10" style={{ color: 'var(--app-primary)' }} />
            </div>
          )}
        </div>

        <div className="md:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wide" style={{ color: 'var(--app-primary)' }}>
            24 Little Moments · December {preview?.calendar_year || 2026}
          </p>

          {isBusyLoading ? (
            <div className="py-10 space-y-3">
              <div
                className="h-8 w-48 rounded-lg animate-pulse"
                style={{ backgroundColor: 'var(--app-background)' }}
              />
              <div
                className="h-4 w-64 rounded-lg animate-pulse"
                style={{ backgroundColor: 'var(--app-background)' }}
              />
            </div>
          ) : preview?.valid ? (
            <>
              <h1
                className="mt-2 font-serif-display text-3xl sm:text-4xl font-medium"
                style={{ color: 'var(--app-text)' }}
              >
                You&apos;re Invited!
              </h1>
              <p
                className="mt-1.5 text-sm leading-relaxed"
                style={{ color: 'var(--app-muted)' }}
              >
                You have received a private family invitation to explore the Advent Calendar and Memory Wall.
              </p>

              <div
                className="mt-5 rounded-2xl border p-4 space-y-1.5"
                style={{
                  backgroundColor: 'var(--app-background)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--app-primary)' }}>
                  <CalendarHeart className="w-3.5 h-3.5" />
                  <span>Private Advent Calendar &amp; Memory Wall</span>
                </div>
                <p
                  className="font-serif-display text-2xl"
                  style={{ color: 'var(--app-text)' }}
                >
                  {preview.calendar_title || '24 Little Moments'}
                </p>
                {preview.baby_name && (
                  <p
                    className="font-handwritten text-2xl"
                    style={{ color: 'var(--app-primary)' }}
                  >
                    {preview.baby_name}&apos;s First Christmas
                  </p>
                )}
                {preview.invited_name && (
                  <p className="pt-1 text-xs" style={{ color: 'var(--app-muted)' }}>
                    Prepared for{' '}
                    <span className="font-medium" style={{ color: 'var(--app-text)' }}>
                      {preview.invited_name}
                    </span>
                  </p>
                )}
              </div>

              {isAuthenticated ? (
                <form onSubmit={handleAccept} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="invite-display-name"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--app-text)' }}
                    >
                      Your name (optional)
                    </label>
                    <input
                      id="invite-display-name"
                      type="text"
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Enter your name..."
                      autoComplete="name"
                      className="app-input w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm"
                    />
                    <p className="mt-1.5 text-xs" style={{ color: 'var(--app-muted)' }}>
                      You can leave this field empty and continue.
                      {!displayName.trim() && (
                        <>
                          {' '}
                          You will appear as{' '}
                          <span className="font-medium" style={{ color: 'var(--app-text)' }}>
                            {fallbackNamePreview}
                          </span>
                          .
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={accepting}
                    className="app-btn-primary w-full min-h-[48px] px-6 py-3 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{accepting ? 'Opening Private Calendar...' : 'Accept Invitation'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <div className="mt-5 space-y-3">
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                    Sign in or create a free family account to accept this invitation. You&apos;ll return right here to open the calendar.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={onNavigateSignUp}
                      className="app-btn-primary w-full min-h-[46px] px-4 py-2.5 text-sm font-medium flex items-center justify-center gap-2"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Create Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={onNavigateLogin}
                      className="app-btn-secondary w-full min-h-[46px] px-4 py-2.5 text-sm font-medium flex items-center justify-center gap-2"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>Sign In</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mt-3 flex items-center gap-2" style={{ color: 'var(--app-error)' }}>
                <AlertCircle className="w-5 h-5 shrink-0" />
                <h1
                  className="font-serif-display text-3xl font-medium"
                  style={{ color: 'var(--app-text)' }}
                >
                  Invitation Unavailable
                </h1>
              </div>
              <p
                className="mt-2 text-sm leading-relaxed"
                style={{ color: 'var(--app-muted)' }}
              >
                {invalidReasonCopy[preview?.reason || 'invalid']}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onNavigateLogin}
                  className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium"
                >
                  Sign In Instead
                </button>
              </div>
            </>
          )}

          <div
            className="mt-6 pt-5 border-t flex items-center justify-between gap-2 text-xs"
            style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
          >
            {isAuthenticated && user ? (
              <>
                <span className="truncate">
                  Signed in as{' '}
                  <strong className="font-medium" style={{ color: 'var(--app-text)' }}>
                    {user.email}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={onNavigateLogin}
                  className="font-medium shrink-0 transition-colors"
                  style={{ color: 'var(--app-primary)' }}
                >
                  Switch Account
                </button>
              </>
            ) : (
              <>
                <span>Private family invitation</span>
                <button
                  type="button"
                  onClick={onNavigateLogin}
                  className="font-medium transition-colors"
                  style={{ color: 'var(--app-primary)' }}
                >
                  Sign In
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
