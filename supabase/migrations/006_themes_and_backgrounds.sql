-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 006: Multiple Calendar Themes, Custom Backgrounds, Multi-Calendar
--                Ownership, Editor Theme Permissions & 20MB Private Storage
-- Idempotent & non-destructive: preserves all existing data, photos & invites.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Extend calendars with optional owner_id for multi-calendar ownership
-- -----------------------------------------------------------------------------
ALTER TABLE public.calendars
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_calendars_owner_id
  ON public.calendars(owner_id)
  WHERE owner_id IS NOT NULL;

-- Backfill existing unowned calendars safely to the earliest administrator if present
UPDATE public.calendars c
SET owner_id = (
  SELECT p.id
  FROM public.profiles p
  WHERE p.role = 'admin'
  ORDER BY p.created_at ASC
  LIMIT 1
)
WHERE c.owner_id IS NULL;

-- Update SELECT grant on calendars to include owner_id while keeping family_password_hash private
REVOKE SELECT ON public.calendars FROM anon, authenticated;
GRANT SELECT (
  id,
  owner_id,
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

-- -----------------------------------------------------------------------------
-- 2. Extend calendar_members with granular theme customization permissions
-- -----------------------------------------------------------------------------
ALTER TABLE public.calendar_members
  ADD COLUMN IF NOT EXISTS can_customize_theme BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.calendar_members'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%role%';

  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.calendar_members DROP CONSTRAINT %I', v_constraint);
  END IF;
END;
$$;

ALTER TABLE public.calendar_members
  ADD CONSTRAINT calendar_members_role_check
  CHECK (role IN ('admin', 'parent', 'editor', 'family_member'));

-- -----------------------------------------------------------------------------
-- 3. Create per-calendar calendar_settings table for themes & custom design
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_id UUID NOT NULL UNIQUE REFERENCES public.calendars(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  theme_id TEXT NOT NULL DEFAULT 'elegant-christmas',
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calendar_settings_calendar_id
  ON public.calendar_settings(calendar_id);
CREATE INDEX IF NOT EXISTS idx_calendar_settings_owner_id
  ON public.calendar_settings(owner_id)
  WHERE owner_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_calendar_settings_updated_at ON public.calendar_settings;
CREATE TRIGGER trg_calendar_settings_updated_at
  BEFORE UPDATE ON public.calendar_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed default calendar_settings row for every existing calendar (preserving all data)
INSERT INTO public.calendar_settings (calendar_id, owner_id, theme_id)
SELECT c.id, c.owner_id, 'elegant-christmas'
FROM public.calendars c
ON CONFLICT (calendar_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Ownership & Theme Customization Authorization Helpers + RLS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_customize_calendar(p_calendar_id UUID)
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
        AND c.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.calendar_members cm
      WHERE cm.calendar_id = p_calendar_id
        AND cm.user_id = auth.uid()
        AND cm.access_status = 'active'
        AND cm.revoked_at IS NULL
        AND cm.role IN ('admin', 'parent', 'editor')
        AND cm.can_customize_theme = TRUE
    );
$$;

-- Update has_calendar_access so calendar owners also have access to their own calendars
CREATE OR REPLACE FUNCTION public.has_calendar_access(p_calendar_id UUID)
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
        AND c.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.calendar_members cm
      WHERE cm.calendar_id = p_calendar_id
        AND cm.user_id = auth.uid()
        AND cm.access_status = 'active'
        AND cm.revoked_at IS NULL
    );
$$;

ALTER TABLE public.calendar_settings ENABLE ROW LEVEL SECURITY;

-- Restrict storage_path columns on calendar_settings from raw client SELECT if needed,
-- while granting full read on safe theme fields and controlled API/RLS updates
DROP POLICY IF EXISTS "Calendar members can read theme settings" ON public.calendar_settings;
CREATE POLICY "Calendar members can read theme settings"
  ON public.calendar_settings
  FOR SELECT
  TO authenticated
  USING (
    public.has_calendar_access(calendar_id)
    OR public.can_customize_calendar(calendar_id)
  );

DROP POLICY IF EXISTS "Owners and authorized editors can update theme settings" ON public.calendar_settings;
CREATE POLICY "Owners and authorized editors can update theme settings"
  ON public.calendar_settings
  FOR ALL
  TO authenticated
  USING (public.can_customize_calendar(calendar_id))
  WITH CHECK (public.can_customize_calendar(calendar_id));

-- Allow authenticated owners to manage their own calendars
DROP POLICY IF EXISTS "Owners can manage own calendars" ON public.calendars;
CREATE POLICY "Owners can manage own calendars"
  ON public.calendars
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR public.is_admin())
  WITH CHECK (owner_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 5. Raise Private Storage Bucket Limit to 20 MB & Support AVIF/WebP/JPEG/PNG
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
SET
  public = FALSE,
  file_size_limit = 20971520,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']
WHERE id = 'advent-photos';

-- Allow calendar owners to upload/manage background images scoped to their owner folder
DROP POLICY IF EXISTS "Owners can manage own advent assets" ON storage.objects;
CREATE POLICY "Owners can manage own advent assets"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'advent-photos'
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = 'backgrounds' AND (storage.foldername(name))[2] = auth.uid()::text
    )
  )
  WITH CHECK (
    bucket_id = 'advent-photos'
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = 'backgrounds' AND (storage.foldername(name))[2] = auth.uid()::text
    )
  );

NOTIFY pgrst, 'reload schema';
