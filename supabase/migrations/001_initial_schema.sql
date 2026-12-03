-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 001: Core Database Schema, Relationships, Indexes & Triggers
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Profiles (Admin roles linked to auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'visitor' CHECK (role IN ('admin', 'visitor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- -----------------------------------------------------------------------------
-- 2. Calendars (Configuration & presentation metadata)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  baby_name TEXT NOT NULL DEFAULT '',
  calendar_title TEXT NOT NULL DEFAULT '24 Little Moments',
  calendar_year INTEGER NOT NULL DEFAULT 2026 CHECK (calendar_year >= 2020 AND calendar_year <= 2100),
  start_date DATE NOT NULL DEFAULT DATE '2026-12-01',
  end_date DATE NOT NULL DEFAULT DATE '2026-12-24',
  timezone TEXT NOT NULL DEFAULT 'Europe/Bucharest',
  total_days INTEGER NOT NULL DEFAULT 24 CHECK (total_days >= 1 AND total_days <= 31),
  hero_title TEXT NOT NULL DEFAULT 'A Little Surprise Every Day',
  hero_subtitle TEXT NOT NULL DEFAULT '24 days. 24 little memories. One beautiful story.',
  countdown_visible BOOLEAN NOT NULL DEFAULT TRUE,
  music_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  snow_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  public_calendar_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  access_mode TEXT NOT NULL DEFAULT 'public' CHECK (access_mode IN ('public', 'password', 'invite')),
  family_password_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. Calendar Days (1..24 doors)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number >= 1 AND day_number <= 31),
  scheduled_date DATE NOT NULL,
  storage_path TEXT,
  thumbnail_path TEXT,
  file_hash TEXT,
  photo_title TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'empty' CHECK (status IN ('empty', 'draft', 'scheduled', 'published')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_calendar_day_number UNIQUE (calendar_id, day_number)
);

CREATE INDEX IF NOT EXISTS idx_calendar_days_calendar_status_date
  ON public.calendar_days(calendar_id, status, scheduled_date);

-- -----------------------------------------------------------------------------
-- 4. Settings (Key-Value extensible preferences)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_calendar_setting_key UNIQUE (calendar_id, setting_key)
);

-- -----------------------------------------------------------------------------
-- 5. Family Invitation Links (Hashed revocable invite tokens)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invitation_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Family Invitation',
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invitation_links_calendar ON public.invitation_links(calendar_id, revoked);

-- -----------------------------------------------------------------------------
-- Automatic updated_at trigger
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_calendars_updated_at ON public.calendars;
CREATE TRIGGER trg_calendars_updated_at
  BEFORE UPDATE ON public.calendars
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_calendar_days_updated_at ON public.calendar_days;
CREATE TRIGGER trg_calendar_days_updated_at
  BEFORE UPDATE ON public.calendar_days
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_settings_updated_at ON public.settings;
CREATE TRIGGER trg_settings_updated_at
  BEFORE UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Helper: Server-side timezone unlock check
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_calendar_day_unlocked(p_calendar_id UUID, p_scheduled_date DATE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.calendars c
    WHERE c.id = p_calendar_id
      AND c.is_active = TRUE
      AND c.public_calendar_enabled = TRUE
      AND p_scheduled_date <= (now() AT TIME ZONE COALESCE(NULLIF(c.timezone, ''), 'Europe/Bucharest'))::date
  );
$$;
