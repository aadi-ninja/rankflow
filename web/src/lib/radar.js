"use client";

// Asks YouTube and keeps the answers in the lists of this computer.
import { fetchMarket, fetchUploads } from "./market";
import { DAY } from "./numbers";
import { topicWords } from "./topics";
import { getStore, setStore } from "./useStore";
import { getVideos, searchVideos } from "./youtube";

function keepSearch(name, value) {
  setStore("searches", (all) => {
    // Old topic lookups go away by themselves
    const isTopic = ([key]) => key.startsWith("topic:");
    const topics = Object.entries(all).filter(isTopic).filter(([, s]) => Date.now() - s.at < 3 * DAY).slice(-60);
    return { ...Object.fromEntries([...Object.entries(all).filter((e) => !isTopic(e)), ...topics]), [name]: { at: Date.now(), ...value } };
  });
}

/** Ranking videos of the last days. Saved under the number of days. */
export async function searchMarket(days, apiKey, options) {
  const { found, missed } = await fetchMarket(days, apiKey, options);
  keepSearch(String(days), found);
  return { missed };
}

const asking = new Map(); // a search that is still running is not paid for twice

/** The most viewed ranking videos about one topic, posted in the last days. */
export async function searchTopic(topic, days, apiKey) {
  const name = `topic:${[...topicWords(topic)].sort().join(" ") || topic.toLowerCase()}|${days}`;
  const saved = getStore("searches")?.[name];
  if (saved && Date.now() - saved.at < DAY / 2) return saved.videos;
  if (!asking.has(name)) {
    asking.set(name, (async () => {
      const videos = await getVideos(await searchVideos({ q: `ranking ${topic}`, days }, apiKey), apiKey);
      keepSearch(name, { videos });
      return videos;
    })().finally(() => asking.delete(name)));
  }
  return asking.get(name);
}

/** Looks at watched channels again. */
export async function refreshUploads(channels, apiKey) {
  const { stats, uploads } = await fetchUploads(channels, getStore("uploads") || {}, apiKey);
  // Subscribers and total views change too
  setStore("channels", (all) => all.map((c) => (stats[c.id] ? { ...c, ...stats[c.id] } : c)));
  setStore("uploads", (all) => ({ ...all, ...uploads }));
}
