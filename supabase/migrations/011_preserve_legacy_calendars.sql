-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 011: Preserve & Migrate All Legacy Calendars, Days, Themes & Invites
-- Strictly idempotent & non-destructive:
--   - NEVER deletes, truncates, or overwrites existing calendars, days, photos,
--     themes, invitations, memberships, or user ownership.
--   - Backfills missing multi-tenant columns, default theme settings rows,
--     empty day grids (only for calendars with 0 days), and legacy invite links.
-- =============================================================================

-- 1. Ensure all calendars have safe defaults without altering existing values or owners
ALTER TABLE public.calendars
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.calendars
SET is_active = TRUE
WHERE is_active IS NULL;

UPDATE public.calendars
SET public_calendar_enabled = TRUE
WHERE public_calendar_enabled IS NULL;

-- Sync owner_id <-> owner_user_id strictly within each existing calendar row
UPDATE public.calendars
SET owner_user_id = COALESCE(owner_user_id, owner_id),
    owner_id = COALESCE(owner_id, owner_user_id)
WHERE (owner_user_id IS NULL AND owner_id IS NOT NULL)
   OR (owner_id IS NULL AND owner_user_id IS NOT NULL);

-- 2. Backfill missing calendar_settings rows for any old-version calendar,
--    preserving any pre-006 theme_config saved in public.settings if available
INSERT INTO public.calendar_settings (calendar_id, owner_id, theme_id)
SELECT
  c.id,
  COALESCE(c.owner_user_id, c.owner_id),
  COALESCE(
    NULLIF(
      CASE
        WHEN s.setting_value->>'theme_id' IN (
          'elegant-christmas',
          'scandinavian-cozy',
          'baby-wonderland',
          'classic-christmas',
          'winter-magic',
          'midnight-christmas',
          'minimal-pastel',
          'warm-family-scrapbook'
        ) THEN s.setting_value->>'theme_id'
        ELSE NULL
      END,
      ''
    ),
    'elegant-christmas'
  )
FROM public.calendars c
LEFT JOIN public.settings s
  ON s.calendar_id = c.id
 AND s.setting_key = 'theme_config'
WHERE NOT EXISTS (
  SELECT 1
  FROM public.calendar_settings cs
  WHERE cs.calendar_id = c.id
)
ON CONFLICT (calendar_id) DO NOTHING;

-- Sync missing calendar_settings.owner_id from the calendar itself (never overwrites non-null owners)
UPDATE public.calendar_settings cs
SET owner_id = COALESCE(c.owner_user_id, c.owner_id)
FROM public.calendars c
WHERE cs.calendar_id = c.id
  AND cs.owner_id IS NULL
  AND COALESCE(c.owner_user_id, c.owner_id) IS NOT NULL;

-- 3. Ensure any legacy calendar with zero calendar_days rows gets its 1..total_days doors
--    (Strictly skips any calendar that already has at least one day row!)
DO $$
DECLARE
  v_cal RECORD;
BEGIN
  FOR v_cal IN
    SELECT c.id, COALESCE(c.start_date, DATE '2026-12-01') AS start_date, LEAST(31, GREATEST(1, COALESCE(c.total_days, 24))) AS total_days
    FROM public.calendars c
    WHERE NOT EXISTS (
      SELECT 1 FROM public.calendar_days cd WHERE cd.calendar_id = c.id
    )
  LOOP
    INSERT INTO public.calendar_days (calendar_id, day_number, scheduled_date, status)
    SELECT
      v_cal.id,
      gs,
      v_cal.start_date + (gs - 1),
      'empty'
    FROM generate_series(1, v_cal.total_days) AS gs
    ON CONFLICT (calendar_id, day_number) DO NOTHING;
  END LOOP;
END;
$$;

-- 4. Migrate any remaining legacy invitation_links rows safely into family_invitations
--    Preserves legacy multi-use semantics via max_uses = NULL
DO $$
BEGIN
  IF to_regclass('public.invitation_links') IS NOT NULL
     AND to_regclass('public.family_invitations') IS NOT NULL THEN
    INSERT INTO public.family_invitations (
      resource_type,
      calendar_id,
      invited_role,
      invited_name,
      token_hash,
      token_prefix,
      status,
      revoked_at,
      accepted_at,
      last_used_at,
      max_uses,
      use_count,
      created_at
    )
    SELECT
      'calendar',
      il.calendar_id,
      'viewer',
      COALESCE(NULLIF(trim(il.label), ''), 'Family Invitation'),
      il.token_hash,
      COALESCE(il.token_prefix, ''),
      CASE
        WHEN il.revoked THEN 'revoked'
        WHEN il.last_used_at IS NOT NULL THEN 'accepted'
        ELSE 'pending'
      END,
      CASE WHEN il.revoked THEN COALESCE(il.last_used_at, il.created_at, now()) ELSE NULL END,
      il.last_used_at,
      il.last_used_at,
      NULL,
      CASE WHEN il.last_used_at IS NOT NULL THEN 1 ELSE 0 END,
      COALESCE(il.created_at, now())
    FROM public.invitation_links il
    ON CONFLICT (token_hash) DO NOTHING;
  END IF;
END;
$$;

-- Normalize pre-009 family_invitations rows that may have NULL resource_type or invited_role
UPDATE public.family_invitations
SET
  resource_type = COALESCE(
    NULLIF(resource_type, ''),
    CASE WHEN memory_wall_id IS NOT NULL THEN 'memory_wall' ELSE 'calendar' END
  ),
  invited_role = COALESCE(NULLIF(invited_role, ''), 'viewer')
WHERE resource_type IS NULL
   OR resource_type = ''
   OR invited_role IS NULL
   OR invited_role = '';

-- 5. Normalize pre-009 calendar_members permissions non-destructively
UPDATE public.calendar_members
SET
  can_edit_content = CASE WHEN role IN ('admin', 'parent', 'editor') THEN TRUE ELSE can_edit_content END,
  resource_role = CASE
    WHEN resource_role IN ('owner', 'editor', 'viewer') THEN resource_role
    WHEN role IN ('admin', 'parent', 'editor') THEN 'editor'
    ELSE 'viewer'
  END
WHERE resource_role IS NULL
   OR resource_role NOT IN ('owner', 'editor', 'viewer')
   OR (role IN ('admin', 'parent', 'editor') AND can_edit_content = FALSE);

NOTIFY pgrst, 'reload schema';
