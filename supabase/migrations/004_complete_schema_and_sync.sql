-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 004: Complete Idempotent Schema, Missing Sync Functions,
--                Column-Level Security, Auth Trigger, Seed & Storage Sync
-- Safe to run on a fresh database OR on top of migrations 001–003.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Tables (Idempotent creation + missing column backfill)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'visitor' CHECK (role IN ('admin', 'visitor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS public.settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_calendar_setting_key UNIQUE (calendar_id, setting_key)
);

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

-- Ensure any missing columns are added safely on pre-existing tables
ALTER TABLE public.calendars
  ADD COLUMN IF NOT EXISTS baby_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS calendar_title TEXT NOT NULL DEFAULT '24 Little Moments',
  ADD COLUMN IF NOT EXISTS calendar_year INTEGER NOT NULL DEFAULT 2026,
  ADD COLUMN IF NOT EXISTS start_date DATE NOT NULL DEFAULT DATE '2026-12-01',
  ADD COLUMN IF NOT EXISTS end_date DATE NOT NULL DEFAULT DATE '2026-12-24',
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Europe/Bucharest',
  ADD COLUMN IF NOT EXISTS total_days INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS hero_title TEXT NOT NULL DEFAULT 'A Little Surprise Every Day',
  ADD COLUMN IF NOT EXISTS hero_subtitle TEXT NOT NULL DEFAULT '24 days. 24 little memories. One beautiful story.',
  ADD COLUMN IF NOT EXISTS countdown_visible BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS music_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS snow_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS public_calendar_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS family_password_hash TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.calendar_days
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_path TEXT,
  ADD COLUMN IF NOT EXISTS file_hash TEXT,
  ADD COLUMN IF NOT EXISTS photo_title TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS caption TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'empty',
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- -----------------------------------------------------------------------------
-- 2. Indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_calendars_active ON public.calendars(is_active);
CREATE INDEX IF NOT EXISTS idx_calendar_days_calendar_status_date
  ON public.calendar_days(calendar_id, status, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_calendar_days_file_hash
  ON public.calendar_days(calendar_id, file_hash)
  WHERE file_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invitation_links_calendar
  ON public.invitation_links(calendar_id, revoked);

-- -----------------------------------------------------------------------------
-- 3. Trigger & Utility Functions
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

-- Automatically create a profile row when a user is added to auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  VALUES (NEW.id, COALESCE(NEW.email, ''), 'visitor')
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Admin helper for SQL Editor promotion (restricted from anon/authenticated)
CREATE OR REPLACE FUNCTION public.promote_admin_by_email(p_email TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  SELECT id, email, 'admin'
  FROM auth.users
  WHERE lower(email) = lower(trim(p_email))
  ON CONFLICT (id) DO UPDATE
    SET role = 'admin',
        email = EXCLUDED.email;
END;
$$;

REVOKE ALL ON FUNCTION public.promote_admin_by_email(TEXT) FROM PUBLIC, anon, authenticated;

-- Admin check used in RLS policies
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
  );
$$;

-- Server-side timezone unlock check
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

-- Sync calendar_days rows (1..total_days) whenever start_date or total_days changes
CREATE OR REPLACE FUNCTION public.sync_calendar_days(p_calendar_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start DATE;
  v_total INTEGER;
  v_day INTEGER;
BEGIN
  SELECT start_date, total_days
  INTO v_start, v_total
  FROM public.calendars
  WHERE id = p_calendar_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  FOR v_day IN 1..v_total LOOP
    INSERT INTO public.calendar_days (calendar_id, day_number, scheduled_date, status)
    VALUES (p_calendar_id, v_day, v_start + (v_day - 1), 'empty')
    ON CONFLICT (calendar_id, day_number) DO UPDATE
      SET scheduled_date = EXCLUDED.scheduled_date;
  END LOOP;

  DELETE FROM public.calendar_days
  WHERE calendar_id = p_calendar_id
    AND day_number > v_total;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Row Level Security & Column-Level Protection
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitation_links ENABLE ROW LEVEL SECURITY;

-- Protect sensitive family_password_hash column from direct anon/client reads
REVOKE SELECT ON public.calendars FROM anon, authenticated;
GRANT SELECT (
  id,
  baby_name,
  calendar_title,
  calendar_year,
  start_date,
  end_date,
  timezone,
  total_days,
  hero_title,
  hero_subtitle,
  countdown_visible,
  music_enabled,
  snow_enabled,
  public_calendar_enabled,
  access_mode,
  is_active,
  created_at,
  updated_at
) ON public.calendars TO anon, authenticated;

-- Profiles policies
DROP POLICY IF EXISTS "Admins can read own profile" ON public.profiles;
CREATE POLICY "Admins can read own profile"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Admins can manage profiles" ON public.profiles;
CREATE POLICY "Admins can manage profiles"
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Calendars policies
DROP POLICY IF EXISTS "Public can read active public calendar metadata" ON public.calendars;
CREATE POLICY "Public can read active public calendar metadata"
  ON public.calendars
  FOR SELECT
  TO anon, authenticated
  USING (is_active = TRUE AND public_calendar_enabled = TRUE AND access_mode = 'public');

DROP POLICY IF EXISTS "Admins have full access to calendars" ON public.calendars;
CREATE POLICY "Admins have full access to calendars"
  ON public.calendars
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Calendar days policies (enforces timezone-aware scheduled_date + published/scheduled status)
DROP POLICY IF EXISTS "Public can read unlocked published days only" ON public.calendar_days;
CREATE POLICY "Public can read unlocked published days only"
  ON public.calendar_days
  FOR SELECT
  TO anon, authenticated
  USING (
    status IN ('published', 'scheduled')
    AND EXISTS (
      SELECT 1
      FROM public.calendars c
      WHERE c.id = calendar_days.calendar_id
        AND c.is_active = TRUE
        AND c.public_calendar_enabled = TRUE
        AND c.access_mode = 'public'
        AND calendar_days.scheduled_date <= (now() AT TIME ZONE COALESCE(NULLIF(c.timezone, ''), 'Europe/Bucharest'))::date
    )
  );

DROP POLICY IF EXISTS "Admins have full access to calendar_days" ON public.calendar_days;
CREATE POLICY "Admins have full access to calendar_days"
  ON public.calendar_days
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Settings & Invitation Links policies
DROP POLICY IF EXISTS "Admins manage settings" ON public.settings;
CREATE POLICY "Admins manage settings"
  ON public.settings
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage invitation links" ON public.invitation_links;
CREATE POLICY "Admins manage invitation links"
  ON public.invitation_links
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 5. Safe Public Calendar View (Excludes family_password_hash explicitly)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_calendar_view
WITH (security_invoker = true) AS
SELECT
  id,
  baby_name,
  calendar_title,
  calendar_year,
  start_date,
  end_date,
  timezone,
  total_days,
  hero_title,
  hero_subtitle,
  countdown_visible,
  music_enabled,
  snow_enabled,
  public_calendar_enabled,
  access_mode,
  is_active
FROM public.calendars
WHERE is_active = TRUE;

GRANT SELECT ON public.public_calendar_view TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. Private Storage Bucket & Admin Storage Policies
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'advent-photos',
  'advent-photos',
  FALSE,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 15728640,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "Admins can upload advent photos" ON storage.objects;
CREATE POLICY "Admins can upload advent photos"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'advent-photos' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can update advent photos" ON storage.objects;
CREATE POLICY "Admins can update advent photos"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'advent-photos' AND public.is_admin())
  WITH CHECK (bucket_id = 'advent-photos' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can delete advent photos" ON storage.objects;
CREATE POLICY "Admins can delete advent photos"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'advent-photos' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can read all advent photos" ON storage.objects;
CREATE POLICY "Admins can read all advent photos"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'advent-photos' AND public.is_admin());

-- -----------------------------------------------------------------------------
-- 7. Initial Calendar & 24-Day Idempotent Seed
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_cal_id UUID;
BEGIN
  SELECT id INTO v_cal_id
  FROM public.calendars
  WHERE is_active = TRUE
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_cal_id IS NULL THEN
    INSERT INTO public.calendars (
      baby_name,
      calendar_title,
      calendar_year,
      start_date,
      end_date,
      timezone,
      total_days,
      hero_title,
      hero_subtitle,
      countdown_visible,
      music_enabled,
      snow_enabled,
      public_calendar_enabled,
      access_mode,
      is_active
    )
    VALUES (
      '',
      '24 Little Moments',
      2026,
      DATE '2026-12-01',
      DATE '2026-12-24',
      'Europe/Bucharest',
      24,
      'A Little Surprise Every Day',
      '24 days. 24 little memories. One beautiful story.',
      TRUE,
      TRUE,
      TRUE,
      TRUE,
      'public',
      TRUE
    )
    RETURNING id INTO v_cal_id;
  END IF;

  PERFORM public.sync_calendar_days(v_cal_id);

  INSERT INTO public.settings (calendar_id, setting_key, setting_value)
  VALUES
    (v_cal_id, 'atmosphere', '{"snow_enabled": true, "music_enabled": true}'::jsonb),
    (v_cal_id, 'privacy', '{"robots": "noindex, nofollow"}'::jsonb)
  ON CONFLICT (calendar_id, setting_key) DO NOTHING;
END;
$$;

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
