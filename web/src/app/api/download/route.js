import { NextResponse } from "next/server";
import { spawn } from "child_process";
import { createReadStream, createWriteStream, existsSync } from "fs";
import { copyFile, mkdtemp, readdir, rm, stat } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { detectPlatform } from "@/lib/platforms";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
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

// How many downloads run at once, and the pause between two starts. TikWM allows
// one request per second. Instagram uses the login in cookies.txt, and too many
// requests at once could get that account blocked.
const LANES = {
  TikTok: { max: 8, gapMs: 1200 },
  Instagram: { max: 1, gapMs: 1000 },
  other: { max: 8, gapMs: 0 },
};

const KEEP_FILES_MS = 30 * 60 * 1000; // for finished clips nobody picked up

// Kept on globalThis, because Next.js may load this file more than once
const { jobs, lanes } = (globalThis.rankflowDownloads ??= { jobs: new Map(), lanes: new Map() });

/**
 * Downloads run on the server, so a page can start many at the same time
 * (a browser only allows about 6 open requests per website).
 *
 * POST { id, url }        starts a download. The page makes up the id.
 * GET  ?progress=ID,ID    { ID: { state, percent, error } }
 *                         state: waiting, running, ready or failed
 * GET  ?file=ID           the finished video. Can be fetched once.
 */
export async function POST(request) {
  const { id, url } = await request.json().catch(() => ({}));
  if (!/^[\w-]{8,64}$/.test(id || "") || jobs.has(id)) {
    return NextResponse.json({ error: "Missing or repeated id" }, { status: 400 });
  }
  const platform = detectPlatform(url);
  if (!platform) {
    return NextResponse.json({ error: "Unsupported URL" }, { status: 400 });
  }

  const job = { state: "waiting", percent: null, error: null, file: null };
  jobs.set(id, job);
  enqueue(LANES[platform] ? platform : "other", () => runJob(id, job, platform, url));
  return NextResponse.json({ ok: true });
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);

  if (searchParams.has("progress")) {
    const ids = searchParams.get("progress").split(",");
    return NextResponse.json(Object.fromEntries(
      ids.map((id) => {
        const job = jobs.get(id);
        return [id, job ? { state: job.state, percent: job.percent, error: job.error } : null];
      })
    ));
  }

  const id = searchParams.get("file");
  const job = jobs.get(id);
  if (job?.state !== "ready") {
    return NextResponse.json({ error: "This download is not ready" }, { status: 404 });
  }
  jobs.delete(id);
  const { size } = await stat(job.file);
  const stream = createReadStream(job.file);
  stream.on("close", () => removeFolderOf(job.file)); // sent completely, or the page went away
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
  try {
    job.file = await HANDLERS[platform](url, { onProgress: (percent) => { job.percent = percent; } });
    job.state = "ready";
  } catch (err) {
    console.error("[Download API] Error:", err.message);
    job.error = err.message;
    job.state = "failed";
  }
  setTimeout(() => {
    if (jobs.delete(id) && job.file) removeFolderOf(job.file);
  }, KEEP_FILES_MS).unref();
}

// Runs the downloads of a lane in the order they came in
function enqueue(name, work) {
  if (!lanes.has(name)) lanes.set(name, { queue: [], running: 0, nextStart: 0, timer: null });
  lanes.get(name).queue.push(work);
  startNext(name);
}

function startNext(name) {
  const lane = lanes.get(name);
  const { max, gapMs } = LANES[name];
  while (lane.queue.length && lane.running < max) {
    const wait = lane.nextStart - Date.now();
    if (wait > 0) {
      lane.timer ??= setTimeout(() => { lane.timer = null; startNext(name); }, wait);
      return;
    }
    lane.nextStart = Date.now() + gapMs;
    lane.running++;
    lane.queue.shift()().finally(() => { lane.running--; startNext(name); });
  }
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
      const apiRes = await fetch(
        `https://www.tikwm.com/api/?url=${encodeURIComponent(videoUrl)}&hd=1`,
        { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(20000) }
      );
      const json = await apiRes.json();
      const playUrl = json.data?.hdplay || json.data?.play;
      if (!playUrl) throw new Error(json.msg || "no play URL");
      return await saveUrl(playUrl, "https://www.tikwm.com/", options);
    } catch (e) {
      console.warn(`[Download] TikWM attempt ${attempt} failed:`, e.message);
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
      console.warn(`[Download] yt-dlp failed for Instagram (${cookieFile ? "with" : "no"} cookies):`, e.message);
    }
  }

  try {
    const { instagramGetUrl } = await import("instagram-url-direct");
    const result = await instagramGetUrl(videoUrl);
    if (!result?.url_list?.length) throw new Error("no URLs");
    return await saveUrl(result.url_list[0], "https://www.instagram.com/", options);
  } catch (e) {
    console.error("[Download] instagram-url-direct failed:", e.message);
    throw new Error("Instagram did not give out this video. It may be private or need a login.");
  }
}

// ── YouTube ──
async function handleYouTube(videoUrl, options) {
  try {
    return await downloadWithYtDlp(videoUrl, { ...options, args: FAST_YOUTUBE });
  } catch (e) {
    if (e.timedOut) throw e;
    console.warn("[Download] Fast YouTube download failed, trying the normal way:", e.message);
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
    console.warn("[Download] Reddit post failed, trying the video address:", e.message);
    return downloadWithYtDlp(`https://v.redd.it/${id}/DASHPlaylist.mpd`, options);
  }
}

// ── yt-dlp ──
async function downloadWithYtDlp(videoUrl, { onProgress, cookieFile, args = [] } = {}) {
  const dir = await makeFolder();
  try {
    if (cookieFile) {
      // yt-dlp writes to its cookie file, so downloads must not share one
      const copy = path.join(dir, "cookies.txt");
      await copyFile(cookieFile, copy);
      args = [...args, "--cookies", copy];
    }
    await runYtDlp(
      [
        "--no-update", "--no-warnings", "--quiet", "--no-playlist",
        "--progress", "--newline", "--progress-template", "download:%(progress._percent)s", "--playlist-items", "1",
        "-f", FORMAT, "-S", "res:1080", "--merge-output-format", "mp4",
        ...args,
        "-o", path.join(dir, "clip.%(ext)s"),
        "--", videoUrl,
      ],
      onProgress
    );
    if (cookieFile) await rm(path.join(dir, "cookies.txt"), { force: true });

    const name = (await readdir(dir)).find((f) => /^clip\.\w+$/.test(f));
    if (!name) throw new Error("No video was found at this link.");
    return path.join(dir, name);
  } catch (err) {
    await removeFolder(dir);
    throw err;
  }
}

// Arguments go in as a list, never through a shell, so a link cannot run commands
function runYtDlp(args, onProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stderr = "";
    let timedOut = false;

    const stop = () => {
      // On Windows yt-dlp runs as a child of its launcher, so end the whole tree
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      else child.kill("SIGKILL");
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, DOWNLOAD_TIMEOUT_MS);

    // Picture and sound come one after the other. The picture is nearly all of
    // the size, so the percentage only ever goes up.
    let highest = 0;
    child.stdout.on("data", (d) => {
      const percent = Math.floor(Math.max(...String(d).split("\n").map((line) => parseFloat(line) || 0)));
      if (percent > highest) onProgress?.(highest = Math.min(percent, 100));
    });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(err.code === "ENOENT" ? "yt-dlp is not installed on this computer." : err.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      if (timedOut) return reject(Object.assign(new Error("The download took longer than 5 minutes."), { timedOut }));
      console.error("[Download] yt-dlp failed:", stderr.slice(-500));
      reject(new Error(explain(stderr)));
    });
  });
}

function explain(stderr) {
  if (/log ?in|cookies|authenticat|private|members-only/i.test(stderr)) return "This video is private or needs a login.";
  if (/unavailable|removed|deleted|404/i.test(stderr)) return "This video is no longer available.";
  if (/403|429|blocked/i.test(stderr)) return "The site refused the download. Try again later.";
  if (/unsupported url|no video/i.test(stderr)) return "No video was found at this link.";
  return "The video could not be downloaded.";
}

// ── Files ──
async function saveUrl(url, referer, { onProgress } = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Referer: referer },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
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

// Every download gets a folder of its own in the system's temp folder
function makeFolder() {
  return mkdtemp(path.join(tmpdir(), "rankflow-"));
}

function removeFolder(dir) {
  return rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}

function removeFolderOf(file) {
  return removeFolder(path.dirname(file));
}
