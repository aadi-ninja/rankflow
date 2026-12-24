// Asks YouTube for ranking videos and for channels. Used by the pages and by the
// morning message, so nothing here may need a browser.
import { withNotes } from "./insights";
import { addTotal } from "./numbers";
import { getChannels, getUploads, getVideos, searchVideos } from "./youtube";

const QUICK = ["Ranking Best", "Ranking Funniest", "Ranking the", "Ranking Most", "Ranking worst", "ranking", "Ranking cute", "Ranking satisfying"];
const DEEP = [...QUICK, "Ranking Funny", "Ranking Hilarious", "Ranking top 5", "Top 5", "Ranking why", "Ranking Animal", "Ranking impressive",
  "DONT CHECK THE SOUND", "DONT CLICK THE SOUND", "DON'T CHECK THE SOUND", "DON'T CLICK THE SOUND"];
export const searchCost = (deep) => (deep ? DEEP : QUICK).length * 100;

/** Searches all ranking words at once. */
export async function fetchMarket(days, apiKey, { deep = false } = {}) {
  const answers = await Promise.allSettled((deep ? DEEP : QUICK).map((q) => searchVideos({ q, days }, apiKey)));
  const ids = answers.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
  const failed = answers.filter((a) => a.status === "rejected");
  if (failed.length > answers.length / 2) throw failed[0].reason; // the list from before is better than a few leftovers
  const videos = await getVideos(ids, apiKey);
  const channels = await getChannels(videos.map((v) => v.channelId), apiKey);
  return { found: { videos, channels: Object.fromEntries(channels.map((c) => [c.id, c])) }, missed: failed.length };
}

/** The newest numbers of these channels, together with what was noted before. */
export async function fetchUploads(channels, before, apiKey) {
  const stats = await getChannels(channels.map((c) => c.id), apiKey).catch(() => []);
  const now = Object.fromEntries(stats.map((c) => [c.id, c]));
  const answers = await Promise.allSettled(channels.map(async (c) => [c.id, {
    at: Date.now(),
    videos: withNotes(await getUploads(c, apiKey), before[c.id]),
    totals: addTotal(before[c.id]?.totals || (before[c.id] ? [{ at: before[c.id].at, views: c.totalViews }] : []), now[c.id]?.totalViews),
  }]));
  const uploads = Object.fromEntries(answers.filter((a) => a.status === "fulfilled").map((a) => a.value));
  const failed = answers.find((a) => a.status === "rejected");
  if (failed && !Object.keys(uploads).length) throw failed.reason;
  return { stats: now, uploads };
}
