"use client";

// What RankFlow on this computer knows about clips, see server/details.js. A page asks about
// its clips, and comes back while RankFlow is still asking the sites.
import { useEffect, useState } from "react";
import { own } from "./own";
import { videoName } from "./platforms";
import { makeShared } from "./shared";

const details = makeShared({}); // name of the video -> what is known

export const knownAbout = (clip) => details.get()[videoName(clip.video_url)];

/** Something new about the video of this link, for example from its download */
export function learn(link, found) {
  const name = videoName(link);
  if (name && found) details.set({ [name]: found });
}

/** Asks once: { waiting, wait }. What is known by now can be read right after it. */
export async function askAbout(clips, key) {
  const res = await own("/api/details", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ links: clips.map((c) => c.video_url), key }) });
  if (!res.ok) return { waiting: 0, wait: 0 };
  const { known, ...rest } = await res.json();
  details.set(known);
  return rest;
}

/** Asks until nothing more comes: with "waiting" no more numbers, with "wait" no more texts and comments either. */
export async function askAll(clips, key, what, patienceMs = 60000) {
  for (const end = Date.now() + patienceMs; Date.now() < end;) {
    const answer = await askAbout(clips, key).catch(() => ({}));
    if (!answer[what]) return;
    await new Promise((r) => setTimeout(r, answer.wait * 1000));
  }
}

/** Asks until everything about these clips is known: { of, waiting }. "waiting" is how many numbers still come, and null before the first answer. */
export function useDetails(clips, key) {
  const known = details.use();
  const [waiting, setWaiting] = useState(null);
  const links = (clips || []).map((c) => c.video_url).join("\n");
  useEffect(() => {
    if (!links) return;
    let over = false, timer = null;
    const list = links.split("\n").map((video_url) => ({ video_url }));
    async function ask() {
      const answer = await askAbout(list, key).catch(() => ({ waiting: 0, wait: 0 }));
      if (over) return;
      setWaiting(answer.waiting);
      if (answer.wait) timer = setTimeout(ask, answer.wait * 1000);
    }
    ask();
    return () => { over = true; clearTimeout(timer); };
  }, [links, key]);
  return { of: (clip) => known[videoName(clip.video_url)], waiting };
}
