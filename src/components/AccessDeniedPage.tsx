import { Lock, ShieldAlert, ArrowRight } from 'lucide-react';

interface AccessDeniedPageProps {
  variant: 'calendar' | 'admin';
  reason?: string;
  isAuthenticated?: boolean;
  onNavigateLogin: () => void;
  onNavigateSignUp?: () => void;
  onBackToCalendar?: () => void;
  onBackHome?: () => void;
}

export function AccessDeniedPage({
  variant,
  reason,
  isAuthenticated,
  onNavigateLogin,
  onNavigateSignUp,
  onBackToCalendar,
  onBackHome,
}: AccessDeniedPageProps) {
  const isAdminDenied = variant === 'admin';

  return (
    <div
      className="min-h-[82vh] flex items-center justify-center px-4 py-12"
      style={{ backgroundColor: 'var(--app-background)' }}
    >
      <div className="app-surface max-w-lg w-full p-8 sm:p-10 text-center">
        <div
          className="w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto mb-5"
          style={{
            backgroundColor: 'var(--app-background)',
            borderColor: 'var(--app-border)',
            color: 'var(--app-primary)',
          }}
        >
          {isAdminDenied ? <ShieldAlert className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>

        <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
          {isAdminDenied ? 'Restricted Studio Area' : 'Private Family Keepsake'}
        </p>

        <h1
          className="mt-1.5 font-serif-display text-3xl sm:text-4xl font-medium"
          style={{ color: 'var(--app-text)' }}
        >
          {isAdminDenied ? 'Administrator Access Required' : 'Private Advent Calendar'}
        </h1>

        <p
          className="mt-3 text-sm leading-relaxed"
          style={{ color: 'var(--app-muted)' }}
        >
          {isAdminDenied
            ? 'Your current account has family member permissions and cannot open this studio management section.'
            : reason === 'revoked'
            ? 'Your previous invitation session is no longer active. Please request a new invitation link from the owner.'
            : reason === 'no_calendar'
            ? 'You do not have an active Advent Calendar open yet. Create your own in your personal workspace or open a private invitation link.'
            : 'Advent Calendars and Memory Walls are private. Sign in to open your personal workspace or open a private invitation link.'}
        </p>

        <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
          {isAdminDenied && onBackToCalendar ? (
            <button
              type="button"
              onClick={onBackToCalendar}
              className="app-btn-primary w-full sm:w-auto min-h-[44px] px-6 py-2.5 text-sm font-medium flex items-center justify-center gap-2"
            >
              <span>Go to Advent Calendar</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onNavigateLogin}
                className="app-btn-primary w-full sm:w-auto min-h-[44px] px-6 py-2.5 text-sm font-medium"
              >
                {isAuthenticated ? 'Open My Workspace' : 'Sign In'}
              </button>
              {onNavigateSignUp && !isAuthenticated && (
                <button
                  type="button"
                  onClick={onNavigateSignUp}
                  className="app-btn-secondary w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium"
                >
                  Create Account
                </button>
              )}
              {onBackHome && (
                <button
                  type="button"
                  onClick={onBackHome}
                  className="app-btn-secondary w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium"
                >
                  Back to Home
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
