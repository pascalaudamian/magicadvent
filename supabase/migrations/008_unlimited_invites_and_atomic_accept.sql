-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 008: Unlimited Invitation Uses (max_uses = NULL) &
--                Atomic Row-Locked Invitation Acceptance
-- Idempotent & non-destructive: preserves all existing invitations,
-- numeric limits, members, calendars, and photos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Allow NULL max_uses on family_invitations (NULL = Unlimited uses)
-- -----------------------------------------------------------------------------
ALTER TABLE public.family_invitations
  ALTER COLUMN max_uses DROP NOT NULL;

ALTER TABLE public.family_invitations
  ALTER COLUMN max_uses DROP DEFAULT;

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.family_invitations'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%max_uses%'
  LOOP
    EXECUTE format('ALTER TABLE public.family_invitations DROP CONSTRAINT %I', v_constraint);
  END LOOP;
END;
$$;

ALTER TABLE public.family_invitations
  ADD CONSTRAINT family_invitations_max_uses_check
  CHECK (max_uses IS NULL OR max_uses >= 1);

-- -----------------------------------------------------------------------------
-- 2. Atomic, row-locked invitation acceptance function
--    Prevents race conditions on numeric max_uses while supporting max_uses IS NULL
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
    v_member_name := COALESCE(
      v_clean_preferred,
      v_clean_profile,
      NULLIF(btrim(COALESCE(v_existing_name, '')), ''),
      'Family Member'
    );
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
    v_member_name := COALESCE(
      v_clean_preferred,
      v_clean_profile,
      'Family Member'
    );
    v_member_email := v_clean_email;

    INSERT INTO public.calendar_members (
      calendar_id,
      user_id,
      invitation_id,
      member_name,
      member_email,
      role,
      access_status,
      last_access_at
    )
    VALUES (
      v_inv.calendar_id,
      p_user_id,
      v_inv.id,
      v_member_name,
      v_member_email,
      'family_member',
      'active',
      v_now
    )
    RETURNING id INTO v_member_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'calendar_id', v_inv.calendar_id,
    'invitation_id', v_inv.id,
    'member_id', v_member_id,
    'invited_name', v_member_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_family_invitation_atomic(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_family_invitation_atomic(TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
