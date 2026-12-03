-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 005: Complete Auth Profiles, Private Family Invitations,
--                Calendar Members RBAC, Activity Logs & Strict Privacy RLS
-- Idempotent & non-destructive: preserves all existing calendars, days & photos.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Upgrade profiles table (Preserve existing rows & admin roles)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS full_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Expand role constraint to support admin, parent, family_member, visitor
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.profiles'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%role%';

  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', v_constraint);
  END IF;
END;
$$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'parent', 'family_member', 'visitor'));

ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'family_member';

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Public sign-ups NEVER receive admin role automatically
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
BEGIN
  v_full_name := COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), '');
  INSERT INTO public.profiles (id, full_name, email, role)
  VALUES (NEW.id, v_full_name, COALESCE(NEW.email, ''), 'family_member')
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = CASE
          WHEN EXCLUDED.full_name <> '' THEN EXCLUDED.full_name
          ELSE public.profiles.full_name
        END;
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Family Invitations Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.family_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  invited_name TEXT NOT NULL DEFAULT '',
  invited_email TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
  expires_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  max_uses INTEGER NOT NULL DEFAULT 10 CHECK (max_uses >= 1),
  use_count INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0),
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_family_invitations_calendar_status
  ON public.family_invitations(calendar_id, status);
CREATE INDEX IF NOT EXISTS idx_family_invitations_token_hash
  ON public.family_invitations(token_hash);
CREATE INDEX IF NOT EXISTS idx_family_invitations_email
  ON public.family_invitations(invited_email)
  WHERE invited_email <> '';

-- Migrate any existing legacy invitation_links safely without overwriting
INSERT INTO public.family_invitations (
  calendar_id,
  invited_name,
  token_hash,
  token_prefix,
  status,
  revoked_at,
  accepted_at,
  last_used_at,
  use_count,
  created_at
)
SELECT
  il.calendar_id,
  il.label,
  il.token_hash,
  il.token_prefix,
  CASE
    WHEN il.revoked THEN 'revoked'
    WHEN il.last_used_at IS NOT NULL THEN 'accepted'
    ELSE 'pending'
  END,
  CASE WHEN il.revoked THEN now() ELSE NULL END,
  il.last_used_at,
  il.last_used_at,
  CASE WHEN il.last_used_at IS NOT NULL THEN 1 ELSE 0 END,
  il.created_at
FROM public.invitation_links il
ON CONFLICT (token_hash) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Calendar Members Table (Tracks active / revoked family & parent access)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  invitation_id UUID REFERENCES public.family_invitations(id) ON DELETE SET NULL,
  member_name TEXT NOT NULL DEFAULT '',
  member_email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'family_member' CHECK (role IN ('admin', 'parent', 'family_member')),
  access_status TEXT NOT NULL DEFAULT 'active' CHECK (access_status IN ('pending', 'active', 'revoked', 'expired')),
  last_access_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calendar_members_calendar_status
  ON public.calendar_members(calendar_id, access_status);
CREATE INDEX IF NOT EXISTS idx_calendar_members_user
  ON public.calendar_members(user_id)
  WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_members_invitation
  ON public.calendar_members(invitation_id)
  WHERE invitation_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. Activity Logs Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  calendar_id UUID NOT NULL REFERENCES public.calendars(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_calendar_created
  ON public.activity_logs(calendar_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. RLS & Helper Functions for Private Invitation-Only Calendar Access
-- -----------------------------------------------------------------------------
ALTER TABLE public.family_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Prevent non-admin users from changing their own role via profiles
DROP POLICY IF EXISTS "Users can update own full_name" ON public.profiles;
CREATE POLICY "Users can update own full_name"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
  );

-- Helper: check if authenticated user is an active member/parent/admin of a calendar
CREATE OR REPLACE FUNCTION public.has_calendar_access(p_calendar_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR EXISTS (
    SELECT 1
    FROM public.calendar_members cm
    WHERE cm.calendar_id = p_calendar_id
      AND cm.user_id = auth.uid()
      AND cm.access_status = 'active'
      AND cm.revoked_at IS NULL
  );
$$;

-- Strict RLS on family_invitations (admins only — hashes are never readable by anon/family)
DROP POLICY IF EXISTS "Admins manage family invitations" ON public.family_invitations;
CREATE POLICY "Admins manage family invitations"
  ON public.family_invitations
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Strict RLS on calendar_members
DROP POLICY IF EXISTS "Admins manage calendar members" ON public.calendar_members;
CREATE POLICY "Admins manage calendar members"
  ON public.calendar_members
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Members can view own membership" ON public.calendar_members;
CREATE POLICY "Members can view own membership"
  ON public.calendar_members
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Strict RLS on activity_logs
DROP POLICY IF EXISTS "Admins manage activity logs" ON public.activity_logs;
CREATE POLICY "Admins manage activity logs"
  ON public.activity_logs
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Tighten calendars & calendar_days SELECT policies so private invite-only calendars
-- cannot be queried directly by anonymous clients
DROP POLICY IF EXISTS "Public can read active public calendar metadata" ON public.calendars;
CREATE POLICY "Authorized members or public can read calendar metadata"
  ON public.calendars
  FOR SELECT
  TO authenticated
  USING (public.has_calendar_access(id));

DROP POLICY IF EXISTS "Public can read unlocked published days only" ON public.calendar_days;
CREATE POLICY "Authorized members can read unlocked published days only"
  ON public.calendar_days
  FOR SELECT
  TO authenticated
  USING (
    status IN ('published', 'scheduled')
    AND public.has_calendar_access(calendar_id)
    AND EXISTS (
      SELECT 1
      FROM public.calendars c
      WHERE c.id = calendar_days.calendar_id
        AND c.is_active = TRUE
        AND c.public_calendar_enabled = TRUE
        AND calendar_days.scheduled_date <= (now() AT TIME ZONE COALESCE(NULLIF(c.timezone, ''), 'Europe/Bucharest'))::date
    )
  );

-- Switch default public calendar access_mode to invite-only while preserving all calendar content/days/photos
UPDATE public.calendars
SET access_mode = 'invite'
WHERE access_mode = 'public';

NOTIFY pgrst, 'reload schema';
