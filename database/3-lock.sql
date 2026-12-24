-- RankFlow, step 3 of 3: everybody sees only their own things and those of their team.
-- Run 2-team.sql right before this one, because it may have changed since the last time.
-- Versions of RankFlow before 1.4 stop working after this, so everybody updates first.
-- Afterwards each person opens RankFlow once, which gives their extension its new key.
-- undo-lock.sql goes back. No topics or clips are changed or deleted.

BEGIN;

-- Take away every old rule, whatever its name
DO $$
DECLARE rule RECORD;
BEGIN
  FOR rule IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sessions', 'clips', 'settings') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', rule.policyname, rule.tablename);
  END LOOP;
END $$;

-- Without a login the tables cannot be reached at all. With one, the rules below decide.
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sessions, clips, settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, clips, settings TO authenticated;

CREATE POLICY "Team reads topics" ON sessions FOR SELECT TO authenticated USING (rankflow_private.together((SELECT auth.uid()), user_id));
CREATE POLICY "Add own topics" ON sessions FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Change own topics" ON sessions FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Delete topics" ON sessions FOR DELETE TO authenticated USING (rankflow_private.may_delete((SELECT auth.uid()), user_id));

-- (which topics can be seen here is decided by the rule for reading topics)
CREATE POLICY "Team reads clips" ON clips FOR SELECT TO authenticated USING (session_id IN (SELECT id FROM sessions));
CREATE POLICY "Add clips" ON clips FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND session_id IN (SELECT id FROM sessions));
CREATE POLICY "Delete clips" ON clips FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM sessions s WHERE s.id = clips.session_id
  AND (rankflow_private.may_delete((SELECT auth.uid()), s.user_id) OR rankflow_private.may_delete((SELECT auth.uid()), coalesce(clips.user_id, s.user_id)))));

CREATE POLICY "Own settings" ON settings FOR ALL TO authenticated USING (id = (SELECT auth.uid())::text) WITH CHECK (id = (SELECT auth.uid())::text);

-- Nothing strange or huge gets in. What is already there stays as it is.
ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_limits, ADD CONSTRAINT sessions_limits CHECK (length(topic_name) <= 200) NOT VALID;
ALTER TABLE clips DROP CONSTRAINT IF EXISTS clips_limits, ADD CONSTRAINT clips_limits
  CHECK (rankflow_private.is_clip_link(video_url) AND length(title) <= 500 AND length(thumbnail_url) <= 400000) NOT VALID;

-- New keys for every extension, because the old ones could be read by others
UPDATE settings SET extension_key = gen_random_uuid(), extension_synced = false;

CREATE OR REPLACE FUNCTION rankflow_private.user_of(p_key UUID) RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE found UUID;
BEGIN
  SELECT u.id INTO found FROM public.settings s JOIN auth.users u ON u.id::text = s.id WHERE s.extension_key = p_key;
  IF found IS NULL THEN RAISE EXCEPTION 'Open RankFlow once, then the save buttons work again.' USING ERRCODE = '28000'; END IF;
  RETURN found;
END $$;

-- If anybody could still get in, this stops, and nothing of the above has happened
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['public.sessions', 'public.clips', 'public.settings'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = t::regclass)
      OR has_any_column_privilege('anon', t, 'SELECT, INSERT, UPDATE') OR has_table_privilege('anon', t, 'DELETE, TRUNCATE')
      OR has_table_privilege('authenticated', t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'The lock did not work for %. Nothing was changed.', t;
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
