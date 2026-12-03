-- =============================================================================
-- 24 Little Moments – Baby's First Christmas
-- Migration 006: Responsive Multi-Variant Image Delivery & 20 MB Bucket Upgrade
-- Idempotent & non-destructive: preserves all existing calendars, days & photos.
-- =============================================================================

ALTER TABLE public.calendar_days
  ADD COLUMN IF NOT EXISTS original_path TEXT,
  ADD COLUMN IF NOT EXISTS original_mime TEXT,
  ADD COLUMN IF NOT EXISTS image_width INTEGER,
  ADD COLUMN IF NOT EXISTS image_height INTEGER,
  ADD COLUMN IF NOT EXISTS is_animated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS image_variants JSONB DEFAULT NULL;

-- Upgrade private storage bucket to 20 MB and all supported image formats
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

NOTIFY pgrst, 'reload schema';
