-- ==================================
-- RankFlow: undo supabase-lock.sql
-- ==================================
-- Opens the database again, the way it was before. Only for when something
-- does not work after the lock. The old Sync Keys work again after this.

BEGIN;
DROP POLICY IF EXISTS "Own sessions" ON sessions;
DROP POLICY IF EXISTS "Clips of own sessions" ON clips;
DROP POLICY IF EXISTS "Own settings" ON settings;
GRANT ALL ON sessions, clips, settings TO anon, authenticated;
CREATE POLICY "Users manage own sessions" ON sessions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Users manage own clips" ON clips FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Users manage own settings" ON settings FOR ALL USING (true) WITH CHECK (true);
DROP FUNCTION IF EXISTS public.ext_link(UUID), public.ext_start_session(UUID, TEXT), public.ext_end_session(UUID, UUID),
  public.ext_save_clip(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT), public.ext_delete_clip(UUID, UUID), public.ext_recent_clips(UUID, UUID),
  rankflow_private.user_of(UUID);
ALTER TABLE settings DROP COLUMN IF EXISTS extension_key;
NOTIFY pgrst, 'reload schema';
COMMIT;
