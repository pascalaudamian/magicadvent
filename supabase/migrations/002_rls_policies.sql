-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 002: Strict Row Level Security (RLS) Policies
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitation_links ENABLE ROW LEVEL SECURITY;

-- Helper function: verifies the caller is an authenticated admin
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

-- -----------------------------------------------------------------------------
-- profiles policies
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- calendars policies
-- -----------------------------------------------------------------------------
-- Public visitors can read active calendar metadata (excluding sensitive password hash via backend view/select)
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

-- -----------------------------------------------------------------------------
-- calendar_days policies
-- CRITICAL SECURITY RULE:
-- Public visitors may ONLY read rows that are:
--   1. status = 'published'
--   2. scheduled_date <= current date in calendar's configured timezone
--   3. calendar is active, public_calendar_enabled, and access_mode = 'public'
-- Future photographs and unpublished drafts are NEVER returned by Supabase queries.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read unlocked published days only" ON public.calendar_days;
CREATE POLICY "Public can read unlocked published days only"
  ON public.calendar_days
  FOR SELECT
  TO anon, authenticated
  USING (
    status = 'published'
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

-- -----------------------------------------------------------------------------
-- settings policies
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins manage settings" ON public.settings;
CREATE POLICY "Admins manage settings"
  ON public.settings
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- invitation_links policies
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins manage invitation links" ON public.invitation_links;
CREATE POLICY "Admins manage invitation links"
  ON public.invitation_links
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
