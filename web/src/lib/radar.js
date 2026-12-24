"use client";

// Finds topics that are taking off, from searches and from watched channels.
import { sameTopic, topicName, topicWords } from "./topics";
import { getStore, setStore } from "./useStore";
import { getChannels, getUploads, getVideos, searchVideos } from "./youtube";

const QUICK = ["Ranking Best", "Ranking Funniest", "Ranking the", "Ranking Most", "Ranking worst", "ranking", "Ranking cute", "Ranking satisfying"];
const DEEP = [...QUICK, "Ranking Funny", "Ranking Hilarious", "Ranking top 5", "Top 5", "Ranking why", "Ranking Animal", "Ranking impressive",
  "DONT CHECK THE SOUND", "DONT CLICK THE SOUND", "DON'T CHECK THE SOUND", "DON'T CLICK THE SOUND"];
export const searchCost = (deep) => (deep ? DEEP : QUICK).length * 100;

const DAY = 864e5;
export const daysOld = (date) => (Date.now() - new Date(date)) / DAY;
export const viewsPerHour = (v) => v.views / Math.max(1, (Date.now() - new Date(v.publishedAt)) / 36e5);

function keepSearch(name, value) {
  setStore("searches", (all) => {
    // Old topic lookups go away by themselves
    const kept = Object.entries(all).filter(([key, s]) => !key.startsWith("topic:") || Date.now() - s.at < 3 * DAY).slice(-60);
    return { ...Object.fromEntries(kept), [name]: { at: Date.now(), ...value } };
  });
}

/** Searches all ranking words at once. Saved under the number of days. */
export async function searchMarket(days, apiKey, { deep = false } = {}) {
  const answers = await Promise.allSettled((deep ? DEEP : QUICK).map((q) => searchVideos({ q, days }, apiKey)));
  const ids = answers.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
  if (!ids.length) {
    const failed = answers.find((a) => a.status === "rejected");
    if (failed) throw failed.reason;
  }
  const videos = await getVideos(ids, apiKey);
  const channels = await getChannels(videos.map((v) => v.channelId), apiKey);
  const result = { videos, channels: Object.fromEntries(channels.map((c) => [c.id, c])) };
  keepSearch(String(days), result);
  return { missed: answers.filter((a) => a.status === "rejected").length };
}

/** Ranking videos about one topic, from the last months. */
export async function searchTopic(topic, apiKey) {
  const name = `topic:${topicWords(topic).sort().join(" ") || topic.toLowerCase()}`;
  const saved = getStore("searches")?.[name];
  if (saved && Date.now() - saved.at < DAY / 2) return saved.videos;
  const videos = await getVideos(await searchVideos({ q: `ranking ${topic}`, days: 120, max: 30 }, apiKey), apiKey);
  keepSearch(name, { videos });
  return videos;
}

// ── Watched channels ──
export async function refreshUploads(channels, apiKey) {
  // Subscribers and total views change too
  const stats = await getChannels(channels.map((c) => c.id), apiKey).catch(() => []);
  const now = Object.fromEntries(stats.map((c) => [c.id, c]));
  setStore("channels", (all) => all.map((c) => (now[c.id] ? { ...c, ...now[c.id] } : c)));
  const before = getStore("uploads") || {};
  const answers = await Promise.allSettled(channels.map(async (c) => [c.id, {
    at: Date.now(),
    videos: await getUploads(c, apiKey),
    totals: addTotal(before[c.id]?.totals || (before[c.id] ? [{ at: before[c.id].at, views: c.totalViews }] : []), now[c.id]?.totalViews),
  }]));
  const found = answers.filter((a) => a.status === "fulfilled").map((a) => a.value);
  if (found.length) setStore("uploads", (all) => ({ ...all, ...Object.fromEntries(found) }));
  const failed = answers.find((a) => a.status === "rejected");
  if (failed && !found.length) throw failed.reason;
}

// YouTube only tells the views of all time. One note a day shows how they grow.
function addTotal(totals, views) {
  if (!views) return totals;
  const day = (at) => new Date(at).toDateString();
  return [...totals.filter((t) => day(t.at) !== day(Date.now())), { at: Date.now(), views }].slice(-40);
}

/** New views on all videos of a channel, in the last 30 days or since the first note. */
export function growth(totals = []) {
  const last = totals.at(-1);
  const first = totals.find((t) => last.at - t.at < 30.5 * DAY);
  return last && last.at - first.at > 0.8 * DAY ? { views: last.views - first.views, since: first.at } : null;
}

/** What the Shorts posted in the last 30 days did together. */
export function lastMonth(videos = []) {
  const recent = videos.filter((v) => daysOld(v.publishedAt) < 30);
  return { count: recent.length, views: recent.reduce((sum, v) => sum + v.views, 0), best: recent.reduce((best, v) => Math.max(best, v.views), 0) };
}

/**
 * Uploads with "times": how many times more views than usual for that channel.
 * The usual number is the middle one, so a single huge hit does not move it.
 */
export function withTimes(videos = []) {
  const settled = videos.filter((v) => daysOld(v.publishedAt) > 2).map((v) => v.views).sort((a, b) => a - b);
  const usual = settled.length >= 4 ? settled[Math.floor(settled.length / 2)] : null;
  return { usual, videos: videos.map((v) => ({ ...v, times: usual ? v.views / Math.max(usual, 1) : null })) };
}

export function uploadsOf(channels, uploads) {
  return channels.flatMap((c) => withTimes(uploads[c.id]?.videos).videos.map((v) => ({ ...v, channelTitle: c.title, mine: c.mine })));
}

/** When a topic was last made on one of my channels, or null. */
export function madeBefore(topic, channels, uploads) {
  const words = topicWords(topic);
  return uploadsOf(channels.filter((c) => c.mine), uploads)
    .filter((v) => sameTopic(words, topicWords(v.title)))
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))[0] || null;
}

/** Puts videos about the same topic together. */
export function groupTopics(videos) {
  const groups = [];
  for (const video of videos) {
    const words = topicWords(video.title);
    if (!words.length) continue;
    const group = groups.find((g) => sameTopic(g.words, words));
    if (group) group.videos.push(video);
    else groups.push({ topic: topicName(video.title), words, videos: [video] });
  }
  return groups;
}

/** Five topics worth making now, best first. */
export function pickToday({ search, channels, uploads }) {
  const watched = new Set(channels.map((c) => c.id));
  const mine = new Set(channels.filter((c) => c.mine).map((c) => c.id));
  const fromRivals = uploadsOf(channels.filter((c) => !c.mine), uploads).filter((v) => daysOld(v.publishedAt) < 14 && v.times >= 3 && v.views > 50000);
  const fromSearch = (search?.videos || [])
    .filter((v) => !watched.has(v.channelId) && !mine.has(v.channelId) && daysOld(v.publishedAt) < 31 && v.views > 500000)
    .map((v) => ({ ...v, channelAge: search.channels[v.channelId] ? daysOld(search.channels[v.channelId].startedAt) : null }));

  const value = (v) => Math.log10(viewsPerHour(v) + 1) + (v.times ? Math.min(1.5, Math.log10(v.times)) : 0) + (v.channelAge != null && v.channelAge < 60 ? 1 : 0);
  const best = [...fromRivals, ...fromSearch].map((v) => ({ ...v, value: value(v) })).sort((a, b) => b.value - a.value);
  return groupTopics(best)
    .map((g) => {
      const [top] = g.videos;
      const makers = new Set(g.videos.map((v) => v.channelId)).size;
      // A topic I made lately moves down, but stays: it may be worth a second part
      const last = madeBefore(g.topic, channels, uploads);
      const made = last && daysOld(last.publishedAt) <= 45 ? Math.max(1, Math.round(daysOld(last.publishedAt))) : null;
      const value = top.value + Math.min(0.6, (makers - 1) * 0.2) - (made ? 2.5 : 0);
      return { topic: g.topic, video: top, makers, value, made, reason: reasonFor(top, makers) };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
}

function reasonFor(v, makers) {
  const parts = [];
  if (v.channelAge != null && v.channelAge < 60) {
    const days = Math.max(1, Math.round(v.channelAge));
    parts.push(`The channel is only ${days} day${days === 1 ? "" : "s"} old`);
  }
  if (v.times >= 3) parts.push(`${Math.round(v.times)} times more views than usual for ${v.channelTitle}`);
  if (makers > 1) parts.push(`${makers} channels have a hit with it`);
  if (!parts.length) parts.push("Growing fast right now");
  return parts.join(". ") + ".";
}

/** Text to paste into Claude, with the user's own best titles as the example. */
export function titlePrompt(topic, { channel, uploads, others = [] }) {
  const mine = channel ? withTimes(uploads[channel.id]?.videos).videos : [];
  const best = [...mine].sort((a, b) => b.views - a.views).slice(0, 12);
  const list = (videos) => videos.map((v) => `- ${v.title} (${v.views.toLocaleString("en-US")} views)`).join("\n");
  return [
    `I make ranking Shorts${channel ? ` on my YouTube channel "${channel.title}"` : ""}. My next video is about: ${topic}.`,
    best.length ? `These are my best titles. Copy their style, length, capital letters and hashtags:\n${list(best)}` : "",
    others.length ? `These videos about the same topic did well on other channels. Do not copy their titles:\n${list([...others].sort((a, b) => b.views - a.views).slice(0, 8))}` : "",
    "Give me:\n1. Five titles under 60 characters, the strongest first.\n2. Three hooks for the first 2 seconds, as short text on the screen.\n3. A two line description with 3 hashtags.\n4. A funny label of 1 to 3 words for each rank from 5 to 1. Leave a blank if you need to know the clip first.",
  ].filter(Boolean).join("\n\n");
}
