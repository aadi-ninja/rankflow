// Runs yt-dlp. A few copies of it stay loaded in the background
// (engine/ytdlp_worker.py), which saves about 2 seconds per video. Several videos
// in one copy slow each other down, so there are more. If they cannot start,
// yt-dlp is started the normal way.
import { spawn } from "child_process";
import { existsSync } from "fs";
import path from "path";
import { createInterface } from "readline";
import { detectPlatform } from "@/lib/platforms";
import { log } from "./log";
import { visit } from "./visit";

const ROOT = /* turbopackIgnore: true */ process.cwd();
const TIMEOUT_MS = 5 * 60 * 1000;
const COPIES = 3;
const RESTS_MIN = [10, 20, 40, 60];

// tools/ holds RankFlow's own yt-dlp, kept up to date by Start-RankFlow.bat
function tool(name) {
  const own = path.join(ROOT, "..", "tools", "yt-dlp", "Scripts", `${name}.exe`);
  return existsSync(own) ? own : name;
}

const state = (globalThis.rankflowYtDlp ??= { workers: [], jobs: new Map(), next: 1, youtube: { until: 0, times: 0, asking: null } });

/** Loads the copies one after the other, so starting RankFlow stays quick. */
export async function warmUp() {
  while (state.workers.length < COPIES) {
    if (!(await startWorker().ready)) return;
  }
  log("Downloader", `ready, yt-dlp ${state.workers[0]?.version}`, "good");
}

function pickWorker() {
  const usable = state.workers.filter((w) => !w.broken);
  const free = usable.sort((a, b) => a.busy - b.busy || Number(!a.version) - Number(!b.version))[0];
  if (free && (free.busy === 0 || state.workers.length >= COPIES)) return free;
  // Every copy is busy: start one more, and use it if it is the better choice
  if (state.workers.length < COPIES) return startWorker();
  return free || state.workers[0];
}

function startWorker() {
  const child = spawn(tool("python"), ["-u", path.join(ROOT, "engine", "ytdlp_worker.py")], {
    stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  let errors = "";
  child.stderr.on("data", (d) => { errors = (errors + d).slice(-500); });
  const worker = { child, version: null, busy: 0, broken: false };
  state.workers.push(worker);
  worker.ready = new Promise((resolve) => {
    const stop = (works) => {
      resolve(works);
      if (works || worker.broken) return;
      worker.broken = true;
      log("Downloader", worker.version ? `one copy of yt-dlp stopped, a new one starts when needed. ${errors}` : `yt-dlp could not stay loaded, so downloads start more slowly. ${errors}`, "warn");
      for (const [id, job] of state.jobs) {
        if (job.worker !== worker) continue;
        state.jobs.delete(id);
        job.reject(Object.assign(new Error("The download tool stopped."), { stopped: true }));
      }
      // Try again later: it may only have been closed, or updated
      setTimeout(() => { state.workers = state.workers.filter((w) => w !== worker); }, worker.version ? 0 : 60000).unref();
    };
    child.on("error", () => stop(false));
    child.on("exit", () => stop(false));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const message = JSON.parse(line);
      if (message.ready) {
        worker.version = message.ready;
        return resolve(true);
      }
      const job = state.jobs.get(message.id);
      if (!job) return;
      if (message.percent != null) return job.onProgress?.(message.percent);
      if (message.file) return job.onFile?.(message.file);
      state.jobs.delete(message.id);
      if (message.ok) job.resolve(message.info);
      else job.reject(message.late ? tooLong() : new Error(message.error));
    });
  });
  child.stdin.on("error", () => {});
  child.unref();
  child.stdin.unref?.();
  child.stdout.unref?.();
  child.stderr.unref?.();
  return worker;
}

// Links that only lead to the real one
const SHORT = /^https?:\/\/(redd\.it|v\.redd\.it|fb\.watch)\/\w+\/?$|reddit\.com\/r\/\w+\/s\/|(facebook|instagram)\.com\/share\//;
const PLAYLIST = /^https:\/\/v\.redd\.it\/\w+\/DASHPlaylist\.mpd$/;

async function realLink(link) {
  if (!SHORT.test(link)) return link;
  const { res, url } = await visit(link, (stop) => detectPlatform(stop), { signal: AbortSignal.timeout(10000) }).catch(() => ({ url: link }));
  await res?.body?.cancel();
  return String(url);
}

// ── When YouTube says no ──
// "Sign in to confirm you're not a bot" is about the internet connection, not about one video,
// and it can last for hours. Asking on and on makes that longer. So the rests get longer, and
// after one a single video asks first, while the others wait for what it hears.
const { youtube } = state;

/** When YouTube may be asked again, or 0 if it can be asked now. */
export const youtubeRests = () => (youtube.until > Date.now() ? youtube.until : 0);

const refusal = () => Object.assign(new Error("YouTube does not hand out videos to your internet connection right now."), { refused: true, until: youtube.until });

export async function askYouTube(work) {
  for (;;) {
    if (youtubeRests()) throw refusal();
    if (!youtube.times || !youtube.asking) break;
    await youtube.asking;
  }
  const answer = work();
  const asking = answer.then(() => { youtube.times = 0; }, (err) => {
    if (!err.tooMany || youtubeRests()) return; // several refusals in one moment are one
    youtube.until = Date.now() + RESTS_MIN[Math.min(youtube.times++, RESTS_MIN.length - 1)] * 60000;
    log("YouTube", `does not hand out videos right now. RankFlow leaves it alone until ${new Date(youtube.until).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`, "warn");
  }).finally(() => { if (youtube.asking === asking) youtube.asking = null; });
  youtube.asking = asking;
  try {
    return await answer;
  } catch (err) {
    await asking;
    throw err.tooMany ? refusal() : err;
  }
}

/** Runs yt-dlp and returns what it knows about the video. onFile hears about files that are complete before the rest is. */
export async function ytDlp(options, givenLink, { onProgress, onFile, timeoutMs = TIMEOUT_MS } = {}) {
  const link = await realLink(givenLink);
  // yt-dlp can also open any other website, and follow it into the home network. It may not.
  const only = PLAYLIST.test(link) ? [] : ["--use-extractors", "default,-generic"];
  // Sometimes a connection goes silent. Try again after 6 seconds, not after 20.
  const args = ["--socket-timeout", "6", ...only, ...options, "--", link];
  const work = () => download(args, { onProgress, onFile, timeoutMs });
  return detectPlatform(link) === "YouTube" ? askYouTube(work) : work();
}

async function download(args, { onProgress, onFile, timeoutMs }) {
  const worker = pickWorker();
  if (!worker.broken && (await worker.ready)) {
    try {
      return await ask(worker, args, { onProgress, onFile }, timeoutMs);
    } catch (err) {
      if (!err.stopped) throw fail(err);
    }
  }
  return runOnce(args, onProgress, timeoutMs);
}

const tooLong = () => Object.assign(new Error("The download took too long."), { timedOut: true });

function ask(worker, args, listeners, timeoutMs) {
  const id = String(state.next++);
  worker.busy++;
  return new Promise((resolve, reject) => {
    // The copy of yt-dlp stops by itself when the time is over. This is for when it hangs.
    const timer = setTimeout(() => {
      worker.busy--;
      state.jobs.delete(id);
      reject(tooLong());
    }, timeoutMs + 20000);
    const done = (finish) => (value) => { clearTimeout(timer); worker.busy--; finish(value); };
    state.jobs.set(id, { worker, ...listeners, resolve: done(resolve), reject: done(reject) });
    // Arguments go in as a list, never through a shell, so a link cannot run commands
    worker.child.stdin.write(JSON.stringify({ id, args, seconds: timeoutMs / 1000 }) + "\n");
  });
}

function runOnce(args, onProgress, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(tool("yt-dlp"), [
      "--ignore-config", "--no-warnings", "--progress", "--newline", "--progress-template", "download:%(progress._percent)s",
      "--print", "after_move:INFO %(.{id,title,description,uploader,channel,duration,webpage_url,view_count,like_count,comment_count,thumbnail,width,height})j", "--no-simulate", ...args,
    ], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let info = {};
    let errors = "";
    let highest = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      // On Windows yt-dlp runs as a child of its launcher, so end the whole tree
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      else child.kill("SIGKILL");
    }, timeoutMs);
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (line.startsWith("INFO ")) { try { info = JSON.parse(line.slice(5)); } catch { /* only the description is lost */ } return; }
      const percent = Math.floor(parseFloat(line) || 0);
      if (percent > highest) onProgress?.(highest = Math.min(percent, 100));
    });
    child.stderr.on("data", (d) => { errors += d; });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(err.code === "ENOENT" ? "yt-dlp is not installed on this computer." : err.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(info);
      else reject(timedOut ? tooLong() : fail(new Error(errors)));
    });
  });
}

function fail(err) {
  if (err.timedOut) return err;
  log("yt-dlp", err.message.slice(-500), "bad");
  return Object.assign(new Error(explain(err.message)), { tooMany: /not a bot|rate-limited|too many requests/i.test(err.message) });
}

function explain(text) {
  if (/confirm your age/i.test(text)) return "YouTube marks this video as 18+, so it only opens with a login. Use another video about this topic.";
  if (/log ?in|cookies|authenticat|private|members-only/i.test(text)) return "This video is private or needs a login.";
  if (/unavailable|removed|deleted|\b404\b/i.test(text)) return "This video is no longer available.";
  if (/\b(403|429)\b|blocked/i.test(text)) return "The site refused the download. Try again later.";
  if (/unsupported url|no suitable extractor|no video/i.test(text)) return "No video was found at this link.";
  return "The video could not be downloaded.";
}
