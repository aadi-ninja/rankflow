"use client";

// The topics and clips of the whole team, kept in memory so everything opens at
// once. The rules about who may do what are in database/2-team.sql.
import { useEffect } from "react";
import { addToCopy, lastCopy, readCopies } from "./backup";
import { forgetPictures } from "./pictures";
import { makeShared } from "./shared";
import { supabase } from "./supabase";
import { tell } from "./tell";

// team: { owner, code, members: [{ id, name, picture }] }, or null when working alone
// teams: false while database/2-team.sql was not run. Then everybody has only their own library.
const nothing = { userId: null, teams: true, team: null, topics: null, clips: {}, version: null, loading: false, error: null };
const library = makeShared(nothing);
const { get, set } = library;

const LOOK_EVERY = 20000;
const ROWS = 1000; // the most the database sends at once
const CLIP = "id,session_id,video_url,title,platform,view_count,created_at";

async function ask(request) {
  const { data, error } = await request;
  // P0001 is a sentence written for people, in 2-team.sql
  if (error) throw new Error(error.code === "P0001" ? error.message : "The library did not answer. Check your internet connection.");
  return data;
}

// ── Loading ──

async function readVersion() {
  if (get().teams) {
    const { data, error } = await supabase.rpc("library_version");
    if (error?.code !== "PGRST202") return ask({ data, error }); // that one means the function is not there
    set({ teams: false });
  }
  return JSON.stringify(await Promise.all(["sessions", "clips"].map((name) => ask(supabase.from(name).select("created_at").order("created_at", { ascending: false }).limit(1)))));
}

let loading = null;
/** Loads again after a change. What is loading already may not know about it yet. */
async function loadChanged() {
  await loading;
  await loadLibrary();
}

/** Topics with who made them and who added clips. Pictures and links come later, topic by topic. */
export function loadLibrary() {
  loading ??= (async () => {
    const { userId } = get();
    set({ loading: true });
    try {
      const version = await readVersion();
      const { teams } = get();
      const team = teams ? await ask(supabase.rpc("team_info")) : null;
      const people = team ? team.members.map((m) => m.id) : [userId];
      const rows = [];
      for (let page; !page || page.length === ROWS;) {
        page = await ask(supabase.from("sessions").select(`id,topic_name,created_at,user_id,clips(id,created_at${teams ? ",user_id" : ""})`).in("user_id", people)
          .order("created_at", { ascending: false }).range(rows.length, rows.length + ROWS - 1));
        rows.push(...page);
      }
      if (get().userId !== userId) return;
      const topics = rows.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, user_id: c.user_id || t.user_id })), last: t.clips.reduce((last, c) => (c.created_at > last ? c.created_at : last), t.created_at) }))
        .sort((a, b) => b.last.localeCompare(a.last));
      const known = get().clips, clips = {};
      const changed = topics.filter((t) => {
        if (!known[t.id]) return false;
        clips[t.id] = known[t.id];
        return known[t.id].map((c) => c.id).sort().join() !== t.clips.map((c) => c.id).sort().join();
      });
      set({ version, team, topics, clips, error: null });
      changed.forEach((t) => wantClips(t.id, true));
      copySoon();
    } catch (err) {
      set({ error: err.message });
    } finally {
      loading = null;
      set({ loading: false });
    }
  })();
  return loading;
}

/** Loads the library of this person, if that did not happen yet. */
export async function openLibrary(userId) {
  if (get().userId !== userId) set({ ...nothing, userId });
  if (!get().topics) await loadLibrary();
}

/** Loads again, but only if somebody added or deleted something. */
async function look() {
  if (document.visibilityState !== "visible" || loading) return;
  if (!get().topics) return void (get().error && loadLibrary()); // there was no internet before
  const version = await readVersion().catch(() => null);
  if (version && version !== get().version) await loadLibrary();
}

const wanted = new Set(), underway = new Set();
/** Asks for the clips of a topic. Topics that are asked for at the same moment come together. */
export function wantClips(id, again = false) {
  if (underway.has(id) || wanted.has(id) || (get().clips[id] && !again)) return;
  if (!wanted.size) setTimeout(loadWanted, 30);
  wanted.add(id);
}

function loadWanted() {
  inGroups(wanted).forEach(loadClips);
  wanted.clear();
}

/** Topics that together have few enough clips for one answer */
function inGroups(ids, most = 100) {
  const counts = new Map((get().topics || []).map((t) => [t.id, t.clips.length]));
  const groups = [];
  let size = Infinity;
  for (const id of ids) {
    const count = counts.get(id) || 0;
    if (size + count > ROWS / 2 || groups.at(-1).length >= most) { groups.push([]); size = 0; }
    groups.at(-1).push(id);
    size += count;
  }
  return groups;
}

/** { topic id: its clips } */
async function readClips(ids) {
  const owner = new Map(get().topics.map((t) => [t.id, t.user_id]));
  const { teams } = get();
  const from = (columns) => supabase.from("clips").select(columns).in("session_id", ids);
  const [rows, links] = await Promise.all([
    ask(from(teams ? `${CLIP},user_id,picture` : CLIP).order("created_at", { ascending: true }).order("id", { ascending: true })),
    teams ? [] : ask(from("id,thumbnail_url").not("thumbnail_url", "like", "data:*")),
  ]);
  const link = new Map(links.map((c) => [c.id, c.thumbnail_url]));
  const found = Object.fromEntries(ids.map((id) => [id, []]));
  for (const c of rows) found[c.session_id].push({ picture: link.get(c.id) || "saved", ...c, user_id: c.user_id || owner.get(c.session_id) });
  return found;
}

async function loadClips(ids) {
  ids.forEach((id) => underway.add(id));
  try {
    const found = await readClips(ids);
    set({ clips: { ...get().clips, ...found }, error: null });
  } catch (err) {
    set({ error: err.message });
  } finally {
    ids.forEach((id) => underway.delete(id));
  }
}

// ── Changing ──

/** Own things, and for the owner of the team everything. */
export const mayDelete = (owner) => { const { userId, team } = get(); return owner === userId || team?.owner === userId; };

export async function addTopic(name) {
  const [topic] = await ask(supabase.from("sessions").insert({ topic_name: name, user_id: get().userId, status: "active" }).select("id"));
  await loadChanged();
  return topic.id;
}

const notDeleted = "This could not be deleted. Somebody else may have deleted it already.";

/** What is deleted here goes into the copy of today first, so that it can come back. Without the copy nothing is deleted. */
async function keepDeleted(topicId, ids) {
  const topic = get().topics.find((t) => t.id === topicId);
  const clips = get().clips[topicId] || (await readClips([topicId]))[topicId];
  await addToCopy(get().userId, [{ ...copyOf(topic, ids ? clips.filter((c) => ids.includes(c.id)) : clips), deleted: !ids }]);
}

export async function deleteClips(topicId, ids) {
  await keepDeleted(topicId, ids);
  const gone = (await ask(supabase.from("clips").delete().eq("session_id", topicId).in("id", ids).select("id"))).map((c) => c.id);
  if (!gone.length) throw new Error(notDeleted);
  forgetPictures(gone);
  const left = (c) => !gone.includes(c.id);
  set({
    clips: { ...get().clips, [topicId]: (get().clips[topicId] || []).filter(left) },
    topics: get().topics.map((t) => (t.id === topicId ? { ...t, clips: t.clips.filter(left) } : t)),
  });
  return gone.length;
}

/** The database deletes the clips of the topic with it. */
export async function deleteTopic(id) {
  await keepDeleted(id);
  if (!(await ask(supabase.from("sessions").delete().eq("id", id).select("id"))).length) throw new Error(notDeleted);
  forgetPictures(get().topics.find((t) => t.id === id)?.clips.map((c) => c.id) || []);
  const clips = { ...get().clips };
  delete clips[id];
  set({ clips, topics: get().topics.filter((t) => t.id !== id) });
}

// ── Copies on this computer ── The free database keeps none.

const copyOf = ({ id, topic_name, created_at, user_id }, clips) => ({ id, topic_name, created_at, user_id, clips });
let copied = null, soon = null;

/** A copy of everything, once a day, when the page has time for it. */
function copySoon(wait = 15000) {
  clearTimeout(soon);
  soon = setTimeout(() => keepCopy().catch((err) => {
    tell("Library", `today's copy is not made yet: ${err.message}`, "warn");
    copySoon(10 * 60e3);
  }), wait);
}

async function keepCopy() {
  const { userId, topics } = get();
  const day = new Date().toLocaleDateString("en-CA");
  if (copied === userId + day || !topics?.length) return;
  if ((await lastCopy(userId))?.day !== day) {
    const clips = {};
    for (const ids of inGroups(topics.map((t) => t.id), 25)) Object.assign(clips, await readClips(ids));
    if (get().userId !== userId) return;
    await addToCopy(userId, topics.map((t) => copyOf(t, clips[t.id])), true);
  }
  copied = userId + day;
}

/** Topics and clips that are in the copies but not in the library any more: [{ ...topic, gone, day, clips }] */
export async function findDeleted(userId) {
  await openLibrary(userId);
  await loadChanged();
  if (get().error) throw new Error(get().error);
  const { team } = get(), here = inLibrary();
  return (await readCopies(userId))
    .map((t) => ({ ...t, gone: !here.has(t.id), clips: t.clips.filter((c) => !here.get(t.id)?.has(c.id)) }))
    // Topics of somebody who left the team are gone here, but nobody deleted them
    .filter((t) => t.clips.length && (!t.gone || t.deleted || t.user_id === userId || team?.members.some((m) => m.id === t.user_id)))
    .map((t) => ({ ...t, day: t.clips.map((c) => c.day).sort().at(-1) }))
    .sort((a, b) => b.day.localeCompare(a.day));
}

/** topic id -> the ids of its clips */
const inLibrary = () => new Map(get().topics.map((t) => [t.id, new Set(t.clips.map((c) => c.id))]));

/** Puts them into the library again. They belong to the person who does this. */
export async function bringBack(list) {
  await loadChanged(); // a part of it may be there already
  const { userId } = get(), here = inLibrary();
  const topics = list.filter((t) => !here.has(t.id)).map(({ id, topic_name, created_at }) => ({ id, topic_name: (topic_name || "").slice(0, 200), created_at, user_id: userId, status: "active" }));
  if (topics.length) await ask(supabase.from("sessions").insert(topics).select("id"));
  const clips = list.flatMap((t) => t.clips.filter((c) => !here.get(t.id)?.has(c.id)).map(({ id, video_url, title, platform, view_count, created_at, picture }) => ({
    id, session_id: t.id, user_id: userId, video_url, title: (title || "").slice(0, 500), platform, view_count, created_at, thumbnail_url: picture === "saved" ? null : picture,
  })));
  for (let i = 0; i < clips.length; i += ROWS / 2) await ask(supabase.from("clips").insert(clips.slice(i, i + ROWS / 2)).select("id"));
  await loadChanged();
}

// ── The team ──

const change = (name) => async (args) => { await ask(supabase.rpc(name, args)); await loadChanged(); };
export const createTeam = change("team_create");
export const joinTeam = (code) => change("team_join")({ p_code: code });
export const leaveTeam = change("team_leave");
export const removeMember = (id) => change("team_remove")({ p_user: id });
export const renameMe = (name) => change("team_rename")({ p_name: name });

export function useLibrary(user, active) {
  const now = library.use();
  useEffect(() => {
    if (user && supabase) openLibrary(user.id);
  }, [user]);
  // Clips of others and from the extension appear by themselves
  useEffect(() => {
    if (!active) return;
    look();
    const timer = setInterval(look, LOOK_EVERY);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [active]);
  return now;
}
