// Saving clips in a database where database/2-team.sql was not run yet: straight into
// the tables, without teams. The Sync Key is the id of the user then.
const TABLES = {
  ext_link: async (key) => { await ask(`settings?id=eq.${key}`, "PATCH", { extension_synced: true }); return true; },
  ext_topics: async (key) => (await ask(`sessions?user_id=eq.${key}&select=id,topic_name,created_at,clips(id)&order=created_at.desc&limit=20`)).map((t) => ({ ...t, clips: t.clips.length })),
  ext_start_session: (key, { p_topic }) => ask("sessions", "POST", { topic_name: p_topic, user_id: key, status: "active" }),
  ext_end_session: async (key, { p_session }) => { await ask(`sessions?id=eq.${p_session}`, "PATCH", { status: "ended" }); return true; },
  ext_save_clip: (key, c) => ask("clips", "POST", { session_id: c.p_session, video_url: c.p_url, title: c.p_title, platform: c.p_platform, thumbnail_url: c.p_thumbnail, view_count: Math.min(c.p_views, 2147483647) }),
  ext_delete_clip: async (key, { p_clip }) => (await ask(`clips?id=eq.${p_clip}`, "DELETE")).length > 0,
  ext_recent_clips: async (key, { p_session }) => (await ask(`clips?session_id=eq.${p_session}&select=id,title&order=created_at.desc`)).map((c, i, all) => ({ ...c, total: all.length, may_delete: true })).slice(0, 5),
};
