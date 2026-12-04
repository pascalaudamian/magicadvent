-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 010: Audit Fixes for Invitation Role Sync & Private Bucket Formats
-- Idempotent & non-destructive: preserves all existing users, calendars,
-- memory walls, invitations, memberships, and uploaded media.
-- =============================================================================

-- Ensure private storage bucket allows all 9 supported image MIME types up to 20 MB
UPDATE storage.buckets
SET
  public = FALSE,
  file_size_limit = 20971520,
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'image/heic',
    'image/heif',
    'image/gif',
    'image/bmp',
    'image/tiff'
  ]
WHERE id = 'advent-photos';

-- Refresh atomic invitation accept RPC to return invited_role and sync collaborator role cleanly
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
        resource_role = v_target_role,
        can_upload_photos = (v_target_role = 'editor'),
        can_customize_theme = CASE WHEN v_target_role = 'viewer' THEN FALSE ELSE can_customize_theme END,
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
      'invited_name', v_member_name,
      'invited_role', v_target_role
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
      role = CASE WHEN v_target_role = 'editor' THEN 'editor' ELSE 'family_member' END,
      resource_role = v_target_role,
      can_edit_content = (v_target_role = 'editor'),
      can_customize_theme = CASE WHEN v_target_role = 'viewer' THEN FALSE ELSE can_customize_theme END,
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
      can_customize_theme,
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
      FALSE,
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
    'invited_name', v_member_name,
    'invited_role', v_target_role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_family_invitation_atomic(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_family_invitation_atomic(TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
