import { NextResponse } from "next/server";
import { createReadStream, createWriteStream, existsSync } from "fs";
import { copyFile, readdir, rm, stat } from "fs/promises";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { detectPlatform } from "@/lib/platforms";
import { fromTikWM, fromYtDlp, remember, whileLoading } from "@/lib/server/details";
import { makeFolder, removeFolder } from "@/lib/server/folders";
import { inLine } from "@/lib/server/lanes";
import { refuseOthers } from "@/lib/server/local";
import { log, since } from "@/lib/server/log";
import { makeStrip } from "@/lib/server/strips";
import { askTikWM } from "@/lib/server/tikwm";
import { isPublic, visit } from "@/lib/server/visit";
import { ytDlp } from "@/lib/server/ytdlp";

const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

// H.264 + AAC first, because every video editor opens it. YouTube and Reddit
// keep picture and sound in separate files, which yt-dlp joins with ffmpeg.
const FORMAT = "bv*[vcodec^=avc1]+ba[acodec^=mp4a]/b[ext=mp4]/bv*+ba/b";

// YouTube's "visionos" player hands out full quality links without a slow
// puzzle, so it is tried first. The normal way is the fallback.
const FAST_YOUTUBE = ["--extractor-args", "youtube:player_client=visionos"];

const HANDLERS = {
  TikTok: handleTikTok,
  Instagram: handleInstagram,
  Reddit: handleReddit,
  YouTube: handleYouTube,
  Facebook: downloadWithYtDlp,
};

const KEEP_FILES_MS = 30 * 60 * 1000; // for finished clips nobody picked up

// Kept on globalThis, because Next.js may load this file more than once
const { jobs } = (globalThis.rankflowDownloads ??= { jobs: new Map() });

/**
 * Downloads run on the server, so a page can start many at the same time
 * (a browser only allows about 6 open requests per website).
 *
 * POST { id, url, strip } starts a download. The page makes up the id. With "strip" some moments
 *                         of the clip are kept as small pictures, and with strip: "only" nothing else.
 * GET  ?progress=ID,ID    { ID: { state, percent, error, again, details } }
 *                         state: waiting, running, ready or failed
 *                         again: when it can work, if YouTube only says no for a while
 *                         details: what the site said about the clip, see server/details.js
 * GET  ?file=ID           the finished video. Can be fetched once.
 */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { id, url, strip } = await request.json().catch(() => ({}));
  if (!/^[\w-]{8,64}$/.test(id || "") || jobs.has(id)) {
    return NextResponse.json({ error: "Missing or repeated id" }, { status: 400 });
  }
  const platform = detectPlatform(url);
  if (!platform) {
    return NextResponse.json({ error: "Unsupported URL" }, { status: 400 });
  }

  const job = { state: "waiting", percent: null, error: null, again: null, details: null, file: null, strip };
  jobs.set(id, job);
  inLine(platform, () => runJob(id, job, platform, url));
  return NextResponse.json({ ok: true });
}

export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { searchParams } = new URL(request.url);

  if (searchParams.has("progress")) {
    const ids = searchParams.get("progress").split(",");
    return NextResponse.json(Object.fromEntries(
      ids.map((id) => {
        const job = jobs.get(id);
        return [id, job ? { state: job.state, percent: job.percent, error: job.error, again: job.again, details: job.details } : null];
      })
    ));
  }

  const id = searchParams.get("file");
  const job = jobs.get(id);
  if (job?.state !== "ready" || !job.file) {
    return NextResponse.json({ error: "This download is not ready" }, { status: 404 });
  }
  jobs.delete(id);
  const { size } = await stat(job.file);
  const stream = createReadStream(job.file);
  stream.on("close", () => throwAway(job)); // sent completely, or the page went away
  return new NextResponse(Readable.toWeb(stream), {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Disposition": 'attachment; filename="clip.mp4"',
      "Content-Length": String(size),
    },
  });
}

async function runJob(id, job, platform, url) {
  job.state = "running";
  const start = Date.now();
  log("Download", `${platform}: started ${url}`);
  const options = {
    onProgress: (percent) => { job.percent = percent; },
    onDetails: async (found) => { job.details = await remember(url, found); },
    small: job.strip === "only", // enough for small pictures, and quicker
  };
  try {
    job.file = await whileLoading(url, () => HANDLERS[platform](url, options));
    const { size } = await stat(job.file);
    if (job.strip) job.made = makeStrip(job.file, url);
    if (job.strip === "only") await throwAway(job);
    job.state = "ready";
    log("Download", `${platform}: ${job.strip === "only" ? "small pictures" : "done"} in ${since(start)}, ${(size / 1e6).toFixed(1)} MB ${url}`, "good");
  } catch (err) {
    log("Download", `${platform}: failed after ${since(start)}. ${err.message} ${url}`, "bad");
    job.error = err.message;
    job.again = err.until || null;
    job.state = "failed";
  }
  setTimeout(() => { if (jobs.delete(id)) throwAway(job); }, KEEP_FILES_MS).unref();
}

/** The small pictures are cut out of the file, so it stays until they are ready. */
async function throwAway(job) {
  await job.made;
  if (job.file) await removeFolder(path.dirname(job.file));
  job.file = null;
}

// ── Sites ──
// Each handler takes a link and returns the path of the downloaded file.
//
// TikTok:    TikWM API, then yt-dlp.
// Instagram: yt-dlp (with cookies.txt if present, then without), then instagram-url-direct.
// Reddit:    yt-dlp on the post, then on the video address saved behind the "#".
// YouTube:   yt-dlp the fast way, then the normal way.
// Facebook:  yt-dlp.

// ── TikTok ──
async function handleTikTok(videoUrl, options) {
  // TikWM sometimes refuses a request when several come in close together
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const about = await askTikWM(videoUrl, options.small ? "" : "&hd=1");
      await options.onDetails(fromTikWM(about));
      const playUrl = (!options.small && about.hdplay) || about.play;
      if (!playUrl) throw new Error("no play URL");
      return await saveUrl(playUrl, "https://www.tikwm.com/", options);
    } catch (e) {
      log("Download", `TikTok: TikWM try ${attempt} of 3 failed: ${e.message}`, "warn");
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  return downloadWithYtDlp(videoUrl, options);
}

// ── Instagram ──
async function handleInstagram(videoUrl, options) {
  // Old cookies make Instagram return an empty answer, while public posts still
  // work without any, so try both.
  const cookies = path.join(process.cwd(), "cookies.txt");
  for (const cookieFile of existsSync(cookies) ? [cookies, null] : [null]) {
    try {
      return await downloadWithYtDlp(videoUrl, { ...options, cookieFile });
    } catch (e) {
      log("Download", `Instagram: ${cookieFile ? "with" : "without"} the login in cookies.txt it failed: ${e.message}`, "warn");
    }
  }

  try {
    const { instagramGetUrl } = await import("instagram-url-direct");
    // Without these limits it waits as long as Instagram says, while all other clips wait behind it
    const result = await Promise.race([
      instagramGetUrl(videoUrl, { retries: 0, delay: 0 }),
      new Promise((_, reject) => setTimeout(reject, 30000, new Error("no answer"))),
    ]);
    if (!result?.url_list?.length) throw new Error("no URLs");
    return await saveUrl(result.url_list[0], "https://www.instagram.com/", options);
  } catch (e) {
    log("Download", `Instagram: the last way failed too: ${e.message}`, "warn");
    throw new Error("Instagram did not give out this video. It may be private or need a login.");
  }
}

// ── YouTube ──
async function handleYouTube(videoUrl, options) {
  try {
    return await downloadWithYtDlp(videoUrl, { ...options, args: FAST_YOUTUBE });
  } catch (e) {
    if (e.timedOut || e.refused) throw e;
    log("Download", `YouTube: the fast way failed, trying the normal way: ${e.message}`, "warn");
    return downloadWithYtDlp(videoUrl, options);
  }
}

// ── Reddit ──
async function handleReddit(videoUrl, options) {
  const [postUrl, direct] = videoUrl.split("#");
  try {
    return await downloadWithYtDlp(postUrl, options);
  } catch (e) {
    const id = direct?.match(/^v\.redd\.it\/(\w+)$/)?.[1];
    if (!id) throw e;
    log("Download", `Reddit: the post failed, trying the video address: ${e.message}`, "warn");
    return downloadWithYtDlp(`https://v.redd.it/${id}/DASHPlaylist.mpd`, options);
  }
}

// ── yt-dlp ──
async function downloadWithYtDlp(videoUrl, { onProgress, onDetails, small, cookieFile, args = [] }) {
  const dir = await makeFolder();
  try {
    if (cookieFile) {
      // yt-dlp writes to its cookie file, so downloads must not share one
      const copy = path.join(dir, "cookies.txt");
      await copyFile(cookieFile, copy);
      args = [...args, "--cookies", copy];
    }
    const about = await ytDlp(
      [
        "--no-playlist", "--playlist-items", "1", "--match-filters", "!is_live", // a live video never ends
        "-f", FORMAT, "-S", small ? "res:480" : "res:1080", "--merge-output-format", "mp4",
        ...args,
        "-o", path.join(dir, "clip.%(ext)s"),
      ],
      videoUrl,
      { onProgress, timeoutMs: DOWNLOAD_TIMEOUT_MS }
    );
    if (cookieFile) await rm(path.join(dir, "cookies.txt"), { force: true });

    const name = (await readdir(dir)).find((f) => /^clip\.\w+$/.test(f));
    if (!name) throw new Error("No video was found at this link.");
    await onDetails(fromYtDlp(about, detectPlatform(videoUrl)));
    return path.join(dir, name);
  } catch (err) {
    await removeFolder(dir);
    throw err;
  }
}

// ── Files ──
async function saveUrl(url, referer, { onProgress }) {
  const { res } = await visit(url, isPublic, { headers: { Referer: referer }, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || /text\/html|application\/json/.test(type)) {
    throw new Error(`no video in the response (${res.status})`);
  }

  const total = Number(res.headers.get("content-length"));
  let received = 0;
  const dir = await makeFolder();
  try {
    const file = path.join(dir, "clip.mp4");
    await pipeline(
      Readable.fromWeb(res.body),
      async function* (chunks) {
        for await (const chunk of chunks) {
          received += chunk.length;
          if (total) onProgress?.(Math.floor((received / total) * 100));
          yield chunk;
        }
      },
      createWriteStream(file)
    );
    return file;
  } catch (err) {
    await removeFolder(dir);
    throw err;
  }
}
