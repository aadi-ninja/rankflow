-- Undoes 3-lock.sql: versions of RankFlow before 1.4 work again, and there are no
-- rules any more about who sees what. Only for when the lock causes a problem.
-- Run 2-team.sql again afterwards.

BEGIN;
DO $$
DECLARE rule RECORD;
BEGIN
  FOR rule IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sessions', 'clips', 'settings') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', rule.policyname, rule.tablename);
  END LOOP;
END $$;
ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_limits;
ALTER TABLE clips DROP CONSTRAINT IF EXISTS clips_limits;
GRANT ALL ON sessions, clips, settings TO anon, authenticated;
CREATE POLICY "Users manage own sessions" ON sessions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Users manage own clips" ON clips FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Users manage own settings" ON settings FOR ALL USING (true) WITH CHECK (true);
DROP FUNCTION IF EXISTS rankflow_private.user_of(UUID); -- 2-team.sql makes the one from before the lock
NOTIFY pgrst, 'reload schema';
COMMIT;
