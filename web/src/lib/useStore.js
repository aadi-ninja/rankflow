"use client";

// Lists kept on this computer by /api/store. They are loaded together once, then
// every page reads them from memory, so changing pages never waits.
import { useSyncExternalStore } from "react";

export const EMPTY = { channels: [], uploads: {}, searches: {}, today: null, plan: [], finder: [] };

let values = null;
const NO_VISION = { hasKey: false, used: 0, limit: 0 };
let vision = NO_VISION;
let loading = null;
const listeners = new Set();
const timers = {};
const tell = () => listeners.forEach((l) => l());

function load() {
  loading ??= fetch(`/api/store?names=${Object.keys(EMPTY).join(",")}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("The saved lists could not be read."))))
    .then((found) => {
      vision = found.vision;
      values = Object.fromEntries(Object.entries(EMPTY).map(([name, empty]) => [name, found[name] ?? empty]));
      tell();
    })
    .catch(() => { loading = null; setTimeout(load, 1500); });
  return loading;
}

function subscribe(listener) {
  listeners.add(listener);
  if (!values) load();
  return () => listeners.delete(listener);
}

/** The value now. Null while it is still loading. */
export const getStore = (name) => values?.[name] ?? null;

function send(name) {
  clearTimeout(timers[name]);
  delete timers[name];
  return fetch("/api/store", {
    method: "PUT", headers: { "Content-Type": "application/json" }, keepalive: JSON.stringify(values[name]).length < 60000,
    body: JSON.stringify({ name, value: values[name] }),
  }).catch(() => {});
}

export function setStore(name, change) {
  if (!values) return;
  values = { ...values, [name]: typeof change === "function" ? change(values[name]) : change };
  tell();
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => send(name), 250);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => Object.keys(timers).forEach(send));
}

export function useStore(name) {
  const value = useSyncExternalStore(subscribe, () => getStore(name), () => null);
  return [value, (change) => setStore(name, change)];
}

/** How many Google Vision searches are used this month, after each search. */
export function setVisionUsed(used) {
  if (used == null || used === vision.used) return;
  vision = { ...vision, used };
  tell();
}

/** [{ hasKey, used, limit }, saveKey] */
export function useVision() {
  const now = useSyncExternalStore(subscribe, () => vision, () => NO_VISION);
  return [now, async (value) => {
    const res = await fetch("/api/store", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "visionKey", value }) });
    const answer = await res.json().catch(() => null);
    if (!res.ok) throw new Error(answer?.error || "The key could not be saved.");
    vision = { ...vision, hasKey: !!value.trim() };
    tell();
    return answer?.problem; // saved, but Google is not ready for it yet
  }];
}
