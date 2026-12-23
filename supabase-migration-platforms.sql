-- ==================================
-- RankFlow — Allow Reddit and Facebook clips
-- ==================================
-- Run this SQL in the Supabase SQL Editor.
-- The clips table only accepted YouTube, TikTok and Instagram, so saving a
-- Reddit or Facebook clip was rejected. No existing rows are changed.

ALTER TABLE clips DROP CONSTRAINT IF EXISTS clips_platform_check;

ALTER TABLE clips ADD CONSTRAINT clips_platform_check
  CHECK (platform IN ('YouTube', 'TikTok', 'Instagram', 'Reddit', 'Facebook'));
