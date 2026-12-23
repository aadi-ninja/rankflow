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

export function useLibrary(user) {
  const now = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => nothing);
  useEffect(() => {
    if (!user || state.userId === user.id) return;
    set({ ...nothing, userId: user.id });
    loadSessions(user.id);
  }, [user]);
  return now;
}

/** Saves a clip under a topic and makes the topic if there is none with this name. */
export async function saveClip(topicName, clip) {
  const name = topicName.trim();
  let session = state.sessions?.find((s) => s.topic_name.trim().toLowerCase() === name.toLowerCase());
  if (!session) {
    const { data, error } = await supabase.from("sessions").insert({ topic_name: name, user_id: state.userId, status: "ended" }).select().single();
    if (error) throw new Error("The topic could not be made. Try again.");
    session = data;
  }
  const { error } = await supabase.from("clips").insert({
    session_id: session.id, video_url: clip.url, title: clip.title || "Clip", platform: clip.platform,
    thumbnail_url: clip.thumbnail || null, view_count: Math.min(clip.views || 0, 2147483647),
  });
  if (error) throw new Error("The clip could not be saved. Try again.");
  await Promise.all([loadSessions(), loadClips(session.id, true)]);
}
