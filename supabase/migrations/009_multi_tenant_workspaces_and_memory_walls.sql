-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 009: True Multi-Tenant Personal Workspaces, Standalone Memory Walls,
--                Resource-Level Roles (owner/editor/viewer) & Strict RLS
-- Idempotent & non-destructive: preserves ALL existing users, calendars,
-- photos, invitations, memberships, themes, and settings.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Extend public.calendars for multi-tenant personal ownership & lifecycle
-- -----------------------------------------------------------------------------
ALTER TABLE public.calendars
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

-- Sync owner_id <-> owner_user_id safely without overwriting existing owners
UPDATE public.calendars
SET owner_user_id = COALESCE(owner_user_id, owner_id),
    owner_id = COALESCE(owner_id, owner_user_id)
WHERE owner_user_id IS NULL OR owner_id IS NULL;

CREATE OR REPLACE FUNCTION public.sync_calendar_owner_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.owner_user_id IS NULL AND NEW.owner_id IS NOT NULL THEN
    NEW.owner_user_id := NEW.owner_id;
  ELSIF NEW.owner_id IS NULL AND NEW.owner_user_id IS NOT NULL THEN
    NEW.owner_id := NEW.owner_user_id;
  ELSIF TG_OP = 'UPDATE' AND NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    NEW.owner_id := NEW.owner_user_id;
  ELSIF TG_OP = 'UPDATE' AND NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    NEW.owner_user_id := NEW.owner_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_calendars_sync_owner ON public.calendars;
CREATE TRIGGER trg_calendars_sync_owner
  BEFORE INSERT OR UPDATE ON public.calendars
  FOR EACH ROW EXECUTE FUNCTION public.sync_calendar_owner_columns();

CREATE INDEX IF NOT EXISTS idx_calendars_owner_user_id
  ON public.calendars(owner_user_id)
  WHERE owner_user_id IS NOT NULL;

REVOKE SELECT ON public.calendars FROM anon, authenticated;
GRANT SELECT (
  id,
  owner_id,
  owner_user_id,
  baby_name,
  calendar_title,
  description,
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
  is_archived,
  created_at,
  updated_at
) ON public.calendars TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Extend public.calendar_members with resource_role & can_edit_content
-- -----------------------------------------------------------------------------
ALTER TABLE public.calendar_members
  ADD COLUMN IF NOT EXISTS can_edit_content BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS resource_role TEXT NOT NULL DEFAULT 'viewer';

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.calendar_members'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%resource_role%';

  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.calendar_members DROP CONSTRAINT %I', v_constraint);
  END IF;
END;
$$;

ALTER TABLE public.calendar_members
  ADD CONSTRAINT calendar_members_resource_role_check
  CHECK (resource_role IN ('owner', 'editor', 'viewer'));

UPDATE public.calendar_members
SET
  can_edit_content = CASE WHEN role IN ('admin', 'parent', 'editor') THEN TRUE ELSE can_edit_content END,
  resource_role = CASE
    WHEN role IN ('admin', 'parent', 'editor') THEN 'editor'
    ELSE 'viewer'
  END
WHERE resource_role = 'viewer' AND role IN ('admin', 'parent', 'editor');

-- -----------------------------------------------------------------------------
-- 3. Standalone Memory Walls & Entries Tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.memory_walls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  theme_id TEXT NOT NULL DEFAULT 'elegant-christmas',
  layout_style TEXT NOT NULL DEFAULT 'masonry'
    CHECK (layout_style IN ('grid', 'masonry', 'timeline')),
  background_type TEXT NOT NULL DEFAULT 'theme'
    CHECK (background_type IN ('theme', 'preset', 'image', 'solid', 'gradient', 'pattern')),
  background_preset_id TEXT,
  background_image_path TEXT,
  background_image_fallback_path TEXT,
  background_image_mobile_variant_path TEXT,
  mobile_background_image_path TEXT,
  mobile_background_image_fallback_path TEXT,
  use_same_background_on_mobile BOOLEAN NOT NULL DEFAULT TRUE,
  background_color TEXT NOT NULL DEFAULT '#FAF8F3',
  gradient_settings JSONB NOT NULL DEFAULT '{"angle":135,"colors":["#FAF8F3","#F2EAE0","#E8DED0"]}'::jsonb,
  background_position JSONB NOT NULL DEFAULT '{"size":"cover","alignment":"center center","repeat":"no-repeat","blur":0,"brightness":100,"contrast":100}'::jsonb,
  background_overlay JSONB NOT NULL DEFAULT '{"color":"#FAF8F3","opacity":0}'::jsonb,
  background_effects JSONB NOT NULL DEFAULT '{"enabled":true,"snow":true,"stars":false,"bokeh":false,"particles":false,"intensity":"subtle","pattern":"none","patternOpacity":12}'::jsonb,
  typography_settings JSONB NOT NULL DEFAULT '{"titleFont":"cormorant","bodyFont":"plus-jakarta","numberFont":"cormorant","titleSize":"lg","titleColor":"#51483F","subtitleColor":"#7B7065","accentColor":"#C4A477"}'::jsonb,
  tile_settings JSONB NOT NULL DEFAULT '{"cardBg":"#FFFFFF","lockedBg":"#F2ECE3","borderColor":"#E8DED0","borderWidth":1,"radius":"lg","shadow":"soft","numberColor":"#51483F","lockedNumberColor":"#8D8175","photoFrameStyle":"polaroid","buttonStyle":"rounded"}'::jsonb,
  custom_design_settings JSONB NOT NULL DEFAULT '{"decorativeAccents":"classic","headerStyle":"frosted","isDark":false}'::jsonb,
  access_mode TEXT NOT NULL DEFAULT 'invite'
    CHECK (access_mode IN ('public', 'password', 'invite')),
  public_wall_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_memory_walls_owner_user_id
  ON public.memory_walls(owner_user_id);

DROP TRIGGER IF EXISTS trg_memory_walls_updated_at ON public.memory_walls;
CREATE TRIGGER trg_memory_walls_updated_at
  BEFORE UPDATE ON public.memory_walls
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.memory_wall_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_wall_id UUID NOT NULL REFERENCES public.memory_walls(id) ON DELETE CASCADE,
  author_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  storage_path TEXT,
  thumbnail_path TEXT,
  file_hash TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_memory_wall_entries_wall_date
  ON public.memory_wall_entries(memory_wall_id, entry_date DESC, sort_order ASC);

DROP TRIGGER IF EXISTS trg_memory_wall_entries_updated_at ON public.memory_wall_entries;
CREATE TRIGGER trg_memory_wall_entries_updated_at
  BEFORE UPDATE ON public.memory_wall_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Support Memory Wall Invitations & Collaborator Memberships
-- -----------------------------------------------------------------------------
ALTER TABLE public.family_invitations
  ALTER COLUMN calendar_id DROP NOT NULL;

ALTER TABLE public.family_invitations
  ADD COLUMN IF NOT EXISTS resource_type TEXT NOT NULL DEFAULT 'calendar',
  ADD COLUMN IF NOT EXISTS memory_wall_id UUID REFERENCES public.memory_walls(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS invited_role TEXT NOT NULL DEFAULT 'viewer';

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.family_invitations'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) LIKE '%resource_type%'
        OR pg_get_constraintdef(oid) LIKE '%invited_role%'
        OR pg_get_constraintdef(oid) LIKE '%memory_wall_id%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.family_invitations DROP CONSTRAINT %I', v_constraint);
  END LOOP;
END;
$$;

ALTER TABLE public.family_invitations
  ADD CONSTRAINT family_invitations_resource_type_check
  CHECK (resource_type IN ('calendar', 'memory_wall'));

ALTER TABLE public.family_invitations
  ADD CONSTRAINT family_invitations_invited_role_check
  CHECK (invited_role IN ('viewer', 'editor'));

ALTER TABLE public.family_invitations
  ADD CONSTRAINT family_invitations_resource_target_check
  CHECK (calendar_id IS NOT NULL OR memory_wall_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_family_invitations_memory_wall
  ON public.family_invitations(memory_wall_id, status)
  WHERE memory_wall_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.memory_wall_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_wall_id UUID NOT NULL REFERENCES public.memory_walls(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  invitation_id UUID REFERENCES public.family_invitations(id) ON DELETE SET NULL,
  member_name TEXT NOT NULL DEFAULT '',
  member_email TEXT NOT NULL DEFAULT '',
  resource_role TEXT NOT NULL DEFAULT 'viewer'
    CHECK (resource_role IN ('owner', 'editor', 'viewer')),
  can_upload_photos BOOLEAN NOT NULL DEFAULT FALSE,
  can_customize_theme BOOLEAN NOT NULL DEFAULT FALSE,
  access_status TEXT NOT NULL DEFAULT 'active'
    CHECK (access_status IN ('pending', 'active', 'revoked', 'expired')),
  last_access_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_memory_wall_members_wall_status
  ON public.memory_wall_members(memory_wall_id, access_status);
CREATE INDEX IF NOT EXISTS idx_memory_wall_members_user
  ON public.memory_wall_members(user_id)
  WHERE user_id IS NOT NULL;

-- Make activity_logs calendar_id nullable & add memory_wall_id for Memory Wall audit logs
ALTER TABLE public.activity_logs
  ALTER COLUMN calendar_id DROP NOT NULL;

ALTER TABLE public.activity_logs
  ADD COLUMN IF NOT EXISTS memory_wall_id UUID REFERENCES public.memory_walls(id) ON DELETE CASCADE;

-- -----------------------------------------------------------------------------
-- 5. Updated Atomic Invitation Acceptance RPC (Supports Calendar & Memory Wall)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_family_invitation_atomic(
  p_token_hash TEXT,
  p_user_id UUID DEFAULT NULL,
  p_preferred_name TEXT DEFAULT NULL,
  p_profile_name TEXT DEFAULT NULL,
  p_user_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.family_invitations%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_clean_preferred TEXT;
  v_clean_profile TEXT;
  v_clean_email TEXT;
  v_existing_id UUID;
  v_existing_name TEXT;
  v_member_id UUID;
  v_member_name TEXT;
  v_member_email TEXT;
  v_target_role TEXT;
BEGIN
  SELECT *
  INTO v_inv
  FROM public.family_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVITE_INVALID');
  END IF;

  IF v_inv.revoked_at IS NOT NULL OR v_inv.status = 'revoked' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVITE_REVOKED');
  END IF;

  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= v_now THEN
    UPDATE public.family_invitations
    SET status = 'expired'
    WHERE id = v_inv.id;
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVITE_EXPIRED');
  END IF;

  IF v_inv.max_uses IS NOT NULL AND COALESCE(v_inv.use_count, 0) >= v_inv.max_uses THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVITE_EXHAUSTED');
  END IF;

  UPDATE public.family_invitations
  SET
    status = 'accepted',
    accepted_at = COALESCE(accepted_at, v_now),
    last_used_at = v_now,
    use_count = COALESCE(use_count, 0) + 1
  WHERE id = v_inv.id;

  v_clean_preferred := NULLIF(btrim(COALESCE(p_preferred_name, '')), '');
  v_clean_profile := NULLIF(btrim(COALESCE(p_profile_name, '')), '');
  v_clean_email := COALESCE(NULLIF(btrim(COALESCE(p_user_email, '')), ''), v_inv.invited_email, '');
  v_target_role := CASE WHEN v_inv.invited_role = 'editor' THEN 'editor' ELSE 'viewer' END;

  -- Memory Wall invitation path
  IF v_inv.resource_type = 'memory_wall' AND v_inv.memory_wall_id IS NOT NULL THEN
    IF p_user_id IS NOT NULL THEN
      SELECT id, member_name
      INTO v_existing_id, v_existing_name
      FROM public.memory_wall_members
      WHERE memory_wall_id = v_inv.memory_wall_id
        AND user_id = p_user_id
        AND revoked_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1;
    END IF;

    IF v_existing_id IS NOT NULL THEN
      v_member_id := v_existing_id;
      v_member_name := COALESCE(v_clean_preferred, v_clean_profile, NULLIF(btrim(COALESCE(v_existing_name, '')), ''), 'Family Member');
      v_member_email := v_clean_email;

      UPDATE public.memory_wall_members
      SET
        invitation_id = v_inv.id,
        last_access_at = v_now,
        member_name = v_member_name,
        member_email = CASE WHEN v_member_email <> '' THEN v_member_email ELSE member_email END,
        access_status = 'active'
      WHERE id = v_existing_id;
    ELSE
      v_member_name := COALESCE(v_clean_preferred, v_clean_profile, 'Family Member');
      v_member_email := v_clean_email;

      INSERT INTO public.memory_wall_members (
        memory_wall_id,
        user_id,
        invitation_id,
        member_name,
        member_email,
        resource_role,
        can_upload_photos,
        can_customize_theme,
        access_status,
        last_access_at
      )
      VALUES (
        v_inv.memory_wall_id,
        p_user_id,
        v_inv.id,
        v_member_name,
        v_member_email,
        v_target_role,
        v_target_role = 'editor',
        FALSE,
        'active',
        v_now
      )
      RETURNING id INTO v_member_id;
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'resource_type', 'memory_wall',
      'memory_wall_id', v_inv.memory_wall_id,
      'calendar_id', '',
      'invitation_id', v_inv.id,
      'member_id', v_member_id,
      'invited_name', v_member_name
    );
  END IF;

  -- Calendar invitation path
  IF p_user_id IS NOT NULL THEN
    SELECT id, member_name
    INTO v_existing_id, v_existing_name
    FROM public.calendar_members
    WHERE calendar_id = v_inv.calendar_id
      AND user_id = p_user_id
      AND revoked_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    v_member_id := v_existing_id;
    v_member_name := COALESCE(v_clean_preferred, v_clean_profile, NULLIF(btrim(COALESCE(v_existing_name, '')), ''), 'Family Member');
    v_member_email := v_clean_email;

    UPDATE public.calendar_members
    SET
      invitation_id = v_inv.id,
      last_access_at = v_now,
      member_name = v_member_name,
      member_email = CASE WHEN v_member_email <> '' THEN v_member_email ELSE member_email END,
      access_status = 'active'
    WHERE id = v_existing_id;
  ELSE
    v_member_name := COALESCE(v_clean_preferred, v_clean_profile, 'Family Member');
    v_member_email := v_clean_email;

    INSERT INTO public.calendar_members (
      calendar_id,
      user_id,
      invitation_id,
      member_name,
      member_email,
      role,
      resource_role,
      can_edit_content,
      access_status,
      last_access_at
    )
    VALUES (
      v_inv.calendar_id,
      p_user_id,
      v_inv.id,
      v_member_name,
      v_member_email,
      CASE WHEN v_target_role = 'editor' THEN 'editor' ELSE 'family_member' END,
      v_target_role,
      v_target_role = 'editor',
      'active',
      v_now
    )
    RETURNING id INTO v_member_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'resource_type', 'calendar',
    'calendar_id', v_inv.calendar_id,
    'memory_wall_id', '',
    'invitation_id', v_inv.id,
    'member_id', v_member_id,
    'invited_name', v_member_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_family_invitation_atomic(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_family_invitation_atomic(TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Multi-Tenant Ownership & Authorization Helpers + Strict RLS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_calendar_owner(p_calendar_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.calendars c
      WHERE c.id = p_calendar_id
        AND (c.owner_user_id = auth.uid() OR c.owner_id = auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM public.calendar_members cm
      WHERE cm.calendar_id = p_calendar_id
        AND cm.user_id = auth.uid()
        AND cm.access_status = 'active'
        AND cm.revoked_at IS NULL
        AND cm.resource_role = 'owner'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_calendar_editor(p_calendar_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_calendar_owner(p_calendar_id)
    OR EXISTS (
      SELECT 1
      FROM public.calendar_members cm
      WHERE cm.calendar_id = p_calendar_id
        AND cm.user_id = auth.uid()
        AND cm.access_status = 'active'
        AND cm.revoked_at IS NULL
        AND (cm.resource_role IN ('owner', 'editor') OR cm.can_edit_content = TRUE OR cm.role IN ('admin', 'parent', 'editor'))
    );
$$;

CREATE OR REPLACE FUNCTION public.can_customize_calendar(p_calendar_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_calendar_owner(p_calendar_id)
    OR EXISTS (
      SELECT 1
      FROM public.calendar_members cm
      WHERE cm.calendar_id = p_calendar_id
        AND cm.user_id = auth.uid()
        AND cm.access_status = 'active'
        AND cm.revoked_at IS NULL
        AND (cm.resource_role IN ('owner', 'editor') OR cm.role IN ('admin', 'parent', 'editor'))
        AND cm.can_customize_theme = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION public.has_calendar_access(p_calendar_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_calendar_owner(p_calendar_id)
    OR EXISTS (
      SELECT 1
      FROM public.calendar_members cm
      WHERE cm.calendar_id = p_calendar_id
        AND cm.user_id = auth.uid()
        AND cm.access_status = 'active'
        AND cm.revoked_at IS NULL
    );
$$;

CREATE OR REPLACE FUNCTION public.is_memory_wall_owner(p_wall_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.memory_walls mw
      WHERE mw.id = p_wall_id
        AND mw.owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.memory_wall_members mwm
      WHERE mwm.memory_wall_id = p_wall_id
        AND mwm.user_id = auth.uid()
        AND mwm.access_status = 'active'
        AND mwm.revoked_at IS NULL
        AND mwm.resource_role = 'owner'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_memory_wall_editor(p_wall_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_memory_wall_owner(p_wall_id)
    OR EXISTS (
      SELECT 1
      FROM public.memory_wall_members mwm
      WHERE mwm.memory_wall_id = p_wall_id
        AND mwm.user_id = auth.uid()
        AND mwm.access_status = 'active'
        AND mwm.revoked_at IS NULL
        AND mwm.resource_role IN ('owner', 'editor')
    );
$$;

CREATE OR REPLACE FUNCTION public.has_memory_wall_access(p_wall_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_memory_wall_owner(p_wall_id)
    OR EXISTS (
      SELECT 1
      FROM public.memory_wall_members mwm
      WHERE mwm.memory_wall_id = p_wall_id
        AND mwm.user_id = auth.uid()
        AND mwm.access_status = 'active'
        AND mwm.revoked_at IS NULL
    );
$$;

-- RLS on calendars: any authenticated user can create personal calendars & own them
DROP POLICY IF EXISTS "Owners can manage own calendars" ON public.calendars;
DROP POLICY IF EXISTS "Users can create personal calendars" ON public.calendars;
CREATE POLICY "Users can create personal calendars"
  ON public.calendars
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (owner_user_id = auth.uid() OR owner_id = auth.uid())
    OR public.is_admin()
  );

CREATE POLICY "Owners can manage own calendars"
  ON public.calendars
  FOR UPDATE
  TO authenticated
  USING (public.is_calendar_owner(id))
  WITH CHECK (public.is_calendar_owner(id));

DROP POLICY IF EXISTS "Owners can delete own calendars" ON public.calendars;
CREATE POLICY "Owners can delete own calendars"
  ON public.calendars
  FOR DELETE
  TO authenticated
  USING (public.is_calendar_owner(id));

-- RLS on calendar_days: owners & editors can manage days on their calendars
DROP POLICY IF EXISTS "Owners and editors can manage calendar days" ON public.calendar_days;
CREATE POLICY "Owners and editors can manage calendar days"
  ON public.calendar_days
  FOR ALL
  TO authenticated
  USING (public.is_calendar_editor(calendar_id))
  WITH CHECK (public.is_calendar_editor(calendar_id));

-- RLS on calendar_members: calendar owners manage members on their own calendars
DROP POLICY IF EXISTS "Calendar owners manage their calendar members" ON public.calendar_members;
CREATE POLICY "Calendar owners manage their calendar members"
  ON public.calendar_members
  FOR ALL
  TO authenticated
  USING (public.is_calendar_owner(calendar_id))
  WITH CHECK (public.is_calendar_owner(calendar_id));

-- RLS on family_invitations: owners can manage invitations for their calendars or memory walls
DROP POLICY IF EXISTS "Resource owners manage invitations" ON public.family_invitations;
CREATE POLICY "Resource owners manage invitations"
  ON public.family_invitations
  FOR ALL
  TO authenticated
  USING (
    (calendar_id IS NOT NULL AND public.is_calendar_owner(calendar_id))
    OR (memory_wall_id IS NOT NULL AND public.is_memory_wall_owner(memory_wall_id))
    OR public.is_admin()
  )
  WITH CHECK (
    (calendar_id IS NOT NULL AND public.is_calendar_owner(calendar_id))
    OR (memory_wall_id IS NOT NULL AND public.is_memory_wall_owner(memory_wall_id))
    OR public.is_admin()
  );

-- RLS on memory_walls, memory_wall_entries, memory_wall_members
ALTER TABLE public.memory_walls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory_wall_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory_wall_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authorized users can view memory walls" ON public.memory_walls;
CREATE POLICY "Authorized users can view memory walls"
  ON public.memory_walls
  FOR SELECT
  TO authenticated
  USING (public.has_memory_wall_access(id));

DROP POLICY IF EXISTS "Authenticated users can create personal memory walls" ON public.memory_walls;
CREATE POLICY "Authenticated users can create personal memory walls"
  ON public.memory_walls
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Owners and authorized editors can update memory walls" ON public.memory_walls;
CREATE POLICY "Owners and authorized editors can update memory walls"
  ON public.memory_walls
  FOR UPDATE
  TO authenticated
  USING (public.is_memory_wall_editor(id))
  WITH CHECK (public.is_memory_wall_editor(id));

DROP POLICY IF EXISTS "Owners can delete own memory walls" ON public.memory_walls;
CREATE POLICY "Owners can delete own memory walls"
  ON public.memory_walls
  FOR DELETE
  TO authenticated
  USING (public.is_memory_wall_owner(id));

DROP POLICY IF EXISTS "Authorized members can view memory wall entries" ON public.memory_wall_entries;
CREATE POLICY "Authorized members can view memory wall entries"
  ON public.memory_wall_entries
  FOR SELECT
  TO authenticated
  USING (public.has_memory_wall_access(memory_wall_id));

DROP POLICY IF EXISTS "Owners and editors manage memory wall entries" ON public.memory_wall_entries;
CREATE POLICY "Owners and editors manage memory wall entries"
  ON public.memory_wall_entries
  FOR ALL
  TO authenticated
  USING (public.is_memory_wall_editor(memory_wall_id))
  WITH CHECK (public.is_memory_wall_editor(memory_wall_id));

DROP POLICY IF EXISTS "Owners manage memory wall members" ON public.memory_wall_members;
CREATE POLICY "Owners manage memory wall members"
  ON public.memory_wall_members
  FOR ALL
  TO authenticated
  USING (public.is_memory_wall_owner(memory_wall_id))
  WITH CHECK (public.is_memory_wall_owner(memory_wall_id));

DROP POLICY IF EXISTS "Members view own memory wall membership" ON public.memory_wall_members;
CREATE POLICY "Members view own memory wall membership"
  ON public.memory_wall_members
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Storage policies: allow authenticated users to upload to user-scoped / resource-scoped folders
DROP POLICY IF EXISTS "Authenticated owners manage personal memory wall assets" ON storage.objects;
CREATE POLICY "Authenticated owners manage personal memory wall assets"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'advent-photos'
    AND (
      public.is_admin()
      OR ((storage.foldername(name))[1] = 'backgrounds' AND (storage.foldername(name))[2] = auth.uid()::text)
      OR ((storage.foldername(name))[1] = 'memory-walls' AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  )
  WITH CHECK (
    bucket_id = 'advent-photos'
    AND (
      public.is_admin()
      OR ((storage.foldername(name))[1] = 'backgrounds' AND (storage.foldername(name))[2] = auth.uid()::text)
      OR ((storage.foldername(name))[1] = 'memory-walls' AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );

NOTIFY pgrst, 'reload schema';
