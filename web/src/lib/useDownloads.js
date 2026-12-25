"use client";

import { useState } from "react";
import { fileName, inOrder, numbersOf } from "./clips";
import { askAll, knownAbout, learn } from "./details";
import { prepareDownload, saveDownload } from "./downloads";

const SAVE_GAP_MS = 400; // pause between two files, so the browser does not block them

/** How far a clip is, from 0 to 100. Saving the file is the last bit. */
export const percentOf = (s) => ({ waiting: 0, running: Math.min(95, s?.percent || 0), ready: 97, done: 100, failed: 100 })[s?.state] ?? 0;
export const isBusy = (s) => ["waiting", "running", "ready"].includes(s?.state);

const hasNumber = (clip) => { const { views, likes } = numbersOf(clip, knownAbout(clip)); return views != null || likes != null; };

/**
 * Downloads of clips, and of many clips of a topic at once. Links from the page Bulk Download are
 * a topic with "bulk", and with "folder" if one was chosen. "by" is the number the clips of a
 * topic are sorted by, and "key" the one for YouTube, which knows the numbers of its videos.
 */
export function useDownloads(toast, { by, key } = {}) {
  const [status, setStatus] = useState({}); // clip id -> { state, percent, message }
  const [runs, setRuns] = useState({}); // topic id -> { ids, looking } of the clips that download together

  const say = (clip, s) => setStatus((now) => ({ ...now, [clip.id]: s }));
  const forget = (topicId) => setRuns(({ [topicId]: _, ...rest }) => rest);

  /** Resolves with { id, details } once the video waits on the server, or with null if it failed. */
  async function load(clip, strip) {
    say(clip, { state: "waiting" });
    try {
      const video = await prepareDownload(clip.video_url, (s) => say(clip, s), strip);
      learn(clip.video_url, video.details);
      say(clip, { state: "ready" });
      return video;
    } catch (err) {
      say(clip, { state: "failed", message: err.message });
      return null;
    }
  }

  async function save(topic, clip, index, { id, details }) {
    try {
      // A short link does not say which video it is, so only its download knows the numbers
      await saveDownload(id, fileName(topic.topic_name, index, clip, knownAbout(clip) || details, by), topic.folder);
      say(clip, { state: "done" });
      return true;
    } catch (err) {
      say(clip, { state: "failed", message: err.message });
      return false;
    }
  }

  async function download(topic, clip, index) {
    const video = await load(clip, !topic.bulk);
    if (video) await save(topic, clip, index, video);
  }

  // All clips start now. Each file is saved after the one before it, so they
  // arrive in order. A failed clip does not hold up the rest.
  async function downloadMany(topic, clips, chosen = clips) {
    setRuns((now) => ({ ...now, [topic.id]: { ids: chosen.map((c) => c.id) } }));
    const loading = new Map(chosen.map((clip) => [clip, load(clip, !topic.bulk)]));
    let order = clips;
    if (by && by !== "saved") {
      // Numbers that nobody asked for before come with the downloads, and they decide the order
      await askAll(clips, key, "waiting");
      await Promise.all(clips.filter((c) => !hasNumber(c)).map((c) => loading.get(c)));
      order = inOrder(clips, by, knownAbout);
    }
    let saved = 0;
    for (const [index, clip] of order.entries()) {
      const video = await loading.get(clip);
      if (!video || !(await save(topic, clip, index, video))) continue;
      saved++;
      if (!topic.folder) await new Promise((r) => setTimeout(r, SAVE_GAP_MS));
    }
    forget(topic.id);
    const failed = chosen.length - saved;
    toast(failed ? `${saved} downloaded, ${failed} failed. ${topic.bulk ? "The list on Bulk Download shows" : `Open "${topic.topic_name}" to see`} why.` : topic.bulk ? `${saved === 1 ? "The video is" : `All ${saved} videos are`} ${topic.folder ? `in "${topic.folder.name}"` : "downloaded"}.` : `All ${saved} clips of "${topic.topic_name}" downloaded.`, failed > 0);
  }

  /** Loads clips only to keep small pictures of them, see server/strips.js. Nothing is saved. */
  async function lookAt(topic, clips) {
    setRuns((now) => ({ ...now, [topic.id]: { ids: clips.map((c) => c.id), looking: true } }));
    const done = await Promise.all(clips.map((clip) => load(clip, "only")));
    // Afterwards the page shows again which clips were downloaded before
    setStatus((now) => ({ ...now, ...Object.fromEntries(clips.filter((_, i) => done[i]).map((c) => [c.id, status[c.id]])) }));
    forget(topic.id);
  }

  /** { done, total, percent, looking } while many clips of this topic download, or null */
  function progressOf(topicId) {
    if (!runs[topicId]) return null;
    const { ids, looking } = runs[topicId];
    return { looking, done: ids.filter((id) => ["done", "failed"].includes(status[id]?.state)).length, total: ids.length, percent: ids.reduce((sum, id) => sum + percentOf(status[id]), 0) / ids.length };
  }

  return { status, download, downloadMany, lookAt, progressOf };
}
