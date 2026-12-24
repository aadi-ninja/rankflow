"use client";

// The YouTube key from the user's settings, loaded once for all pages.
import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase";

let state = { userId: null, key: null, loaded: false }; // loaded stays false until the database has answered
const listeners = new Set();
const set = (next) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };
const nothing = { userId: null, key: null, loaded: false };

export function setApiKey(key) { set({ key }); }

async function load(userId) {
  const { data, error } = await supabase.from("settings").select("youtube_api_key").eq("id", userId).maybeSingle();
  if (state.userId !== userId) return;
  if (error) setTimeout(load, 5000, userId);
  else set({ key: data?.youtube_api_key || null, loaded: true });
}

export function useApiKey(user) {
  const now = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => nothing);
  useEffect(() => {
    if (!user || !supabase || state.userId === user.id) return;
    set({ userId: user.id, key: null, loaded: false });
    load(user.id);
  }, [user]);
  return now;
}
