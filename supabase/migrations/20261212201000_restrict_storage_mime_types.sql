-- ============================================================================
-- Iris Barber — Restrict barber-avatars Storage bucket to safe raster images
-- Removes image/svg+xml to prevent Stored XSS on public bucket.
-- ============================================================================

UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    file_size_limit = 5242880
WHERE id = 'barber-avatars';
