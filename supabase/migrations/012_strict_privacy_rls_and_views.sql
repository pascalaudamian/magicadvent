-- =============================================================================
-- 24 Little Moments
-- Migration 012: Strict Privacy RLS & Anonymous View Hardening
-- Idempotent & non-destructive:
--   - Preserves all users, calendars, Memory Walls, days, photos, themes,
--     invitations, and memberships.
--   - Revokes anonymous SELECT access from public.public_calendar_view so no
--     unauthenticated client can ever read calendar titles or baby names directly.
--   - Ensures no anonymous SELECT policies exist on private tables.
-- =============================================================================

-- 1. Lock down public_calendar_view so anon cannot query any calendar metadata
DO $$
BEGIN
  IF to_regclass('public.public_calendar_view') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.public_calendar_view SET (security_invoker = true)';
    EXECUTE 'REVOKE ALL ON public.public_calendar_view FROM anon';
    EXECUTE 'REVOKE SELECT ON public.public_calendar_view FROM anon';
    EXECUTE 'GRANT SELECT ON public.public_calendar_view TO authenticated';
  END IF;
END;
$$;

-- 2. Drop any legacy anonymous SELECT policies if still present
DROP POLICY IF EXISTS "Public can read active public calendar metadata" ON public.calendars;
DROP POLICY IF EXISTS "Public can read unlocked published days only" ON public.calendar_days;

-- 3. Ensure RLS stays enabled on every private resource table
ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.calendar_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.calendar_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.family_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.calendar_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.memory_walls ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.memory_wall_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.memory_wall_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.activity_logs ENABLE ROW LEVEL SECURITY;

-- 4. Keep authenticated-only SELECT policy on calendars & calendar_days strict
DROP POLICY IF EXISTS "Authorized members or public can read calendar metadata" ON public.calendars;
CREATE POLICY "Authorized members can read own or shared calendar metadata"
  ON public.calendars
  FOR SELECT
  TO authenticated
  USING (public.has_calendar_access(id));

NOTIFY pgrst, 'reload schema';
