-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 003: Private Storage Bucket & Storage Policies
-- =============================================================================

-- Create private storage bucket (public = false ensures no unauthenticated public URLs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'advent-photos',
  'advent-photos',
  FALSE,
  15728640, -- 15 MB max per object
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 15728640,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Admins can upload, update, and delete objects in advent-photos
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
