"use client";

import { useState } from "react";
import { prepareDownload, saveDownload } from "./downloads";

const SAVE_GAP_MS = 400; // pause between two files, so the browser does not block them

const fileName = (topic, index) => `clip_${String(index + 1).padStart(2, "0")}_${(topic || "clip").toLowerCase().replace(/[^a-z0-9\s]/g, "").trim().replace(/\s+/g, "_").slice(0, 40) || "clip"}.mp4`;

/** How far a clip is, from 0 to 100. Saving the file is the last bit. */
export const percentOf = (s) => ({ waiting: 0, running: Math.min(95, s?.percent || 0), ready: 97, done: 100, failed: 100 })[s?.state] ?? 0;
export const isBusy = (s) => ["waiting", "running", "ready"].includes(s?.state);

/** Downloads of clips, and of many clips of a topic at once. Links from the page Bulk Download are a topic with "bulk", and with "folder" if one was chosen. */
export function useDownloads(toast) {
  const [status, setStatus] = useState({}); // clip id -> { state, percent, message }
  const [runs, setRuns] = useState({}); // topic id -> ids of the clips that download together

  // "turn" is a promise to wait for between downloading and saving the file
  async function download(topic, clip, index, turn) {
    const say = (s) => setStatus((now) => ({ ...now, [clip.id]: s }));
    say({ state: "waiting" });
    try {
      const id = await prepareDownload(clip.video_url, say);
      say({ state: "ready" });
      await turn;
      await saveDownload(id, fileName(topic.topic_name, index), topic.folder);
      say({ state: "done" });
      return true;
    } catch (err) {
      say({ state: "failed", message: err.message });
      return false;
    }
  }

  // All clips start now. Each file is saved after the one before it, so they
  // arrive in order. A failed clip does not hold up the rest.
  async function downloadMany(topic, all, chosen = all) {
    setRuns((now) => ({ ...now, [topic.id]: chosen.map((c) => c.id) }));
    let saved = 0;
    let turn = Promise.resolve();
    for (const clip of chosen) {
      const before = turn;
      const work = download(topic, clip, all.indexOf(clip), before);
      turn = before.then(async () => {
        if (!(await work)) return;
        saved++;
        if (!topic.folder) await new Promise((r) => setTimeout(r, SAVE_GAP_MS));
      });
    }
    await turn;
    setRuns(({ [topic.id]: _, ...rest }) => rest);
    const failed = chosen.length - saved;
    toast(failed ? `${saved} downloaded, ${failed} failed. ${topic.bulk ? "The list on Bulk Download shows" : `Open "${topic.topic_name}" to see`} why.` : topic.bulk ? `${saved === 1 ? "The video is" : `All ${saved} videos are`} ${topic.folder ? `in "${topic.folder.name}"` : "downloaded"}.` : `All ${saved} clips of "${topic.topic_name}" downloaded.`, failed > 0);
  }

  /** { done, total, percent } while many clips of this topic download, or null */
  function progressOf(topicId) {
    const ids = runs[topicId];
    if (!ids) return null;
    return { done: ids.filter((id) => ["done", "failed"].includes(status[id]?.state)).length, total: ids.length, percent: ids.reduce((sum, id) => sum + percentOf(status[id]), 0) / ids.length };
  }

  return { status, download, downloadMany, progressOf };
}
