"use client";

// Where the picture of a clip comes from: the database, or RankFlow on this computer,
// which asks the site for it. Every picture is loaded once and then stays in this browser.
import { own } from "./own";
import { supabase } from "./supabase";

const SHELF = "rankflow-pictures";
const place = (id) => `/saved-picture/${id}`;
const known = new Map(); // clip id -> address for <img>, or null if there is no picture
let waiting = [];

/** The address if the picture was loaded before. undefined means that nobody asked yet. */
export const knownPicture = (id) => known.get(id);

const shelf = () => (typeof caches === "undefined" ? null : caches.open(SHELF).catch(() => null));

async function loadWaiting() {
  const group = waiting.splice(0, 6);
  if (waiting.length) setTimeout(loadWaiting, 0);
  const { data, error } = await supabase.from("clips").select("id,thumbnail_url").in("id", group.map((w) => w.id));
  const found = new Map((data || []).map((c) => [c.id, c.thumbnail_url]));
  group.forEach((w) => (error ? w.reject(new Error(error.message)) : w.resolve(found.get(w.id) || null)));
}

const askDatabase = (id) => new Promise((resolve, reject) => {
  if (!waiting.length) setTimeout(loadWaiting, 20);
  waiting.push({ id, resolve, reject });
});

/** Some clips keep their whole picture in the database. */
async function fromDatabase(id) {
  const box = await shelf();
  const kept = await box?.match(place(id));
  if (kept) return kept.blob();
  const picture = await askDatabase(id);
  if (!/^data:image\/(jpeg|png|webp|gif|avif);/.test(picture)) return null;
  const blob = await (await fetch(picture)).blob();
  box?.put(place(id), new Response(blob)).catch(() => {});
  return blob;
}

/** RankFlow asks the site. A lost picture takes a few seconds, but only the first time. */
async function fromSite({ picture, video_url }, signal) {
  const link = picture === "saved" ? "" : picture || "";
  while (!signal.aborted) {
    const res = await own(`/api/thumbnail?${new URLSearchParams({ url: link, video: video_url })}`, { signal });
    if (res.status !== 202) return res.ok ? res.blob() : null;
    await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get("Retry-After")) || 3)));
  }
}

/** Resolves with an address for <img>, or null if there is no picture. Fails without a connection, and works again later. */
export async function pictureOf(clip, signal) {
  if (!known.has(clip.id)) {
    const blob = (clip.picture === "saved" && (await fromDatabase(clip.id))) || (await fromSite(clip, signal));
    if (!signal.aborted) known.set(clip.id, blob ? URL.createObjectURL(blob) : null);
  }
  return known.get(clip.id);
}

export async function forgetPictures(ids) {
  const box = await shelf();
  for (const id of ids) {
    if (known.get(id)) URL.revokeObjectURL(known.get(id));
    known.delete(id);
    box?.delete(place(id));
  }
}
