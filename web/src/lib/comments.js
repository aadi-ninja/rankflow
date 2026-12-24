"use client";

// Reads all comments of a YouTube video, 100 at a time, while the page shows what
// is known so far. They are kept in this browser, so the next visit only asks for new ones.
import { useEffect, useSyncExternalStore } from "react";
import { judge, readComment } from "./opinions";
import { tell as write } from "./tell";
import { DAILY_POINTS, getAnswers, getComments, getVideos, pointsUsed } from "./youtube";

const READER = 1; // raise when readComment changes, so saved comments are read again
const KEEP_POINTS = 1500; // for the other pages
const KEEP_VIDEOS = 60;
const FRESH_MS = 10 * 60e3;
const AT_ONCE = 6; // questions about long conversations at the same time

const videos = new Map(); // YouTube id -> { state, total, comments, seen, ... }
const listeners = new Set();
let version = 0;
let timer = null;
let pause = 300;

// Many answers can come within one second. The page is told at most every "pause" milliseconds.
const changed = () => { timer ??= setTimeout(() => { timer = null; version++; listeners.forEach((l) => l()); }, pause); };

const nextMoment = () => new Promise((resolve) => setTimeout(resolve));

// ── Saved comments ──
let opened = null;
const wait = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
function box(mode) {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("rankflow-comments", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("videos", { keyPath: "id" }).createIndex("at", "at");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opened = null; reject(request.error); };
  });
  return opened.then((db) => db.transaction("videos", mode).objectStore("videos"));
}

async function save(v) {
  try {
    const store = await box("readwrite");
    store.put({ id: v.id, at: Date.now(), reader: READER, total: v.total, whole: v.state === "ready", comments: v.comments });
    const old = await wait(store.index("at").getAllKeys());
    for (const id of old.slice(0, -KEEP_VIDEOS)) store.delete(id);
  } catch { /* the next visit asks YouTube again */ }
}

// ── Reading ──
async function take(v, comments) {
  let fresh = 0;
  for (const [i, c] of comments.entries()) {
    if (i % 400 === 399) await nextMoment(); // keeps the page smooth
    const known = v.seen.get(c.id);
    if (known) { known.likes = c.likes; continue; }
    fresh++;
    if (!c.says) c.says = readComment(c.text);
    v.seen.set(c.id, c);
    v.comments.push(c);
  }
  v.version++;
  changed();
  return fresh;
}

const enough = () => pointsUsed() > DAILY_POINTS - KEEP_POINTS;
class Stop extends Error {}

async function again(question) {
  for (let turn = 1; ; turn++) {
    if (enough()) throw new Stop();
    try {
      return await question();
    } catch (err) {
      if (err.quota) throw new Stop();
      if (turn >= 3 || (err.status && err.status < 500 && err.reason !== "processingFailure")) throw err;
      await new Promise((resolve) => setTimeout(resolve, turn * 700));
    }
  }
}

async function read(v, apiKey) {
  const start = performance.now();
  const saved = await box("readonly").then((s) => wait(s.get(v.id))).catch(() => null);
  if (saved) {
    if (saved.reader !== READER) for (const c of saved.comments) c.says = null;
    v.total = saved.total;
    await take(v, saved.comments);
    if (saved.whole && Date.now() - saved.at < FRESH_MS) return;
  }
  const before = v.comments.length;
  const talks = new Set();
  const page = async (options) => {
    const answer = await again(() => getComments(v.id, options, apiKey));
    answer.longer.forEach((id) => talks.add(id));
    return { ...answer, fresh: await take(v, answer.comments) };
  };
  // The most liked ones first, so there is something to see at once
  const [about, best] = await Promise.all([again(() => getVideos([v.id], apiKey)).catch((err) => { if (err instanceof Stop) throw err; return []; }), page({ order: "relevance" })]);
  v.total = about[0]?.comments ?? v.total;
  if (best.next || saved) {
    for (let pageToken; ;) {
      const { next, fresh } = await page({ order: "time", pageToken });
      if (!next || (saved?.whole && !fresh)) break; // the rest is known from the last visit
      pageToken = next;
    }
  }
  // Long conversations
  const queue = [...talks];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) {
      const id = queue.shift();
      for (let pageToken; ;) {
        const { comments, next } = await again(() => getAnswers(id, pageToken, apiKey));
        await take(v, comments);
        if (!next) break;
        pageToken = next;
      }
    }
  }));
  write("Comments", `${(v.comments.length - before).toLocaleString("en-US")} new, ${v.comments.length.toLocaleString("en-US")} in all, in ${((performance.now() - start) / 1000).toFixed(1)} s: ${about[0]?.title || v.id}`, "good");
}

function open(id, apiKey) {
  const known = videos.get(id);
  if (known && known.state !== "failed" && known.state !== "stopped") return;
  const v = { id, state: "loading", total: null, error: null, comments: [], seen: new Map(), version: 0 };
  videos.set(id, v);
  read(v, apiKey).then(
    () => { v.state = "ready"; },
    (err) => {
      if (err instanceof Stop) v.state = "stopped";
      else {
        v.state = err.reason === "commentsDisabled" ? "off" : "failed";
        v.error = v.state === "off" ? "Comments are turned off" : err.message;
        write("Comments", `${err.message} ${id}`, "bad");
      }
    }
  ).then(() => { if (v.comments.length) save(v); changed(); });
}

/** Starts reading the comments of these videos. Returns a number that changes when there is something new. */
export function useComments(ids, apiKey) {
  const list = ids.join(" ");
  useEffect(() => { if (list && apiKey) list.split(" ").forEach((id) => open(id, apiKey)); }, [list, apiKey]);
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version, () => 0);
}

/** Judges the clips with the comments that are here now. The page never spends more than a tenth of its time on this. */
export function timedJudge(cuts, names) {
  const start = performance.now();
  const answer = judge(cuts.map((v) => ({ ...v, comments: videos.get(v.id)?.comments || NONE, version: videos.get(v.id)?.version || 0 })), names);
  pause = Math.max(300, Math.min(4000, (performance.now() - start) * 10));
  return answer;
}
const NONE = [];

export const commentsOf = (id) => videos.get(id);

/** Tries again after an error. */
export const readAgain = (ids, apiKey) => { ids.forEach((id) => open(id, apiKey)); changed(); };
