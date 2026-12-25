// Everything that asks YouTube. A search costs 100 points, everything else 1.
// YouTube gives every key 10,000 points a day.

import { tell } from "@/lib/tell";

const API = "https://www.googleapis.com/youtube/v3/";
export const DAILY_POINTS = 10000;

// YouTube's day starts at midnight in California
export const pointsDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

function counted(name) {
  try {
    const { day, used } = JSON.parse(localStorage.getItem(name) || "{}");
    return day === pointsDay() ? used : 0;
  } catch {
    return 0;
  }
}

/** Today's points: what the pages used, and what the morning message used. */
export const pointsUsed = () => counted("rf_points") + counted("rf_points_morning");

function count(points) {
  if (typeof window === "undefined") return void (globalThis.rankflowPoints = (globalThis.rankflowPoints || 0) + points);
  try { localStorage.setItem("rf_points", JSON.stringify({ day: pointsDay(), used: counted("rf_points") + points })); } catch { /* only the counter is lost */ }
}

/** Asks YouTube, and shows in the black window what was asked and what went wrong. */
async function ask(path, params, apiKey, points = 1, quiet = false) {
  const what = path + (params.q ? ` "${params.q}"` : "");
  try {
    const answer = await request(path, params, apiKey, points);
    if (!quiet) tell("YouTube", `${what}: ${answer.items?.length ?? 0} found${typeof window === "undefined" ? "" : `, ${pointsUsed().toLocaleString("en-US")} of ${DAILY_POINTS.toLocaleString("en-US")} points used today`}`);
    return answer;
  } catch (err) {
    tell("YouTube", `${what}: ${err.message}`, "bad");
    throw err;
  }
}

async function request(path, params, apiKey, points) {
  if (!apiKey) throw new Error("Add your YouTube key in Settings first.");
  const url = new URL(API + path);
  for (const [name, value] of Object.entries({ ...params, key: apiKey })) if (value != null) url.searchParams.set(name, value);
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (!res) throw new Error("YouTube did not answer. Check your internet connection.");
  count(points);
  if (res.ok) return res.json();
  const body = await res.json().catch(() => null);
  const reason = body?.error?.errors?.[0]?.reason || "";
  if (/quota|rateLimit/i.test(reason + body?.error?.message)) {
    throw Object.assign(new Error("Today's free YouTube searches are used up. They come back at midnight in California, about 1:30 PM in India. Saved results still work."), { quota: true });
  }
  if (/key/i.test(reason) || /API key/i.test(body?.error?.message)) throw new Error("YouTube does not accept your key. Check it in Settings.");
  throw Object.assign(new Error(body?.error?.message?.replace(/<[^>]*>/g, "") || `YouTube answered with error ${res.status}.`), { status: res.status, reason });
}

const chunks = (list, size = 50) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const seconds = (text) => {
  const [, h = 0, m = 0, s = 0] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(text || "") || [];
  return h * 3600 + m * 60 + +s;
};

/** Shorts are at most 3 minutes. */
export const getVideos = async (ids, apiKey) => (await getAnyVideos(ids, apiKey)).filter((v) => v.seconds <= 183);

export async function getAnyVideos(ids, apiKey) {
  const answers = await Promise.all(chunks([...new Set(ids)]).map((part) => ask("videos", { part: "snippet,statistics,contentDetails", id: part.join(","), maxResults: 50 }, apiKey)));
  return answers.flatMap((a) => a.items || []).map((v) => ({
    id: v.id,
    title: v.snippet.title,
    channelId: v.snippet.channelId,
    channelTitle: v.snippet.channelTitle,
    publishedAt: v.snippet.publishedAt,
    thumbnail: v.snippet.thumbnails?.high?.url || v.snippet.thumbnails?.medium?.url || "",
    views: Number(v.statistics?.viewCount || 0),
    likes: v.statistics?.likeCount == null ? null : Number(v.statistics.likeCount), // null: hidden
    comments: v.statistics?.commentCount == null ? null : Number(v.statistics.commentCount), // null: turned off
    seconds: seconds(v.contentDetails?.duration),
    url: `https://www.youtube.com/shorts/${v.id}`,
  }));
}

/** What yt-dlp says about a video, for one that YouTube did not hand out. */
export async function aboutVideo(id, apiKey) {
  const [v] = (await ask("videos", { part: "snippet,statistics", id }, apiKey)).items || [];
  return v && { title: v.snippet.title, channel: v.snippet.channelTitle, view_count: Number(v.statistics?.viewCount || 0), description: v.snippet.description };
}

export async function searchVideos({ q, days, order = "viewCount", max = 50 }, apiKey) {
  const found = await ask("search", {
    part: "id", q, type: "video", videoDuration: "short", order, maxResults: max,
    publishedAfter: days ? new Date(Date.now() - days * 864e5).toISOString() : null,
  }, apiKey, 100);
  return (found.items || []).map((i) => i.id?.videoId).filter(Boolean);
}

const asChannel = (c) => ({
  id: c.id,
  title: c.snippet?.title || "",
  handle: c.snippet?.customUrl || "",
  picture: c.snippet?.thumbnails?.default?.url || "",
  startedAt: c.snippet?.publishedAt,
  subscribers: c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount || 0),
  totalViews: Number(c.statistics?.viewCount || 0),
  videoCount: Number(c.statistics?.videoCount || 0),
  uploads: c.contentDetails?.relatedPlaylists?.uploads,
});

export async function getChannels(ids, apiKey) {
  const answers = await Promise.all(chunks([...new Set(ids)]).map((part) => ask("channels", { part: "snippet,statistics,contentDetails", id: part.join(","), maxResults: 50 }, apiKey)));
  return answers.flatMap((a) => a.items || []).map(asChannel);
}

/** Finds a channel by its link, @name or the link of one of its videos. */
export async function findChannel(text, apiKey) {
  const value = text.trim();
  const id = value.match(/\b(UC[\w-]{22})\b/)?.[1];
  const video = value.match(/(?:youtu\.be\/|\/shorts\/|[?&]v=)([\w-]{11})/)?.[1];
  if (id) return (await getChannels([id], apiKey))[0] || null;
  if (video) {
    const [found] = await getVideos([video], apiKey);
    return found ? (await getChannels([found.channelId], apiKey))[0] || null : null;
  }
  const name = decodeURIComponent(value.match(/(?:youtube\.com\/)?@([^/?\s]+)/)?.[1] || value.replace(/^.*\//, ""));
  const answer = await ask("channels", { part: "snippet,statistics,contentDetails", forHandle: `@${name}` }, apiKey);
  return answer.items?.[0] ? asChannel(answer.items[0]) : null;
}

/**
 * The newest uploads of a channel, with their views: at least 50, and always
 * the whole last month. Costs 2 points for every 50.
 */
export async function getUploads(channel, apiKey) {
  const ids = [];
  let pageToken;
  try {
    for (let page = 0; page < 6; page++) {
      const list = await ask("playlistItems", { part: "contentDetails", playlistId: channel.uploads, maxResults: 50, pageToken }, apiKey);
      const items = (list.items || []).map((i) => i.contentDetails);
      ids.push(...items.map((i) => i.videoId));
      pageToken = list.nextPageToken;
      const oldest = items.at(-1)?.videoPublishedAt;
      if (!pageToken || !oldest || Date.now() - new Date(oldest) > 31 * 864e5) break;
    }
  } catch (err) {
    if (err.status === 404) return []; // nothing uploaded yet
    throw err;
  }
  return getVideos(ids, apiKey);
}

const asComment = ({ id, snippet: s }) => ({ id, text: s.textOriginal ?? s.textDisplay ?? "", likes: s.likeCount || 0 });

/** 100 comments of a video with their first answers. "order" is "relevance" (most liked first) or "time". */
export async function getComments(videoId, { order, pageToken }, apiKey) {
  const page = await ask("commentThreads", { part: "snippet,replies", videoId, order, pageToken, maxResults: 100, textFormat: "plainText" }, apiKey, 1, true);
  const threads = page.items || [];
  return {
    comments: threads.flatMap((t) => [asComment(t.snippet.topLevelComment), ...(t.replies?.comments || []).map(asComment)]),
    // YouTube sends at most 5 answers along
    longer: threads.filter((t) => t.snippet.totalReplyCount > (t.replies?.comments.length || 0)).map((t) => t.id),
    next: page.nextPageToken,
  };
}

/** All answers to one comment, 100 at a time. */
export async function getAnswers(parentId, pageToken, apiKey) {
  const page = await ask("comments", { part: "snippet", parentId, pageToken, maxResults: 100, textFormat: "plainText" }, apiKey, 1, true);
  return { comments: (page.items || []).map(asComment), next: page.nextPageToken };
}
