import { useState } from 'react';
import {
  ArrowRight,
  CalendarHeart,
  Images,
  Lock,
  Palette,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';

const HERO_KEEPSAKE_IMAGE = '/src/assets/images/hero_christmas_keepsake_1796115383770.jpg';
const ORNAMENT_DETAIL_IMAGE = '/src/assets/images/ornament_ribbon_detail_1796115385220.jpg';

interface PlatformLandingPageProps {
  isAuthenticated: boolean;
  onSignIn: () => void;
  onSignUp: () => void;
  onOpenWorkspace: () => void;
}

export function PlatformLandingPage({
  isAuthenticated,
  onSignIn,
  onSignUp,
  onOpenWorkspace,
}: PlatformLandingPageProps) {
  const [heroImgError, setHeroImgError] = useState(false);
  const [ornamentImgError, setOrnamentImgError] = useState(false);

  return (
    <div className="relative z-20">
      {/* 1. Editorial Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-12 sm:pt-14 sm:pb-18">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p
              className="text-xs sm:text-sm font-medium tracking-wider uppercase"
              style={{ color: 'var(--app-primary)' }}
            >
              24 Little Moments · Private Family Keepsakes
            </p>

            <h1
              className="mt-3 font-serif-display text-4xl sm:text-5xl lg:text-[3.5rem] font-medium leading-[1.08] tracking-tight"
              style={{ color: 'var(--app-text)', textWrap: 'balance' }}
            >
              Create Your Little Christmas Memories
            </h1>

            <p
              className="mt-4 text-base sm:text-xl font-medium leading-relaxed"
              style={{ color: 'var(--app-text)' }}
            >
              Make every December moment special with your own personalized Advent Calendar and
              Memory Wall.
            </p>

            <p
              className="mt-3 text-sm sm:text-base leading-relaxed max-w-xl"
              style={{ color: 'var(--app-muted)' }}
            >
              Create beautiful family memories, share special moments with the people you love,
              and celebrate every milestone together.
            </p>

            <div className="mt-7 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="app-btn-primary w-full sm:w-auto min-h-[48px] px-6 py-3 text-sm font-medium flex items-center justify-center gap-2.5 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Open My Workspace</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onSignUp}
                    className="app-btn-primary w-full sm:w-auto min-h-[48px] px-6 py-3 text-sm font-medium flex items-center justify-center gap-2.5 whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>Create Your Account</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="app-btn-secondary w-full sm:w-auto min-h-[48px] px-6 py-3 text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <span>Sign In</span>
                  </button>
                </>
              )}
            </div>

            <div
              className="mt-6 pt-5 border-t flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
              style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--app-primary)' }} />
                Private by invitation only
              </span>
              <span>Your own personal workspace</span>
              <span>Never publicly indexed</span>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="app-surface relative w-full overflow-hidden aspect-[16/11] sm:aspect-[4/3] lg:aspect-auto lg:min-h-[400px] lg:h-full">
              {!heroImgError ? (
                <img
                  src={HERO_KEEPSAKE_IMAGE}
                  alt="Festive holiday keepsake arrangement with warm wool blanket and brass ornament"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex flex-col items-center justify-center p-8 text-center"
                  style={{ backgroundColor: 'var(--app-surface)' }}
                >
                  <svg
                    width="52"
                    height="52"
                    viewBox="0 0 48 48"
                    fill="none"
                    aria-hidden="true"
                    className="mb-4"
                    style={{ color: 'var(--app-primary)' }}
                  >
                    <path
                      d="M24 4L27.5 18.5L42 22L27.5 25.5L24 40L20.5 25.5L6 22L20.5 18.5L24 4Z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <p
                    className="font-serif-display text-3xl font-medium"
                    style={{ color: 'var(--app-text)' }}
                  >
                    24 Little Moments
                  </p>
                  <p className="mt-1.5 text-sm max-w-xs" style={{ color: 'var(--app-muted)' }}>
                    Private digital Advent Calendars and Memory Walls built for your family.
                  </p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent p-5 sm:p-7">
                <p className="font-handwritten text-2xl sm:text-3xl text-white/95">
                  Twenty-four December mornings, wrapped with care
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Core Platform Features */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="max-w-2xl mb-8">
          <p
            className="text-xs font-medium uppercase tracking-wider"
            style={{ color: 'var(--app-primary)' }}
          >
            Built for Every Family
          </p>
          <h2
            className="mt-1.5 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Everything you need for private seasonal storytelling
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <article className="app-surface p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div
                className="w-11 h-11 rounded-2xl border flex items-center justify-center mb-5"
                style={{
                  backgroundColor: 'var(--app-primary-soft)',
                  borderColor: 'var(--app-border)',
                  color: 'var(--app-primary)',
                }}
              >
                <CalendarHeart className="w-5 h-5" />
              </div>
              <h3
                className="font-serif-display text-2xl font-medium"
                style={{ color: 'var(--app-text)' }}
              >
                Personal Advent Calendars
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                Design your own 24-day countdown with scheduled daily photograph reveals, personal
                notes, holiday music, and timezone-aware door unlocking.
              </p>
            </div>
            <p className="mt-5 text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Create multiple calendars in your workspace
            </p>
          </article>

          <article className="app-surface p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div
                className="w-11 h-11 rounded-2xl border flex items-center justify-center mb-5"
                style={{
                  backgroundColor: 'var(--app-primary-soft)',
                  borderColor: 'var(--app-border)',
                  color: 'var(--app-primary)',
                }}
              >
                <Images className="w-5 h-5" />
              </div>
              <h3
                className="font-serif-display text-2xl font-medium"
                style={{ color: 'var(--app-text)' }}
              >
                Standalone Memory Walls
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                Gather milestones, winter portraits, and family keepsakes year-round using
                chronological timelines, masonry collages, or clean galleries.
              </p>
            </div>
            <p className="mt-5 text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Independent collections &amp; co-curator roles
            </p>
          </article>

          <article className="app-surface p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div
                className="w-11 h-11 rounded-2xl border flex items-center justify-center mb-5"
                style={{
                  backgroundColor: 'var(--app-primary-soft)',
                  borderColor: 'var(--app-border)',
                  color: 'var(--app-primary)',
                }}
              >
                <Users className="w-5 h-5" />
              </div>
              <h3
                className="font-serif-display text-2xl font-medium"
                style={{ color: 'var(--app-text)' }}
              >
                Private Family Invitations
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed" style={{ color: 'var(--app-muted)' }}>
                Share access securely with grandparents and loved ones using single-use or
                unlimited invitation links with instant revocation and viewer or editor roles.
              </p>
            </div>
            <p className="mt-5 text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Zero public exposure before acceptance
            </p>
          </article>
        </div>
      </section>

      {/* 3. Custom Themes & Privacy Architecture */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="app-surface overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5 relative min-h-[240px]">
            {!ornamentImgError ? (
              <img
                src={ORNAMENT_DETAIL_IMAGE}
                alt="Gold star ornament tied with an ivory silk ribbon"
                referrerPolicy="no-referrer"
                onError={() => setOrnamentImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div
                className="w-full h-full flex items-center justify-center p-10"
                style={{ backgroundColor: 'var(--app-primary-soft)' }}
              >
                <Palette className="w-10 h-10" style={{ color: 'var(--app-primary)' }} />
              </div>
            )}
          </div>

          <div className="lg:col-span-7 p-7 sm:p-10 lg:p-12 flex flex-col justify-center">
            <p
              className="text-xs font-medium uppercase tracking-wider"
              style={{ color: 'var(--app-primary)' }}
            >
              Themes &amp; Strict Privacy
            </p>
            <h2
              className="mt-2 font-serif-display text-3xl sm:text-4xl font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              Curated themes for every story, strictly private by design
            </h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed" style={{ color: 'var(--app-muted)' }}>
              Choose from handcrafted visual styles—from Elegant Christmas and Scandinavian Cozy
              to Midnight Christmas and Winter Magic—or upload your own desktop and mobile
              backgrounds. Your photographs, titles, and family details remain hidden from search
              engines and anonymous visitors.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="app-btn-primary min-h-[44px] px-6 py-2.5 text-sm font-medium inline-flex items-center gap-2"
                >
                  <span>Go to My Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onSignUp}
                    className="app-btn-primary min-h-[44px] px-6 py-2.5 text-sm font-medium inline-flex items-center gap-2"
                  >
                    <span>Start Your Calendar</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="app-btn-secondary min-h-[44px] px-5 py-2.5 text-sm font-medium"
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
