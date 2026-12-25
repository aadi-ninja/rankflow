// The Clip Finder: takes links to ranking videos, splits each one into clips and
// finds the clips they have in common. Every finished video is kept in
// data/finder/, so opening it again is instant.
import { createHash } from "crypto";
import { existsSync } from "fs";
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "fs/promises";
import { cpus } from "os";
import path from "path";
import { probe, run } from "../../../engine/splitter.mjs";
import { inLine } from "./lanes";
import { DATA } from "./store";
import { log, since } from "./log";
import { ytDlp, youtubeRests } from "./ytdlp";

const FOLDER = path.join(DATA, "finder");
const KEEP_VIDEOS = 60;
const VERSION = 5; // raise when the splitter changes, so saved results are made again
const SHARP = "bv*[vcodec^=avc1]/bv*/b"; // only the picture, 720 lines are enough to search with
const TINY = ["133", "160", "134"]; // YouTube's 240, 144 and 360 lines
const FAST_YOUTUBE = ["--extractor-args", "youtube:player_client=visionos"];
const GONE = /private|no longer|18\+/; // nobody can load or watch these

// ── Background threads ──
const threads = (globalThis.rankflowThreads ??= { list: [], queue: [], jobs: new Map(), next: 1 });
const MAX_THREADS = Math.max(1, Math.min(4, Math.floor(cpus().length / 3)));

function inBackground(task, input) {
  return new Promise((resolve, reject) => {
    threads.queue.push({ id: threads.next++, task, input, resolve, reject });
    pump();
  });
}

function pump() {
  while (threads.queue.length) {
    let thread = threads.list.find((t) => !t.job);
    if (!thread) {
      if (threads.list.length >= MAX_THREADS) return;
      thread = startThread();
    }
    thread.job = threads.queue.shift();
    thread.worker.ref();
    thread.worker.postMessage({ id: thread.job.id, task: thread.job.task, input: thread.job.input });
  }
}

function startThread() {
  const { Worker } = process.getBuiltinModule("worker_threads");
  const thread = { job: null, worker: new Worker(path.join(/* turbopackIgnore: true */ process.cwd(), "engine", "worker.mjs")) };
  const finish = (how, value) => {
    const { job } = thread;
    thread.job = null;
    thread.worker.unref();
    job?.[how](value);
    pump();
  };
  thread.worker.on("message", ({ result, error }) => (error ? finish("reject", new Error(error)) : finish("resolve", result)));
  thread.worker.on("error", (err) => {
    threads.list = threads.list.filter((t) => t !== thread);
    finish("reject", err);
  });
  threads.list.push(thread);
  return thread;
}

// ── Videos ──
// key -> { url, state, percent, error, info, frames, done }
// state: waiting, loading, splitting, ready or failed. Or refused: YouTube did not hand out the
// file, but the page can still watch the video and bring its pictures, see takeWatched.
const videos = (globalThis.rankflowVideos ??= new Map());

export const isKey = (key) => /^[a-f0-9]{16}$/.test(key || "");
const keyOf = (url) => createHash("sha256").update(cleanLink(url)).digest("hex").slice(0, 16);
export const videoFile = (key) => path.join(FOLDER, key, "video.mp4");
const tinyFile = (key) => path.join(FOLDER, key, "tiny.mp4");

// The same video has many links: youtu.be/ID, /shorts/ID, watch?v=ID&t=3s
function cleanLink(link) {
  const url = new URL(link);
  const v = url.searchParams.get("v");
  const id = url.hostname === "youtu.be" ? url.pathname.slice(1)
    : url.hostname.endsWith("youtube.com") ? v || url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)/)?.[1] : null;
  if (id) return `https://www.youtube.com/watch?v=${id}`;
  if (v && url.hostname.endsWith("facebook.com")) return `https://www.facebook.com/watch/?v=${v}`;
  return url.origin + url.pathname.replace(/\/$/, "");
}

/** Starts working on a video, or picks up the saved result. Returns its key. */
export function openVideo(url) {
  const key = keyOf(url);
  const known = videos.get(key);
  if (!known || ["failed", "refused"].includes(known.state)) begin(key, cleanLink(url), fromSite);
  return key;
}

/**
 * Goes on with a video that YouTube did not hand out. The page watched it, and "file" has ten
 * pictures a second (extension/content-player.js). "about" is what yt-dlp would have said.
 * With "problem", watching did not work either.
 */
export function takeWatched(key, { file, about, problem }) {
  const video = videos.get(key);
  if (video?.state !== "refused") return false; // another tab was quicker
  if (problem) {
    Object.assign(video, { state: "failed", error: problem });
    log("Clip Finder", `${problem} ${video.url}`, "bad");
  } else begin(key, video.url, (folder) => fromPage(folder, file, about));
  return true;
}

function begin(key, url, load) {
  const video = { url, state: "waiting", percent: null, error: null, info: null, frames: null };
  videos.set(key, video);
  const start = Date.now();
  video.done = work(key, video, load).then(
    () => { video.state = "ready"; log("Clip Finder", `${video.info.clips.length} clips in ${since(start)}: ${video.info.title || url}`, "good"); },
    (err) => {
      video.state = err.refused ? "refused" : "failed";
      video.error = err.message;
      if (err.refused) log("Clip Finder", `YouTube does not hand out this video, so the page watches it. ${url}`, "warn");
      else log("Clip Finder", `${err.message} ${url}`, "bad");
    }
  );
}

async function work(key, video, load) {
  const folder = path.join(FOLDER, key);
  const saved = await readFile(path.join(folder, "info.json"), "utf8").then(JSON.parse).catch(() => null);
  if (saved?.version >= 3 && existsSync(videoFile(key)) && (saved.version === VERSION || await cutAgain(key, video, saved))) {
    video.info = saved;
    const now = new Date();
    utimes(folder, now, now).catch(() => {});
    return;
  }
  await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => { throw new Error("Windows still uses the files of this video. Try again in a minute."); });
  await mkdir(folder, { recursive: true });
  try {
    video.state = "loading";
    const { about, sharp, tiny } = await load(folder, video);
    video.state = "splitting";
    const [size, early] = await Promise.all([probe(path.join(folder, sharp)), tiny?.split]);
    const { frames, frameSize, ...split } = early || await inBackground("split", { file: path.join(folder, sharp), big: true });
    // Nobody reads the files now, so they can get their final names
    await rename(path.join(folder, sharp), videoFile(key));
    if (tiny && tiny.name !== sharp) await rename(path.join(folder, tiny.name), tinyFile(key)).catch(() => {});
    keepFrames(key, { frames, frameSize });
    video.info = {
      version: VERSION, key, url: video.url, title: about.title || "", by: about.channel || about.uploader || "",
      views: about.view_count ?? null, credits: findCredits(about.description, about.channel || about.uploader), ...enlarge(split, size),
    };
    await writeFile(path.join(folder, "info.json"), JSON.stringify(video.info));
    tidy().catch(() => {});
  } catch (err) {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    throw err;
  }
}

// The ways to get a video into its folder. Both give { about, sharp, tiny }: what is known about
// it, the name of the file for the pictures, and if there is one, the tiny file { name, split }.

async function fromSite(folder, video) {
  const youtube = video.url.includes("youtube.com/");
  // YouTube also has a tiny version. The cuts are found in that one while the
  // sharp one is still loading.
  let tiny = null;
  const onFile = (file) => {
    const name = path.basename(file);
    if (tiny || !TINY.includes(path.parse(name).name)) return;
    video.state = "splitting";
    tiny = { name, split: inBackground("split", { file: path.join(folder, name) }).catch(() => null) };
  };
  const args = ["--no-playlist", "--playlist-items", "1", "--match-filters", "duration<=?600 & !is_live",
    "-f", youtube ? `${TINY.join("/")},${SHARP}` : SHARP, "-S", "res:720", "--remux-video", "mp4", "-o", path.join(folder, "%(format_id)s.%(ext)s")];
  const options = { onProgress: (percent) => { video.percent = percent; }, onFile, timeoutMs: 120000 };
  const about = youtube ? await inYouTubesLine(() => ytDlp([...args, ...FAST_YOUTUBE], video.url, options).catch((err) => {
    if (err.timedOut || err.refused || GONE.test(err.message)) throw err;
    return ytDlp(args, video.url, options);
  })) : await ytDlp(args, video.url, options);
  const files = await readdir(folder);
  const sharp = files.find((f) => f !== tiny?.name) || files[0];
  if (!sharp) throw new Error("This video is longer than 10 minutes, or has no picture.");
  return { about, sharp, tiny };
}

/** Waits for its turn, but hears at once when YouTube is left alone right now. */
async function inYouTubesLine(ask) {
  try {
    return await (youtubeRests() ? ask() : new Promise((resolve, reject) => inLine("YouTube", () => ask().then(resolve, reject))));
  } catch (err) {
    // Whatever went wrong, a video that is still there can be watched
    throw GONE.test(err.message) ? err : Object.assign(err, { refused: true });
  }
}

async function fromPage(folder, file, about) {
  const pictures = path.join(folder, "watched.ivf");
  await writeFile(pictures, Buffer.from(await file.arrayBuffer()));
  await run("ffmpeg", ["-v", "error", "-y", "-f", "ivf", "-i", pictures, "-c", "copy", "-movflags", "+faststart", path.join(folder, "watched.mp4")]);
  await rm(pictures, { force: true });
  return { about, sharp: "watched.mp4" };
}

// An older RankFlow cut this video in another way. The file is still here, so
// nothing has to be loaded again.
async function cutAgain(key, video, saved) {
  video.state = "splitting";
  const tiny = existsSync(tinyFile(key));
  const result = await inBackground("split", { file: tiny ? tinyFile(key) : videoFile(key), big: !tiny }).catch(() => null);
  if (!result) return false;
  const { frames, frameSize, ...split } = result;
  keepFrames(key, { frames, frameSize });
  Object.assign(saved, enlarge(split, saved), { version: VERSION });
  await writeFile(path.join(FOLDER, key, "info.json"), JSON.stringify(saved));
  return true;
}

// The cuts were found in the tiny version, but pictures come from the sharp one
function enlarge(split, { width, height }) {
  const even = (n) => Math.floor(n / 2) * 2;
  const larger = ({ x, y, w, h }) => ({
    x: even((x / split.width) * width), y: even((y / split.height) * height),
    w: even((w / split.width) * width), h: even((h / split.height) * height),
  });
  return { ...split, width, height, crop: larger(split.crop), clips: split.clips.map((c) => ({ ...c, crop: larger(c.crop) })) };
}

// Many ranking videos name the people whose clips they used
function findCredits(text = "", own = "") {
  const names = [...String(text || "").matchAll(/(?<![\w.])@([\w.-]{3,40})/g)].map((m) => m[1].replace(/[.-]+$/, ""));
  const links = [...String(text || "").matchAll(/https?:\/\/(?:www\.|vm\.)?(?:tiktok|instagram|youtube|reddit|facebook)\.com\/\S+/g)].map((m) => m[0]);
  const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return [...new Set([...names.filter((n) => plain(n) !== plain(own)).map((n) => "@" + n), ...links])].slice(0, 12);
}

const KEEP_FRAMES = 16; // about 20 MB per video
const used = (globalThis.rankflowUsed ??= new Set());

/** Remembers the frames of a video, and forgets those of the video that was used the longest time ago. */
function keepFrames(key, frames) {
  const video = videos.get(key);
  video.frames = Promise.resolve(frames);
  video.frames.catch(() => { video.frames = null; }); // the next one who needs them reads the video again
  used.delete(key);
  used.add(key);
  for (const old of [...used].slice(0, -KEEP_FRAMES)) {
    used.delete(old);
    if (videos.get(old)) videos.get(old).frames = null;
  }
  return video.frames;
}

// The small frames are not saved, so a video from an earlier visit is read again,
// once, no matter how many comparisons wait for it
async function framesOf(key) {
  const video = videos.get(key);
  const tiny = existsSync(tinyFile(key));
  const small = await keepFrames(key, video.frames
    || inBackground("split", { file: tiny ? tinyFile(key) : videoFile(key), big: !tiny }).then(({ frames, frameSize }) => ({ frames, frameSize })));
  const { width, height, box, clips } = video.info;
  return { ...small, key, width, height, box, clips };
}

async function tidy() {
  const folders = await Promise.all((await readdir(FOLDER)).map(async (name) => ({ name, at: (await stat(path.join(FOLDER, name))).mtimeMs })));
  for (const { name } of folders.sort((a, b) => b.at - a.at).slice(KEEP_VIDEOS)) {
    await rm(path.join(FOLDER, name), { recursive: true, force: true });
    videos.delete(name);
  }
}

// ── Clips that several videos share ──
const pairs = (globalThis.rankflowPairs ??= new Map()); // "key key" -> { state, shared, tries }
const TRIES = 2;

function comparePair(a, b) {
  const name = [a, b].sort().join(" ");
  const known = pairs.get(name);
  if (known && !(known.state === "failed" && known.tries < TRIES)) return known;
  const pair = { state: "running", shared: [], tries: (known?.tries || 0) + 1 };
  if (pairs.size > 400) pairs.delete(pairs.keys().next().value);
  pairs.set(name, pair);
  const [x, y] = name.split(" ");
  Promise.all([framesOf(x), framesOf(y)])
    .then(([left, right]) => inBackground("match", { a: left, b: right }))
    .then((found) => {
      pair.shared = found.map((f) => ({ a: { key: x, clip: f.a }, b: { key: y, clip: f.b }, score: f.score }));
      pair.state = "ready";
    })
    .catch((err) => { log("Clip Finder", `comparing two videos failed: ${err.message}`, "bad"); pair.state = "failed"; });
  return pair;
}

/** Everything the page shows about these videos right now. */
export function progress(keys) {
  const list = keys.map((key) => {
    const v = videos.get(key);
    return v ? { key, url: v.url, state: v.state, percent: v.percent, error: v.error, info: v.state === "ready" ? { ...v.info, version: undefined, box: undefined } : null } : { key, state: "unknown" };
  });
  const ready = list.filter((v) => v.state === "ready").map((v) => v.key);
  const shared = [];
  let comparing = false;
  for (let i = 0; i < ready.length; i++) for (let j = i + 1; j < ready.length; j++) {
    const pair = comparePair(ready[i], ready[j]);
    if (pair.state === "running") comparing = true;
    shared.push(...pair.shared);
  }
  const busy = list.some((v) => ["waiting", "loading", "refused", "splitting"].includes(v.state));
  return { videos: list, shared, comparing, done: !busy && !comparing };
}

/** Videos from an earlier visit are known on disk but not in memory. */
export async function remember(key) {
  if (videos.has(key)) return true;
  const saved = await readFile(path.join(FOLDER, key, "info.json"), "utf8").then(JSON.parse).catch(() => null);
  if (!saved) return false;
  openVideo(saved.url);
  await videos.get(key)?.done;
  return videos.get(key)?.state === "ready";
}

// ── Pictures ──
const making = new Map();

/** A picture of a video at one moment, without the title and the black bars. */
export async function picture(key, second, { small = false, withoutList = false } = {}) {
  const { clips, crop: whole } = videos.get(key).info;
  const crop = clips.find((c) => second >= c.start && second < c.end)?.crop || whole;
  const name = `${second.toFixed(2)}${small ? "s" : ""}${withoutList ? "n" : ""}.jpg`;
  const file = path.join(FOLDER, key, name), draft = path.join(FOLDER, key, `new-${name}`);
  if (!making.has(file)) {
    if (existsSync(file)) return readFile(file);
    const cut = withoutList ? Math.floor(crop.w * 0.15) * 2 : 0;
    const filter = `crop=${crop.w - cut}:${crop.h}:${crop.x + cut}:${crop.y}${small ? ",scale=360:-2" : ""}`;
    making.set(file, run("ffmpeg", ["-v", "error", "-y", "-ss", String(second), "-i", videoFile(key), "-frames:v", "1", "-vf", filter, "-q:v", small ? "5" : "2", draft])
      .then(() => rename(draft, file)).finally(() => making.delete(file)));
  }
  await making.get(file);
  return readFile(file);
}
