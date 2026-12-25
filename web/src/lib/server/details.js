// What the site says about a clip: how many people saw and liked it, its own text, and the
// comments that could stand on a label or tell its story. Kept in data/details.json, so a site is asked about
// a clip only once in two weeks. Every download tells the same, without asking again.
import { labelComments, storyComments } from "@/lib/clips";
import { formatViews } from "@/lib/numbers";
import { videoName } from "@/lib/platforms";
import { getAnyVideos, getComments } from "@/lib/youtube";
import { log } from "./log";
import { lookUp, stopLooking, withAnswer } from "./lookups";
import { readStore, writeStore } from "./store";
import { askTikWM, tikTokComments } from "./tikwm";
import { problem, visit } from "./visit";
import { ytDlp } from "./ytdlp";

const DAY = 864e5;
const OLD_MS = 14 * DAY; // then the numbers are asked for again
const FORGET_MS = 90 * DAY;
const SAVE_MS = 2000; // many answers come close together, and are written once

// ── Keeping ──

const state = (globalThis.rankflowDetails ??= { known: null, saving: null });
const say = (text, kind) => log("Details", text, kind);

/** name of the video -> { at, views, likes, comments, shares, seconds, text, by, said, story, gone } */
const all = () => (state.known ??= readStore("details", {}).catch((err) => { say(`could not be read: ${err.message}`, "warn"); return {}; })
  .then((kept) => Object.fromEntries(Object.entries(kept).filter(([, d]) => Date.now() - d.at < FORGET_MS))));

async function keep(name, found) {
  const known = await all();
  const { gone, ...before } = known[name] || {};
  const news = Object.fromEntries(Object.entries(found).filter(([, value]) => value != null && value !== ""));
  known[name] = { ...before, ...(gone && !news.at ? { gone } : {}), ...news };
  clearTimeout(state.saving);
  state.saving = setTimeout(() => writeStore("details", known).catch((err) => say(`could not be saved: ${err.message}`, "warn")), SAVE_MS);
  return known[name];
}

const aboutQuestion = (name) => `${name}, numbers`;

const isFresh = (known) => Date.now() - (known?.at || 0) < OLD_MS;

/**
 * Keeps what a site said about the video of this link along the way, and returns all that is
 * known about it. Numbers that are still fresh stay, so the clips keep their places.
 */
export async function remember(link, found) {
  const name = videoName(link);
  if (!name) return found;
  stopLooking(aboutQuestion(name));
  const before = (await all())[name];
  return keep(name, isFresh(before) && !before.gone ? { ...found, ...before } : { ...found, at: Date.now() });
}

/** Runs the download of this link. It tells the same as the site, so nobody has to ask. */
export const whileLoading = (link, work) => withAnswer(aboutQuestion(videoName(link)), work);

// ── What the answers say ──

export const fromTikWM = (a) => ({
  views: a.play_count, likes: a.digg_count, comments: a.comment_count, shares: a.share_count, seconds: a.duration || null,
  text: a.title, by: a.author?.unique_id && `@${a.author.unique_id}`,
});

/** 0 often means that the site does not tell. */
export function fromYtDlp(info, site) {
  const social = site === "Instagram";
  // Facebook puts its numbers into the title: "1.2M views · 34K reactions | the text"
  const text = (social ? info.description : info.title) || "";
  return {
    views: info.view_count || null, likes: info.like_count || null, comments: info.comment_count ?? null, seconds: info.duration ? Math.round(info.duration) : null,
    text: text.replace(/^[\d.,]+[KMB]? (?:views|reactions)\b[^|]*\| /i, ""), by: social && info.channel ? `@${info.channel}` : info.channel || info.uploader,
  };
}

// ── Asking ──

const tikTok = (id) => `https://www.tiktok.com/@_/video/${id}`;

// The small answer that other websites use to show a post. Instagram gives it without a login.
async function askInstagram(id) {
  const post = encodeURIComponent(`https://www.instagram.com/p/${id}/`);
  const { res } = await visit(`https://www.instagram.com/api/v1/oembed/?url=${post}`, (url) => url.hostname === "www.instagram.com" && url.pathname.startsWith("/api/"), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  const answer = res.ok && (await res.json().catch(() => null));
  if (!answer) throw problem(`answer ${res.status}`, { gone: res.status === 404, refused: [401, 403, 429].includes(res.status) });
  return { text: answer.title, by: answer.author_name && `@${answer.author_name}` };
}

async function askYouTube(id, key) {
  const [video] = await getAnyVideos([id], key);
  if (!video) throw problem("not there", { gone: true });
  return { views: video.views, likes: video.likes, comments: video.comments, seconds: video.seconds, text: video.title, by: video.channelTitle };
}

// about: the numbers and the text. said: the comments. Instagram only gives the text without a
// login, and Reddit nothing at all.
const ASK = {
  TikTok: { about: async (id) => fromTikWM(await askTikWM(tikTok(id))), said: (id) => tikTokComments(tikTok(id)) },
  Instagram: { about: askInstagram, noNumbers: true },
  YouTube: { needsKey: true, about: askYouTube, said: async (id, key) => (await getComments(id, { order: "relevance" }, key)).comments },
  Facebook: { about: async (id) => fromYtDlp(await ytDlp(["--simulate", "--no-playlist"], `https://www.facebook.com/watch/?v=${id}`, { timeoutMs: 60000 }), "Facebook") },
};

const short = ({ views, likes, text }) => [views && `${formatViews(views)} views`, likes && `${formatViews(likes)} likes`].filter(Boolean).join(", ") || (text ? "its text" : "nothing new");

function askAbout(name, about, key) {
  const [site, id] = name.split(" ");
  return lookUp(site, aboutQuestion(name), "Details", async () => {
    try {
      return short(await keep(name, { ...(await about(id, key)), at: Date.now() }));
    } catch (err) {
      if (err.gone) await keep(name, { gone: true, at: Date.now() });
      throw err;
    }
  });
}

function askSaid(name, said, key) {
  const [site, id] = name.split(" ");
  return lookUp(site, `${name}, comments`, "Details", async () => {
    const comments = await said(id, key);
    const good = labelComments(comments);
    const { story } = await keep(name, { said: good, story: storyComments(comments, { without: good }) });
    return `${good.length} label ideas and ${story.length} for the story in ${comments.length} comments`;
  });
}

/**
 * What is known about the videos of these links: { known: { name: details }, waiting, wait }.
 * "waiting" is how many numbers are still being asked for, and "wait" in how many seconds to come back.
 */
export async function detailsFor(links, key) {
  const known = await all();
  const names = [...new Set(links.map(videoName))].filter(Boolean);
  const waits = [];
  let waiting = 0;
  // The question that comes last is asked first. So the numbers come before the comments, and
  // both in the order of the page.
  for (const what of ["said", "about"]) {
    for (const name of [...names].reverse()) {
      const now = known[name], site = ASK[name.split(" ")[0]];
      if (!site?.[what] || (site.needsKey && !key) || now?.gone) continue;
      if (what === "said" ? now?.story || !now?.comments : isFresh(now)) continue;
      const wait = (what === "said" ? askSaid : askAbout)(name, site[what], key);
      if (!wait) continue;
      waits.push(wait);
      if (what === "about" && !site.noNumbers) waiting++;
    }
  }
  return { known: Object.fromEntries(names.filter((n) => known[n]).map((n) => [n, known[n]])), waiting, wait: waits.length ? Math.min(...waits) : 0 };
}
