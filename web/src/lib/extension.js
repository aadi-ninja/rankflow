"use client";

// Connects the Chrome extension: gives it the key of whoever is signed in, through
// extension/content-rankflow.js. Nobody has to copy anything.
import { useEffect } from "react";
import { makeShared } from "./shared";
import { supabase } from "./supabase";

// state: looking, connected, missing, old (before 1.4, it cannot connect by itself) or updating
const nothing = { state: "looking", folder: null, newest: null, key: null, error: null };
const extension = makeShared(nothing);
const { get, set } = extension;
let account = null;

const greet = () => get().key && window.postMessage({ to: "rankflow-extension", key: get().key, account, newest: get().newest }, location.origin);

async function connect(userId) {
  account = userId;
  const setup = await fetch("/api/setup").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const row = (columns) => supabase.from("settings").select(columns).eq("id", userId).maybeSingle();
  // Without database/2-team.sql there are no own keys yet: then the id of the user is the key
  const mine = async () => {
    const answer = await row("extension_key,extension_synced");
    if (answer.error?.code !== "42703") return answer;
    const { data, error } = await row("extension_synced");
    return { data: data && { ...data, extension_key: userId }, error };
  };
  let { data, error } = await mine();
  if (!data && !error) {
    // First visit: this row holds the keys of this user
    await supabase.from("settings").insert({ id: userId, user_id: userId });
    ({ data } = await mine());
  }
  if (account !== userId) return;
  set({ folder: setup?.folder, newest: setup?.version, key: data?.extension_key || null });
  greet();
  // Without an answer there is no extension on this page
  setTimeout(() => { if (get().state === "looking") set({ state: data?.extension_synced ? "old" : "missing" }); }, 1500);
}

function listen({ source, origin, data }) {
  if (source !== window || origin !== location.origin || data?.to !== "rankflow-page") return;
  if (data.here) greet();
  else set({ state: data.updating ? "updating" : data.linked ? "connected" : get().state, error: data.error || null });
}

/** Used once, by the page around all others. */
export function useConnect(userId) {
  useEffect(() => {
    if (!userId || !supabase) return;
    window.addEventListener("message", listen);
    connect(userId);
    return () => window.removeEventListener("message", listen);
  }, [userId]);
}

export const useExtension = extension.use;
