"use client";

// The user's saved topics and clips, kept in memory so the pages open at once.
import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase";

const nothing = { userId: null, sessions: null, clips: {}, error: null };
let state = nothing;
const listeners = new Set();
const set = (change) => { state = { ...state, ...change }; listeners.forEach((l) => l()); };
const waiting = new Map();

export async function loadSessions(userId = state.userId) {
  if (!supabase || !userId) return;
  const { data, error } = await supabase.from("sessions").select("*, clips(count)").eq("user_id", userId).order("created_at", { ascending: false });
  set(error ? { error: "Your topics could not be loaded. Check your internet connection." } : { sessions: data, error: null });
}

export function loadClips(sessionId, again = false) {
  if (!again && (state.clips[sessionId] || waiting.has(sessionId))) return waiting.get(sessionId);
  const work = Promise.resolve(supabase.from("clips").select("*").eq("session_id", sessionId).order("created_at", { ascending: true }))
    .then(({ data, error }) => {
      if (error) set({ error: "The clips could not be loaded. Try again." });
      else set({ clips: { ...state.clips, [sessionId]: data }, error: null });
    })
    .finally(() => waiting.delete(sessionId));
  waiting.set(sessionId, work);
  return work;
}

const failed = "This could not be deleted. Check your internet connection and try again.";

/** Deletes clips of one topic for good. */
export async function deleteClips(sessionId, ids) {
  const { data, error } = await supabase.from("clips").delete().eq("session_id", sessionId).in("id", ids).select("id");
  if (error || !data.length) throw new Error(failed);
  const gone = new Set(data.map((c) => c.id));
  const left = (state.clips[sessionId] || []).filter((c) => !gone.has(c.id));
  set({
    clips: { ...state.clips, [sessionId]: left },
    sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, clips: [{ count: left.length }] } : s)),
  });
  return gone.size;
}

/** Deletes a topic for good. The database deletes its clips with it. */
export async function deleteTopic(id) {
  const { data, error } = await supabase.from("sessions").delete().eq("id", id).eq("user_id", state.userId).select("id");
  if (error || !data.length) throw new Error(failed);
  const clips = { ...state.clips };
  delete clips[id];
  set({ clips, sessions: state.sessions.filter((s) => s.id !== id) });
}

export function useLibrary(user) {
  const now = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => nothing);
  useEffect(() => {
    if (!user || state.userId === user.id) return;
    set({ ...nothing, userId: user.id });
    loadSessions(user.id);
  }, [user]);
  return now;
}
