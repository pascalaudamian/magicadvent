import React, { useMemo, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Sparkles, CheckCircle2 } from 'lucide-react';
import { signUpFamilyAccount } from '../lib/api';
import type { UserProfile } from '../types/calendar';
import { useToast } from './ToastContext';

interface SignUpPageProps {
  inviteToken?: string;
  onRegistered: (result: {
    user: UserProfile;
    requiresEmailVerification: boolean;
  }) => Promise<void> | void;
  onNavigateLogin: () => void;
  onBackHome: () => void;
}

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  barClass: string;
} {
  if (!pw) return { score: 0, label: 'Enter a password', barClass: 'bg-[#E8DED0]' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak', barClass: 'bg-rose-500' };
  if (score === 2) return { score: 2, label: 'Fair', barClass: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Good', barClass: 'bg-[#C4A477]' };
  return { score: 4, label: 'Strong', barClass: 'bg-emerald-600' };
}

export function SignUpPage({
  inviteToken,
  onRegistered,
  onNavigateLogin,
  onBackHome,
}: SignUpPageProps) {
  const { notify } = useToast();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationPendingEmail, setVerificationPendingEmail] = useState<string | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the family privacy policy and terms to continue.');
      return;
    }

    setLoading(true);
    try {
      const res = await signUpFamilyAccount({
        fullName: fullName.trim(),
        email: cleanEmail,
        password,
        acceptedTerms,
        inviteToken,
        deferInviteAccept: Boolean(inviteToken),
      });

      if (res.requiresEmailVerification) {
        setVerificationPendingEmail(cleanEmail);
        notify('Account created! Please check your email to verify your address.', 'success');
        return;
      }

      notify('Welcome to 24 Little Moments! Your family account is ready.', 'success');
      await onRegistered({
        user: res.user,
        requiresEmailVerification: false,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col justify-center items-center px-4 py-10 relative overflow-hidden"
      style={{ backgroundColor: 'var(--app-background)' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-56"
        style={{
          background: 'linear-gradient(to bottom, var(--app-primary-soft), transparent)',
        }}
      />

      <div className="w-full max-w-md relative z-10">
        <button
          type="button"
          onClick={onBackHome}
          className="mb-6 inline-flex items-center gap-2 text-sm transition-colors min-h-[44px]"
          style={{ color: 'var(--app-muted)' }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to 24 Little Moments</span>
        </button>

        <div className="app-surface p-7 sm:p-9">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div
              className="w-11 h-11 rounded-2xl border flex items-center justify-center"
              style={{
                backgroundColor: 'var(--app-primary-soft)',
                borderColor: 'var(--app-border)',
                color: 'var(--app-primary)',
              }}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <span className="font-serif-display text-lg" style={{ color: 'var(--app-primary)' }}>
              24 Little Moments
            </span>
          </div>

          <h1
            className="font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Create Your Family Account
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--app-muted)' }}>
            {inviteToken
              ? 'Create your account to return to your family invitation and enter the private calendar.'
              : 'Start preserving your little moments.'}
          </p>

          {inviteToken && !verificationPendingEmail && (
            <div
              className="mt-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--app-primary-soft)',
                borderColor: 'var(--app-border)',
                color: 'var(--app-text)',
              }}
            >
              Your private invitation link is saved and will open right after registration.
            </div>
          )}

          {verificationPendingEmail ? (
            <div className="mt-6 space-y-5">
              <div
                className="rounded-2xl border p-5 space-y-2"
                style={{
                  backgroundColor: 'var(--app-background)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <div
                  className="flex items-center gap-2 font-medium text-sm"
                  style={{ color: 'var(--app-success)' }}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirm Your Email Address</span>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                  We sent a verification link to{' '}
                  <strong style={{ color: 'var(--app-text)' }}>{verificationPendingEmail}</strong>.
                  Please verify your email, then sign in to access your private family calendar.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateLogin}
                className="app-btn-primary w-full min-h-[46px] px-5 py-2.5 text-sm font-medium"
              >
                Continue to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="signup-name"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--app-text)' }}
                >
                  Full Name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Maria Ionescu"
                  autoComplete="name"
                  className="app-input w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="signup-email"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--app-text)' }}
                >
                  Email Address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="maria@family.com"
                  autoComplete="email"
                  className="app-input w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="signup-password"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--app-text)' }}
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    className="app-input w-full min-h-[44px] pl-4 pr-11 py-2.5 text-base sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center"
                    style={{ color: 'var(--app-muted)' }}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Password Strength Indicator */}
                <div className="mt-2 space-y-1">
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className="h-1 rounded-full transition-colors"
                        style={{
                          backgroundColor:
                            strength.score >= step
                              ? strength.score === 1
                                ? 'var(--app-error)'
                                : strength.score === 2
                                ? 'var(--app-warning)'
                                : strength.score === 3
                                ? 'var(--app-primary)'
                                : 'var(--app-success)'
                              : 'var(--app-border)',
                        }}
                      />
                    ))}
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--app-muted)' }}>
                    Password strength:{' '}
                    <span className="font-medium" style={{ color: 'var(--app-text)' }}>
                      {strength.label}
                    </span>
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-confirm"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--app-text)' }}
                >
                  Confirm Password
                </label>
                <input
                  id="signup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  className="app-input w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm"
                />
              </div>

              <label
                className="flex items-start gap-2.5 text-xs cursor-pointer leading-relaxed pt-1"
                style={{ color: 'var(--app-muted)' }}
              >
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded shrink-0"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
                <span>
                  I agree to the private family terms and privacy guidelines. Family photographs remain strictly private and never indexed.
                </span>
              </label>

              {error && (
                <p
                  className="text-xs rounded-xl px-3.5 py-2.5 border"
                  style={{
                    backgroundColor: 'var(--app-error-soft)',
                    borderColor: 'var(--app-error)',
                    color: 'var(--app-error)',
                  }}
                  role="alert"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="app-btn-primary w-full min-h-[46px] px-5 py-2.5 text-sm font-medium disabled:opacity-60"
              >
                {loading ? 'Creating Account...' : 'Create Family Account'}
              </button>
            </form>
          )}

          <div
            className="mt-6 pt-5 border-t flex items-center justify-between text-xs"
            style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
          >
            <span>Already have an account?</span>
            <button
              type="button"
              onClick={onNavigateLogin}
              className="font-medium transition-colors"
              style={{ color: 'var(--app-primary)' }}
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
