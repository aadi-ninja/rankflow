// Pictures of clips, kept in data/pictures. The picture links that TikTok and Instagram
// give out stop working after 2 to 5 days, so a lost picture is looked up again, once.
import { createHash } from "crypto";
import { mkdir, readFile, rename, stat, writeFile } from "fs/promises";
import path from "path";
import { detectPlatform, videoName } from "@/lib/platforms";
import { fromTikWM, remember } from "./details";
import { log } from "./log";
import { lookUp } from "./lookups";
import { DATA } from "./store";
import { askTikWM } from "./tikwm";
import { isPublic, problem, visit } from "./visit";

const FOLDER = path.join(DATA, "pictures");
const MOST_BYTES = 15e6;
const ASK_AGAIN_MS = 14 * 864e5; // for posts that are gone, in case they come back

// ── Loading ──

// Picture servers of the supported sites. Everything else is refused, also when one
// of them sends us on.
const HOSTS = /(^|\.)(tiktokcdn(-us|-eu)?\.com|tiktok\.com|ibyteimg\.com|byteimg\.com|muscdn\.com|cdninstagram\.com|fbcdn\.net|redd\.it|redditmedia\.com|redditstatic\.com|ytimg\.com)$/;

const mayLoad = (url) => isPublic(url) && HOSTS.test(url.hostname);
const pictureLink = (link) => (URL.canParse(link) && mayLoad(new URL(link)) ? new URL(link) : null);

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

async function load(address, allowed = mayLoad) {
  const { res } = await visit(address, allowed, { signal: AbortSignal.timeout(15000) });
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
        const about = await askTikWM(`https://www.tiktok.com/@_/${kind}/${id}`);
        await remember(link, fromTikWM(about)); // the same answer has the numbers
        return load(about.cover);
      },
    };
  },
  Instagram: (link) => {
    const name = videoName(link);
    const start = `https://www.instagram.com/p/${name?.split(" ")[1]}/media/?size=l`;
    return name && { name, find: () => load(start, (url) => url.href === start || mayLoad(url)) };
  },
};

const lookFor = (site, { name, find }) => lookUp(site, name, "Pictures", async () => {
  try {
    await keep(name, await find());
    return "found again";
  } catch (err) {
    if (err.gone) await keep(name, "");
    throw err;
  }
});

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
  const url = pictureLink(link);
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
