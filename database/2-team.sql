-- RankFlow, step 2 of 3: teams, and the functions for the Chrome extension.
-- Only adds things. Topics, clips and older versions of RankFlow stay as they are.
-- Can be run again at any time.

BEGIN;

-- Who saved a clip. Older clips have nothing here: they belong to the owner of the topic.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS user_id UUID;
-- The key the extension of each user signs in with
ALTER TABLE settings ADD COLUMN IF NOT EXISTS extension_key UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_extension_key ON settings(extension_key);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id, created_at DESC);
-- For counting clips without reading them, because some hold a whole picture
CREATE INDEX IF NOT EXISTS idx_clips_topic ON clips(session_id, created_at, user_id);

-- ── Teams ──
-- Nobody reads or writes these two tables directly, only the functions below do.
CREATE TABLE IF NOT EXISTS teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS team_members (
  user_id UUID PRIMARY KEY, -- one team for each person
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  picture TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members(team_id);
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON teams, team_members FROM anon, authenticated;

CREATE SCHEMA IF NOT EXISTS rankflow_private;
REVOKE ALL ON SCHEMA rankflow_private FROM PUBLIC;
GRANT USAGE ON SCHEMA rankflow_private TO authenticated;

/* The same person, or two people of one team */
CREATE OR REPLACE FUNCTION rankflow_private.together(a UUID, b UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a = b OR EXISTS (SELECT 1 FROM public.team_members x JOIN public.team_members y USING (team_id) WHERE x.user_id = a AND y.user_id = b)
$$;

/* May "a" delete what belongs to "b"? Their own things, and the owner of a team everything in it */
CREATE OR REPLACE FUNCTION rankflow_private.may_delete(a UUID, b UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a = b OR EXISTS (SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id = t.id WHERE t.owner_id = a AND m.user_id = b)
$$;

/* Only links to videos of the sites RankFlow knows */
CREATE OR REPLACE FUNCTION rankflow_private.is_clip_link(link TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(length(link) <= 2000 AND link ~* '^https?://([a-z0-9-]+\.)*(tiktok\.com|youtube\.com|youtu\.be|instagram\.com|reddit\.com|redd\.it|facebook\.com|fb\.watch)/', false)
$$;

CREATE OR REPLACE FUNCTION rankflow_private.me() RETURNS UUID
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '28000'; END IF;
  RETURN auth.uid();
END $$;

CREATE OR REPLACE FUNCTION rankflow_private.add_member(p_user UUID, p_team UUID) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.team_members (user_id, team_id, name, picture)
  SELECT u.id, p_team,
    left(coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), ''), split_part(u.email, '@', 1), 'No name'), 40),
    CASE WHEN u.raw_user_meta_data->>'avatar_url' LIKE 'https://%' THEN left(u.raw_user_meta_data->>'avatar_url', 500) END
  FROM auth.users u WHERE u.id = p_user
$$;

/* My team: { owner, code, members: [{ id, name, picture }] }, or null. Only its owner sees the code. */
CREATE OR REPLACE FUNCTION public.team_info() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'owner', t.owner_id,
    'code', CASE WHEN t.owner_id = rankflow_private.me() THEN t.code END,
    'members', (SELECT jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name, 'picture', m.picture) ORDER BY m.joined_at) FROM public.team_members m WHERE m.team_id = t.id))
  FROM public.teams t JOIN public.team_members mine ON mine.team_id = t.id WHERE mine.user_id = rankflow_private.me()
$$;

CREATE OR REPLACE FUNCTION public.team_create() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.me(); made UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.team_members WHERE user_id = me) THEN
    INSERT INTO public.teams (owner_id, code) VALUES (me, upper(regexp_replace(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), '(....)(....)(....)', '\1-\2-\3'))) RETURNING id INTO made;
    PERFORM rankflow_private.add_member(me, made);
  END IF;
  RETURN public.team_info();
END $$;

CREATE OR REPLACE FUNCTION public.team_join(p_code TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.me(); wanted UUID; now_in UUID;
BEGIN
  SELECT id INTO wanted FROM public.teams WHERE replace(code, '-', '') = upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')) FOR UPDATE;
  IF wanted IS NULL THEN RAISE EXCEPTION 'This team code is not right. Ask for it again.'; END IF;
  SELECT team_id INTO now_in FROM public.team_members WHERE user_id = me;
  IF now_in = wanted THEN RETURN public.team_info(); END IF;
  IF now_in IS NOT NULL THEN
    IF (SELECT count(*) FROM public.team_members WHERE team_id = now_in) > 1 THEN RAISE EXCEPTION 'You are in another team. Leave it first.'; END IF;
    DELETE FROM public.teams WHERE id = now_in; -- a team with only me in it
  END IF;
  IF (SELECT count(*) FROM public.team_members WHERE team_id = wanted) >= 10 THEN RAISE EXCEPTION 'This team is full. 10 people fit in.'; END IF;
  PERFORM rankflow_private.add_member(me, wanted);
  RETURN public.team_info();
END $$;

/* Everybody keeps their own topics. When the owner leaves, the team ends. */
CREATE OR REPLACE FUNCTION public.team_leave() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.me();
BEGIN
  DELETE FROM public.teams WHERE owner_id = me;
  DELETE FROM public.team_members WHERE user_id = me;
END $$;

/* Only for the owner. The code changes too, so the person cannot come back with it. */
CREATE OR REPLACE FUNCTION public.team_remove(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.me();
BEGIN
  DELETE FROM public.team_members m USING public.teams t WHERE m.user_id = p_user AND p_user <> me AND t.id = m.team_id AND t.owner_id = me;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the owner of the team can remove somebody.'; END IF;
  UPDATE public.teams SET code = upper(regexp_replace(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), '(....)(....)(....)', '\1-\2-\3')) WHERE owner_id = me;
  RETURN public.team_info();
END $$;

CREATE OR REPLACE FUNCTION public.team_rename(p_name TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(btrim(p_name), '') = '' THEN RAISE EXCEPTION 'Type a name.'; END IF;
  UPDATE public.team_members SET name = left(btrim(p_name), 40) WHERE user_id = rankflow_private.me();
  RETURN public.team_info();
END $$;

-- ── The library ──

/* Changes when somebody of the team adds or deletes something, so the page only loads again then */
CREATE OR REPLACE FUNCTION public.library_version() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH people AS (
    SELECT rankflow_private.me() AS id UNION
    SELECT y.user_id FROM public.team_members x JOIN public.team_members y USING (team_id) WHERE x.user_id = rankflow_private.me()
  ), topics AS (SELECT s.id, s.created_at FROM public.sessions s WHERE s.user_id IN (SELECT id FROM people))
  SELECT concat_ws('/', (SELECT count(*) FROM people), (SELECT count(*) FROM topics), (SELECT max(created_at) FROM topics), count(c.session_id), max(c.created_at)) FROM topics t LEFT JOIN public.clips c ON c.session_id = t.id
$$;

/* The picture of a clip as a link. Some clips keep the picture itself, which is a
   thousand times longer: then this says "saved", and the page gets it one by one. */
CREATE OR REPLACE FUNCTION public.picture(clips) RETURNS TEXT
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN left($1.thumbnail_url, 5) = 'data:' THEN 'saved' ELSE $1.thumbnail_url END
$$;

-- ── The extension: one function for each thing it does ──
-- It has no login. Each function first finds the user who has this key.

DO $do$ BEGIN
  -- 3-lock.sql replaces this one with a stricter one, which has to stay
  IF to_regprocedure('rankflow_private.user_of(uuid)') IS NULL THEN
    CREATE FUNCTION rankflow_private.user_of(p_key UUID) RETURNS UUID
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
    DECLARE found UUID;
    BEGIN
      SELECT u.id INTO found FROM public.settings s JOIN auth.users u ON u.id::text = s.id WHERE s.extension_key = p_key;
      IF found IS NULL THEN SELECT u.id INTO found FROM auth.users u WHERE u.id = p_key; END IF; -- Sync Keys from before
      IF found IS NULL THEN RAISE EXCEPTION 'Open RankFlow once, then the save buttons work again.' USING ERRCODE = '28000'; END IF;
      RETURN found;
    END $$;
  END IF;
END $do$;
REVOKE ALL ON FUNCTION rankflow_private.user_of(UUID), rankflow_private.add_member(UUID, UUID) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.ext_link(p_key UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.settings SET extension_synced = true WHERE id = rankflow_private.user_of(p_key)::text;
  RETURN true;
END $$;

/* The topics of the team, to add clips to. The ones somebody worked on last come first. */
CREATE OR REPLACE FUNCTION public.ext_topics(p_key UUID) RETURNS TABLE (id UUID, topic_name TEXT, created_at TIMESTAMPTZ, clips BIGINT, by_name TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.user_of(p_key);
BEGIN
  RETURN QUERY SELECT s.id, s.topic_name, s.created_at, count(c.session_id),
      CASE WHEN s.user_id <> me THEN (SELECT m.name FROM public.team_members m WHERE m.user_id = s.user_id) END
    FROM public.sessions s LEFT JOIN public.clips c ON c.session_id = s.id
    WHERE s.user_id IN (SELECT me UNION SELECT y.user_id FROM public.team_members x JOIN public.team_members y USING (team_id) WHERE x.user_id = me)
    GROUP BY s.id ORDER BY greatest(s.created_at, max(c.created_at)) DESC LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.ext_start_session(p_key UUID, p_topic TEXT) RETURNS TABLE (id UUID, topic_name TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.user_of(p_key);
BEGIN
  IF coalesce(btrim(p_topic), '') = '' THEN RAISE EXCEPTION 'The topic needs a name.'; END IF;
  RETURN QUERY INSERT INTO public.sessions AS s (topic_name, user_id, status) VALUES (left(btrim(p_topic), 200), me, 'active') RETURNING s.id, s.topic_name, s.created_at;
END $$;

CREATE OR REPLACE FUNCTION public.ext_end_session(p_key UUID, p_session UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.sessions s SET status = 'ended' WHERE s.id = p_session AND s.user_id = rankflow_private.user_of(p_key);
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.ext_save_clip(p_key UUID, p_session UUID, p_url TEXT, p_title TEXT, p_platform TEXT, p_thumbnail TEXT DEFAULT NULL, p_views BIGINT DEFAULT 0) RETURNS TABLE (id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.user_of(p_key);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sessions s WHERE s.id = p_session AND rankflow_private.together(me, s.user_id)) THEN
    RAISE EXCEPTION 'This topic was deleted. Pick another one in the extension.';
  END IF;
  IF NOT rankflow_private.is_clip_link(p_url) THEN RAISE EXCEPTION 'This link cannot be saved.'; END IF;
  -- When an answer gets lost on the way, the button is pressed again. That must not save it twice
  RETURN QUERY SELECT c.id FROM public.clips c WHERE c.session_id = p_session AND c.video_url = p_url LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY INSERT INTO public.clips AS c (session_id, user_id, video_url, thumbnail_url, title, platform, view_count)
    VALUES (p_session, me, p_url, CASE WHEN length(p_thumbnail) < 400000 THEN p_thumbnail END, left(p_title, 500), p_platform, least(greatest(coalesce(p_views, 0), 0), 2147483647)::int) RETURNING c.id;
END $$;

CREATE OR REPLACE FUNCTION public.ext_delete_clip(p_key UUID, p_clip UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.user_of(p_key);
BEGIN
  DELETE FROM public.clips c USING public.sessions s WHERE c.id = p_clip AND s.id = c.session_id
    AND rankflow_private.together(me, s.user_id) AND (rankflow_private.may_delete(me, s.user_id) OR rankflow_private.may_delete(me, coalesce(c.user_id, s.user_id)));
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.ext_recent_clips(p_key UUID, p_session UUID) RETURNS TABLE (id UUID, title TEXT, total BIGINT, may_delete BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE me UUID := rankflow_private.user_of(p_key);
BEGIN
  RETURN QUERY SELECT c.id, c.title, count(*) OVER (), rankflow_private.may_delete(me, s.user_id) OR rankflow_private.may_delete(me, coalesce(c.user_id, s.user_id))
    FROM public.clips c JOIN public.sessions s ON s.id = c.session_id
    WHERE s.id = p_session AND rankflow_private.together(me, s.user_id) ORDER BY c.created_at DESC LIMIT 5;
END $$;

-- ── Who may call what ──
REVOKE ALL ON FUNCTION public.team_info(), public.team_create(), public.team_join(TEXT), public.team_leave(), public.team_remove(UUID), public.team_rename(TEXT), public.library_version() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_info(), public.team_create(), public.team_join(TEXT), public.team_leave(), public.team_remove(UUID), public.team_rename(TEXT), public.library_version() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ext_link(UUID), public.ext_topics(UUID), public.ext_start_session(UUID, TEXT), public.ext_end_session(UUID, UUID),
  public.ext_save_clip(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT), public.ext_delete_clip(UUID, UUID), public.ext_recent_clips(UUID, UUID), public.picture(clips) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
