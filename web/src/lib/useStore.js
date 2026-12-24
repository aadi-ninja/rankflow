"use client";

// Lists kept on this computer by /api/store. They are loaded together once, then
// every page reads them from memory, so changing pages never waits.
import { useSyncExternalStore } from "react";

export const EMPTY = { channels: [], uploads: {}, searches: {}, today: null, plan: [], finder: [] };

let values = null;
let loading = null;
const listeners = new Set();
const timers = {};
const tell = () => listeners.forEach((l) => l());

function take(found) {
  values = Object.fromEntries(Object.entries(EMPTY).map(([name, empty]) => [name, found[name] ?? empty]));
  // The morning message used some of today's YouTube points
  try { if (found.today?.points) localStorage.setItem("rf_points_morning", JSON.stringify(found.today.points)); } catch { /* only the counter is lost */ }
  tell();
}

function load() {
  loading ??= fetch(`/api/store?names=${Object.keys(EMPTY).join(",")}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("The saved lists could not be read."))))
    .then(take)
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

// The morning message changes these lists while a page may still be open
let readAt = Date.now();
async function readAgain() {
  if (!values || document.visibilityState !== "visible" || Date.now() - readAt < 10 * 60e3) return;
  readAt = Date.now();
  const found = await fetch(`/api/store?names=${Object.keys(EMPTY).join(",")}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!found || Object.keys(timers).length) return; // something here was just changed and is not saved yet
  take(found);
}

if (typeof window !== "undefined") {
  window.addEventListener("focus", readAgain);
  document.addEventListener("visibilitychange", readAgain);
  window.addEventListener("pagehide", () => Object.keys(timers).forEach(send));
}

export function useStore(name) {
  const value = useSyncExternalStore(subscribe, () => getStore(name), () => null);
  return [value, (change) => setStore(name, change)];
}
