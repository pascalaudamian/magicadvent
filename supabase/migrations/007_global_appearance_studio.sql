-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 007: Global Appearance & Brand Studio
--                (Strict separation from per-calendar calendar_settings)
-- Idempotent & non-destructive: preserves all users, calendars, photos & themes.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Global Appearance Settings (Singleton platform-wide branding)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.global_appearance_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key TEXT NOT NULL UNIQUE DEFAULT 'default',
  active_theme_id TEXT NOT NULL DEFAULT 'ruby-christmas'
    CHECK (active_theme_id IN ('ruby-christmas', 'nordic-festive', 'candy-christmas')),
  custom_color_tokens JSONB NOT NULL DEFAULT '{
    "primary": "#8F1238",
    "secondary": "#D72650",
    "accent": "#F04E68",
    "highlight": "#F7B844",
    "christmasGreen": "#176B50",
    "background": "#FFF8F3",
    "surface": "#FFFFFF",
    "text": "#54202D",
    "muted": "#806C72",
    "border": "#EEDDE0",
    "success": "#176B50",
    "warning": "#C98212",
    "error": "#B91C3B"
  }'::jsonb,
  typography_settings JSONB NOT NULL DEFAULT '{
    "headingFont": "cormorant",
    "bodyFont": "plus-jakarta"
  }'::jsonb,
  interface_settings JSONB NOT NULL DEFAULT '{
    "buttonRadius": "lg",
    "cardRadius": "xl",
    "borderStyle": "subtle",
    "shadowIntensity": "soft",
    "buttonStyle": "solid",
    "density": "comfortable"
  }'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_global_appearance_settings_updated_at ON public.global_appearance_settings;
CREATE TRIGGER trg_global_appearance_settings_updated_at
  BEFORE UPDATE ON public.global_appearance_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.global_appearance_settings (singleton_key, active_theme_id)
VALUES ('default', 'ruby-christmas')
ON CONFLICT (singleton_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Global Appearance Change History (for auditing & Restore Previous Theme)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.global_appearance_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  previous_theme_id TEXT,
  new_theme_id TEXT NOT NULL
    CHECK (new_theme_id IN ('ruby-christmas', 'nordic-festive', 'candy-christmas')),
  previous_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  new_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_email TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_global_appearance_history_changed_at
  ON public.global_appearance_history(changed_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Row-Level Security & Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.global_appearance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_appearance_history ENABLE ROW LEVEL SECURITY;

-- Public read access for non-sensitive appearance tokens (prevents login/signup FOUC)
REVOKE ALL ON public.global_appearance_settings FROM anon, authenticated;
GRANT SELECT (
  id,
  active_theme_id,
  custom_color_tokens,
  typography_settings,
  interface_settings,
  updated_at
) ON public.global_appearance_settings TO anon, authenticated;

DROP POLICY IF EXISTS "Public can read global appearance settings"
  ON public.global_appearance_settings;
CREATE POLICY "Public can read global appearance settings"
  ON public.global_appearance_settings
  FOR SELECT
  TO anon, authenticated
  USING (singleton_key = 'default');

DROP POLICY IF EXISTS "Platform admins can update global appearance settings"
  ON public.global_appearance_settings;
CREATE POLICY "Platform admins can update global appearance settings"
  ON public.global_appearance_settings
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Platform admins can insert global appearance settings"
  ON public.global_appearance_settings;
CREATE POLICY "Platform admins can insert global appearance settings"
  ON public.global_appearance_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

REVOKE ALL ON public.global_appearance_history FROM anon, authenticated;
GRANT SELECT, INSERT ON public.global_appearance_history TO authenticated;

DROP POLICY IF EXISTS "Platform admins can read global appearance history"
  ON public.global_appearance_history;
CREATE POLICY "Platform admins can read global appearance history"
  ON public.global_appearance_history
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Platform admins can write global appearance history"
  ON public.global_appearance_history;
CREATE POLICY "Platform admins can write global appearance history"
  ON public.global_appearance_history
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

NOTIFY pgrst, 'reload schema';
