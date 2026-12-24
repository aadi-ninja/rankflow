"use client";

// Some clips keep their whole picture in the database. They are loaded once, a few
// at a time, and then stay in this browser.
import { supabase } from "./supabase";

const SHELF = "rankflow-pictures";
const place = (id) => `/saved-picture/${id}`;
const known = new Map(); // clip id -> promise of an address for <img>
let waiting = [];

const shelf = () => (typeof caches === "undefined" ? null : caches.open(SHELF).catch(() => null));

async function loadWaiting() {
  const group = waiting.splice(0, 6);
  if (waiting.length) setTimeout(loadWaiting, 0);
  const { data } = await supabase.from("clips").select("id,thumbnail_url").in("id", group.map((w) => w.id));
  const found = new Map((data || []).map((c) => [c.id, c.thumbnail_url]));
  group.forEach((w) => w.resolve(found.get(w.id) || null));
}

const fromDatabase = (id) => new Promise((resolve) => {
  if (!waiting.length) setTimeout(loadWaiting, 20);
  waiting.push({ id, resolve });
});

async function find(id) {
  const box = await shelf();
  const kept = await box?.match(place(id));
  if (kept) return URL.createObjectURL(await kept.blob());
  const picture = await fromDatabase(id);
  if (!picture?.startsWith("data:image/")) return null;
  const blob = await (await fetch(picture)).blob();
  box?.put(place(id), new Response(blob)).catch(() => {});
  return URL.createObjectURL(blob);
}

export function savedPicture(id) {
  if (!known.has(id)) known.set(id, find(id).catch(() => { known.delete(id); return null; }));
  return known.get(id);
}

export async function forgetPictures(ids) {
  const box = await shelf();
  for (const id of ids) {
    known.get(id)?.then((url) => url && URL.revokeObjectURL(url));
    known.delete(id);
    box?.delete(place(id));
  }
}
