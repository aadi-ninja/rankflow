import { NextResponse } from "next/server";
import { spawn } from "child_process";
import { createReadStream, existsSync } from "fs";
import { mkdtemp, readdir, rm, stat } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { Readable } from "stream";
import { detectPlatform } from "@/lib/platforms";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

// H.264 + AAC first, because every video editor opens it. YouTube and Reddit
// keep picture and sound in separate files, which yt-dlp joins with ffmpeg.
const FORMAT = "bv*[vcodec^=avc1]+ba[acodec^=mp4a]/b[ext=mp4]/bv*+ba/b";

// YouTube's "visionos" player hands out full quality links without a slow
// puzzle, so it is tried first. The normal way is the fallback.
const FAST_YOUTUBE = ["--extractor-args", "youtube:player_client=visionos"];

// Download id (made up by the page) -> percent, for the progress on the button.
// Kept on globalThis, because Next.js may load this file more than once.
const progress = (globalThis.rankflowProgress ??= new Map());

/**
 * Downloads a video from a social media link and returns it as a file.
 *
 * TikTok:    TikWM API, then yt-dlp.
 * Instagram: yt-dlp (with cookies.txt if present, then without), then instagram-url-direct.
 * Reddit:    yt-dlp on the post, then on the video address saved behind the "#".
 * YouTube:   yt-dlp the fast way, then the normal way.
 * Facebook:  yt-dlp.
 *
 * With ?progress=ID instead of a link, returns how far that download is.
 */
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  if (searchParams.has("progress")) {
    return NextResponse.json({ percent: progress.get(searchParams.get("progress")) ?? null });
  }

  const videoUrl = searchParams.get("url");
  if (!videoUrl) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
  }

  const handlers = {
    TikTok: handleTikTok,
    Instagram: handleInstagram,
    Reddit: handleReddit,
    YouTube: handleYouTube,
    Facebook: downloadWithYtDlp,
  };
  const handler = handlers[detectPlatform(videoUrl)];
  if (!handler) {
    return NextResponse.json({ error: "Unsupported URL" }, { status: 400 });
  }

  const id = searchParams.get("id");
  const onProgress = (percent) => { if (id) progress.set(id, percent); };
  try {
    return await handler(videoUrl, { signal: request.signal, onProgress });
  } catch (err) {
    console.error("[Download API] Error:", err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  } finally {
    progress.delete(id);
  }
}

// ── TikTok ──
async function handleTikTok(videoUrl, options) {
  try {
    const apiRes = await fetch(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(videoUrl)}&hd=1`,
      { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(20000) }
    );
    const json = await apiRes.json();
    const playUrl = json.data?.hdplay || json.data?.play;
    if (!playUrl) throw new Error("no play URL");
    return await streamUrl(playUrl, "https://www.tikwm.com/");
  } catch (e) {
    console.warn("[Download] TikWM failed, trying yt-dlp:", e.message);
  }
  return downloadWithYtDlp(videoUrl, options);
}

// ── Instagram ──
async function handleInstagram(videoUrl, options) {
  // Old cookies make Instagram return an empty answer, while public posts still
  // work without any, so try both.
  const cookies = path.join(process.cwd(), "cookies.txt");
  for (const args of existsSync(cookies) ? [["--cookies", cookies], []] : [[]]) {
    try {
      return await downloadWithYtDlp(videoUrl, { ...options, args });
    } catch (e) {
      if (options.signal?.aborted) throw e;
      console.warn(`[Download] yt-dlp failed for Instagram (${args.length ? "with" : "no"} cookies):`, e.message);
    }
  }

  try {
    const { instagramGetUrl } = await import("instagram-url-direct");
    const result = await instagramGetUrl(videoUrl);
    if (!result?.url_list?.length) throw new Error("no URLs");
    return await streamUrl(result.url_list[0], "https://www.instagram.com/");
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
    if (options.signal?.aborted || e.timedOut) throw e;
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
    if (!id || options.signal?.aborted) throw e;
    console.warn("[Download] Reddit post failed, trying the video address:", e.message);
    return downloadWithYtDlp(`https://v.redd.it/${id}/DASHPlaylist.mpd`, options);
  }
}

// ── yt-dlp ──
async function downloadWithYtDlp(videoUrl, { signal, onProgress, args = [] } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "rankflow-"));
  const cleanUp = () => rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});

  try {
    await runYtDlp(
      [
        "--no-update", "--no-warnings", "--quiet", "--no-playlist",
        "--progress", "--newline", "--progress-template", "download:%(progress._percent)s", "--playlist-items", "1",
        "-f", FORMAT, "-S", "res:1080", "--merge-output-format", "mp4",
        ...args,
        "-o", path.join(dir, "clip.%(ext)s"),
        "--", videoUrl,
      ],
      { signal, onProgress }
    );
    const name = (await readdir(dir)).find((f) => /^clip\.\w+$/.test(f));
    if (!name) throw new Error("No video was found at this link.");

    const file = path.join(dir, name);
    const { size } = await stat(file);
    const stream = createReadStream(file);
    stream.on("close", cleanUp); // sent completely, or the browser went away
    return videoResponse(Readable.toWeb(stream), size);
  } catch (err) {
    await cleanUp();
    throw err;
  }
}

// Arguments go in as a list, never through a shell, so a link cannot run commands
function runYtDlp(args, { signal, onProgress }) {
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
    signal?.addEventListener("abort", stop, { once: true });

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
      signal?.removeEventListener("abort", stop);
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

// ── Responses ──
async function streamUrl(url, referer) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Referer: referer } });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || /text\/html|application\/json/.test(type)) {
    throw new Error(`no video in the response (${res.status})`);
  }
  return videoResponse(res.body, res.headers.get("content-length"));
}

function videoResponse(body, size) {
  const headers = {
    "Content-Type": "video/mp4",
    "Content-Disposition": 'attachment; filename="clip.mp4"',
  };
  if (size) headers["Content-Length"] = String(size);
  return new NextResponse(body, { headers });
}
