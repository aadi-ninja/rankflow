"use client";

// Lists kept on this computer by /api/store. They are loaded together once, then
// every page reads them from memory, so changing pages never waits.
import { useSyncExternalStore } from "react";
import { own, setUnsaved } from "./own";

export const EMPTY = { channels: [], uploads: {}, searches: {}, today: null, plan: [], finder: [] };
const ALL = `/api/store?names=${Object.keys(EMPTY).join(",")}`;

let values = null;
let loading = null;
let changes = 0;
const listeners = new Set();
const unsaved = new Map(); // list -> timer. From a change until it is on the disk
const tell = () => listeners.forEach((l) => l());

// Pages only work out their numbers again for lists that are really different
const kept = (old, now) => (old !== undefined && JSON.stringify(old) === JSON.stringify(now) ? old : now);

function take(found) {
  values = Object.fromEntries(Object.entries(EMPTY).map(([name, empty]) => [name, kept(values?.[name], found[name] ?? empty)]));
  // The morning message used some of today's YouTube points
  try { if (found.today?.points) localStorage.setItem("rf_points_morning", JSON.stringify(found.today.points)); } catch { /* only the counter is lost */ }
  tell();
}

function load() {
  loading ??= own(ALL)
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

function saveIn(name, ms) {
  clearTimeout(unsaved.get(name));
  unsaved.set(name, setTimeout(send, ms, name));
}

async function send(name) {
  const value = values[name];
  const body = JSON.stringify({ name, value });
  const saved = await own("/api/store", { method: "PUT", headers: { "Content-Type": "application/json" }, keepalive: body.length < 60000, body }).then((r) => r.ok, () => false);
  if (values[name] !== value) return; // changed again in the meantime, so it is saved again soon
  if (saved) unsaved.delete(name);
  else saveIn(name, 3000);
  if (!saved || !unsaved.size) setUnsaved(!saved);
}

// Several tabs of RankFlow may be open. Each one hears what the others change.
const others = typeof window === "undefined" ? null : new BroadcastChannel("rankflow-lists");

export function setStore(name, change) {
  if (!values) return;
  const value = typeof change === "function" ? change(values[name]) : change;
  values = { ...values, [name]: value };
  changes++;
  tell();
  others?.postMessage({ name, value });
  saveIn(name, 250);
}

// The morning message changes these lists while a page may still be open
let readAt = Date.now();
async function readAgain() {
  if (!values || document.visibilityState !== "visible" || Date.now() - readAt < 10 * 60e3) return;
  readAt = Date.now();
  const before = changes;
  const found = await own(ALL).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (found && changes === before && !unsaved.size) take(found); // else something here is newer
}

if (others) {
  others.onmessage = ({ data: { name, value } }) => {
    if (!values) return;
    values = { ...values, [name]: value };
    changes++;
    tell();
  };
  window.addEventListener("focus", readAgain);
  document.addEventListener("visibilitychange", readAgain);
  window.addEventListener("pagehide", () => [...unsaved.keys()].forEach(send));
}

export function useStore(name) {
  const value = useSyncExternalStore(subscribe, () => getStore(name), () => null);
  return [value, (change) => setStore(name, change)];
}
