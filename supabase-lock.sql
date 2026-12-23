-- ==================================
-- RankFlow: lock the database
-- ==================================
-- NOT switched on yet. Before this runs, anybody who has the extension can read
-- and change the topics, clips and YouTube keys of every user.
--
-- After it runs:
--   * On the website, everybody sees and changes only their own things.
--   * The extension has no login. It uses a secret key per user (the new Sync Key)
--     and can only do what the functions below allow.
--
-- Order: 1. everybody updates RankFlow and the extension (1.3.0 or newer)
--        2. run this file in the Supabase SQL Editor
--        3. everybody copies the new Sync Key from Settings into the extension
-- Run supabase-unlock.sql to go back. No topics or clips are changed or deleted.

BEGIN;

-- ── A secret key for the extension of each user ──
ALTER TABLE settings ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS extension_synced BOOLEAN DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS extension_key UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_extension_key ON settings(extension_key);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
-- The extension of every user needs the new key
UPDATE settings SET extension_synced = false;

-- ── Take away every old rule, whatever its name ──
DO $$
DECLARE rule RECORD;
BEGIN
  FOR rule IN SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN ('sessions', 'clips', 'settings')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', rule.policyname, rule.tablename);
  END LOOP;
END $$;

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;

-- Without a login the tables cannot be reached at all
REVOKE ALL ON sessions, clips, settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, clips, settings TO authenticated;

-- ── The website: only your own things ──
-- (compared as text, so it works for both UUID and TEXT columns)
CREATE POLICY "Own sessions" ON sessions FOR ALL TO authenticated
  USING (user_id::text = (SELECT auth.uid())::text) WITH CHECK (user_id::text = (SELECT auth.uid())::text);

CREATE POLICY "Clips of own sessions" ON clips FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM sessions s WHERE s.id = clips.session_id AND s.user_id::text = (SELECT auth.uid())::text))
  WITH CHECK (EXISTS (SELECT 1 FROM sessions s WHERE s.id = clips.session_id AND s.user_id::text = (SELECT auth.uid())::text));

CREATE POLICY "Own settings" ON settings FOR ALL TO authenticated
  USING (id = (SELECT auth.uid())::text) WITH CHECK (id = (SELECT auth.uid())::text);

-- ── The extension: one function for each thing it does ──
-- They run with full rights, so each one first finds the user of the key.
CREATE SCHEMA IF NOT EXISTS rankflow_private;
REVOKE ALL ON SCHEMA rankflow_private FROM PUBLIC;

CREATE OR REPLACE FUNCTION rankflow_private.user_of(p_key UUID) RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE found TEXT;
BEGIN
  SELECT s.id INTO found FROM public.settings s WHERE s.extension_key = p_key;
  IF found IS NULL OR found = 'default' THEN
    RAISE EXCEPTION 'This Sync Key is not right. Copy it again from Settings in RankFlow.' USING ERRCODE = '28000';
  END IF;
  RETURN found::uuid;
END $$;

CREATE OR REPLACE FUNCTION public.ext_link(p_key UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM rankflow_private.user_of(p_key);
  UPDATE public.settings SET extension_synced = true WHERE extension_key = p_key;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.ext_start_session(p_key UUID, p_topic TEXT) RETURNS SETOF public.sessions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner UUID := rankflow_private.user_of(p_key);
BEGIN
  IF coalesce(btrim(p_topic), '') = '' THEN RAISE EXCEPTION 'The topic needs a name.'; END IF;
  RETURN QUERY INSERT INTO public.sessions (topic_name, user_id, status)
    VALUES (left(btrim(p_topic), 200), owner, 'active') RETURNING *;
END $$;

CREATE OR REPLACE FUNCTION public.ext_end_session(p_key UUID, p_session UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner UUID := rankflow_private.user_of(p_key);
BEGIN
  UPDATE public.sessions s SET status = 'ended' WHERE s.id = p_session AND s.user_id::text = owner::text;
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.ext_save_clip(p_key UUID, p_session UUID, p_url TEXT, p_title TEXT, p_platform TEXT, p_thumbnail TEXT DEFAULT NULL, p_views BIGINT DEFAULT 0)
RETURNS SETOF public.clips
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner UUID := rankflow_private.user_of(p_key);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sessions s WHERE s.id = p_session AND s.user_id::text = owner::text) THEN
    RAISE EXCEPTION 'This topic was not found. Start it again in the extension.';
  END IF;
  IF p_url !~* '^https?://' OR length(p_url) > 2000 THEN RAISE EXCEPTION 'This link cannot be saved.'; END IF;
  RETURN QUERY INSERT INTO public.clips (session_id, video_url, thumbnail_url, title, platform, view_count)
    VALUES (p_session, p_url, p_thumbnail, left(p_title, 500), p_platform, least(greatest(coalesce(p_views, 0), 0), 2147483647)::int) RETURNING *;
END $$;

CREATE OR REPLACE FUNCTION public.ext_delete_clip(p_key UUID, p_clip UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner UUID := rankflow_private.user_of(p_key);
BEGIN
  DELETE FROM public.clips c USING public.sessions s WHERE c.id = p_clip AND s.id = c.session_id AND s.user_id::text = owner::text;
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.ext_recent_clips(p_key UUID, p_session UUID) RETURNS SETOF public.clips
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner UUID := rankflow_private.user_of(p_key);
BEGIN
  RETURN QUERY SELECT c.* FROM public.clips c JOIN public.sessions s ON s.id = c.session_id
    WHERE s.id = p_session AND s.user_id::text = owner::text ORDER BY c.created_at DESC LIMIT 5;
END $$;

REVOKE ALL ON FUNCTION rankflow_private.user_of(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ext_link(UUID), public.ext_start_session(UUID, TEXT), public.ext_end_session(UUID, UUID),
  public.ext_save_clip(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT), public.ext_delete_clip(UUID, UUID), public.ext_recent_clips(UUID, UUID)
  TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
