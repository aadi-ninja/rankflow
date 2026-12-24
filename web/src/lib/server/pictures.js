// Pictures of clips, kept in data/pictures. The picture links that TikTok and Instagram
// give out stop working after 2 to 5 days, so a lost picture is looked up again, once.
import { createHash } from "crypto";
import { mkdir, readFile, rename, stat, writeFile } from "fs/promises";
import path from "path";
import { detectPlatform } from "@/lib/platforms";
import { inLine } from "./lanes";
import { log } from "./log";
import { DATA } from "./store";

const FOLDER = path.join(DATA, "pictures");
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const MOST_BYTES = 15e6;
const MOST_HOPS = 4;
const HOUR = 36e5;
const ASK_AGAIN_MS = 14 * 24 * HOUR; // for posts that are gone, in case they come back
const BREAK_MS = HOUR / 2; // after a site refused
const FORGET_MS = 60000; // nobody waits for this picture any more

// waiting: site -> Map of picture name -> { find, asked }. The one asked for last comes first.
const state = (globalThis.rankflowPictures ??= { waiting: new Map(), busy: new Set(), breakUntil: new Map(), failed: new Map() });

// ── Loading ──

// Picture servers of the supported sites. Everything else is refused, also when one
// of them sends us on, so no link can reach other things in the home network.
const HOSTS = /(^|\.)(tiktokcdn(-us|-eu)?\.com|tiktok\.com|ibyteimg\.com|byteimg\.com|muscdn\.com|cdninstagram\.com|fbcdn\.net|redd\.it|redditmedia\.com|redditstatic\.com|ytimg\.com)$/;

function allowed(link, from) {
  const url = URL.canParse(link, from) && new URL(link, from);
  return url && url.protocol === "https:" && !url.port && HOSTS.test(url.hostname) ? url : null;
}

/** What a picture really is, by its first bytes. The name its server gives it may be wrong. */
export function typeOf(bytes) {
  const text = bytes.toString("latin1", 0, 12);
  if (text.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (text.startsWith("\x89PNG")) return "image/png";
  if (text.startsWith("GIF8")) return "image/gif";
  if (/^RIFF.{4}WEBP/s.test(text)) return "image/webp";
  if (/^.{4}ftypavi[fs]/s.test(text)) return "image/avif";
  return null;
}

const problem = (message, more) => Object.assign(new Error(message), more);

async function load(url) {
  const signal = AbortSignal.timeout(15000);
  for (let hop = 0; hop < MOST_HOPS; hop++) {
    const res = await fetch(url, { redirect: "manual", headers: { "User-Agent": USER_AGENT, Referer: `${url.origin}/` }, signal });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      url = allowed(res.headers.get("location"), url);
      if (!url) throw problem("it leads to an address that is not allowed", { refused: true });
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw problem(`answer ${res.status}`, { gone: [404, 410].includes(res.status), refused: [401, 403, 429].includes(res.status) });
    }
    const parts = [];
    let size = 0;
    for await (const part of res.body) {
      size += part.length;
      if (size > MOST_BYTES) throw problem("it is too large"); // this also stops the download
      parts.push(part);
    }
    const picture = Buffer.concat(parts);
    if (!typeOf(picture)) throw problem("it is not a picture");
    return picture;
  }
  throw problem("it leads in circles");
}

// ── Keeping ──

const fileOf = (name) => path.join(FOLDER, createHash("sha256").update(name).digest("hex").slice(0, 40));

/** The kept picture, "gone" if the post was not there any more, or null. */
async function read(name) {
  try {
    const picture = await readFile(fileOf(name));
    if (picture.length) return picture;
    return Date.now() - (await stat(fileOf(name))).mtimeMs < ASK_AGAIN_MS ? "gone" : null;
  } catch {
    return null;
  }
}

async function keep(name, picture) {
  try {
    await mkdir(FOLDER, { recursive: true });
    const file = fileOf(name), fresh = `${file}.${process.hrtime.bigint()}`;
    await writeFile(fresh, picture);
    await rename(fresh, file);
  } catch (err) {
    log("Pictures", `could not be kept on this computer: ${err.message}`, "warn");
  }
}

// ── Looking up again ──

// Where a site shows the picture of a post without a login
const FIND = {
  TikTok: (link) => {
    const [, kind, id] = link.match(/\/(video|photo)\/(\d+)/) || [];
    return id && {
      name: `TikTok ${id}`,
      find: async () => {
        const res = await fetch(`https://www.tikwm.com/api/?url=https://www.tiktok.com/@_/${kind}/${id}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20000) });
        const { data, msg } = await res.json();
        if (!data) throw problem(msg || "no answer", { gone: /parsing/i.test(msg) });
        return load(allowed(data.cover) || allowed(data.origin_cover));
      },
    };
  },
  Instagram: (link) => {
    const id = link.match(/\/(?:reels?|p|tv)\/([\w-]+)/)?.[1];
    return id && { name: `Instagram ${id}`, find: () => load(new URL(`https://www.instagram.com/p/${id}/media/?size=l`)) };
  },
};

/** Puts a picture in line and says in how many seconds to ask again. 0 means it will not come. */
function lookFor(site, { name, find }) {
  if (state.breakUntil.get(site) > Date.now() || state.failed.get(name) >= 3) return 0;
  if (!state.waiting.has(site)) state.waiting.set(site, new Map());
  const list = state.waiting.get(site);
  const place = list.has(name) ? list.size - [...list.keys()].indexOf(name) : 1;
  list.delete(name);
  list.set(name, { find, asked: Date.now() });
  if (!state.busy.has(site)) {
    state.busy.add(site);
    inLine(site, () => lookUpNext(site), { later: true });
  }
  return Math.min(15, 1 + place * (site === "Instagram" ? 3 : 2));
}

async function lookUpNext(site) {
  const list = state.waiting.get(site);
  for (const [name, { asked }] of list) if (Date.now() - asked > FORGET_MS) list.delete(name);
  const [name, { find } = {}] = [...list].at(-1) || [];
  if (name) {
    try {
      await keep(name, await find());
      log("Pictures", `${name}: found again`, "quiet");
    } catch (err) {
      if (err.gone) await keep(name, "");
      else state.failed.set(name, (state.failed.get(name) || 0) + 1);
      if (err.refused) {
        state.breakUntil.set(site, Date.now() + BREAK_MS);
        list.clear();
      }
      log("Pictures", `${name}: ${err.gone ? "the post is gone" : `not found, ${err.message}`}${err.refused ? `. ${site} wants a break, so lost pictures wait for half an hour` : ""}`, err.gone ? "quiet" : "warn");
    }
    list.delete(name);
  }
  if (list.size) inLine(site, () => lookUpNext(site), { later: true });
  else state.busy.delete(site);
}

// ── Asking ──

// These links are the picture of somebody's profile or TikTok's icon, or their time is over
function useless(url) {
  const until = Number(url.searchParams.get("x-expires")) || parseInt(url.searchParams.get("oe"), 16);
  return /tiktok-icon|-avt-/.test(url.pathname) || until * 1000 < Date.now();
}

/** The picture of a clip: { picture } or { wait: seconds }. Both missing means there is none. */
export async function pictureFor(link, video) {
  const site = detectPlatform(video);
  const post = FIND[site]?.(video);
  const url = allowed(link);
  const name = post?.name || (url && url.href);
  if (!name) return {};
  const kept = await read(name);
  if (kept) return kept === "gone" ? {} : { picture: kept };
  if (url && !useless(url)) {
    try {
      const picture = await load(url);
      await keep(name, picture);
      return { picture };
    } catch (err) {
      if (!post) log("Pictures", `${url.hostname} gave no picture: ${err.message}`, "warn");
    }
  }
  return post ? { wait: lookFor(site, post) } : {};
}
