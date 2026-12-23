// Splits a ranking video into its clips, using only ffmpeg.
//
// 1. Look at small copies of the frames to find the part of the screen that
//    moves. The title and the black bars stay still, so they fall away.
// 2. Find the cuts inside that part. A cut changes the colours of the picture
//    and most of its pixels at once. A moving camera or a caption does not.
// 3. Group the shots into clips and pick the clearest pictures of each.

import { spawn } from "child_process";

const W = 90;
const H = 160;
const FPS = 10;
const FRAME = W * H * 3;
const MAX_SECONDS = 180;
const MIN_SHOT = 0.6; // seconds. Anything shorter is a flash or a transition

export function run(command, args, { timeoutMs = 120000, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const out = [];
    let err = "";
    const timer = setTimeout(() => {
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      else child.kill("SIGKILL");
      err = "took too long";
    }, timeoutMs);
    child.stdout.on("data", (d) => { out.push(d); onLine?.(String(d)); });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === "ENOENT" ? `${command} is not installed on this computer.` : e.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(err.trim().slice(-600) || `${command} stopped with code ${code}`));
    });
  });
}

export async function probe(file) {
  const out = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file]);
  const info = JSON.parse(out);
  return { width: info.streams[0].width, height: info.streams[0].height, duration: Number(info.format.duration) };
}

async function smallFrames(file, { fps = FPS, seconds = MAX_SECONDS, big = false } = {}) {
  const raw = await run("ffmpeg", [
    "-v", "error", ...(big ? ["-skip_loop_filter", "all"] : []), "-t", String(seconds), "-i", file, "-an",
    "-vf", `fps=${fps},scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
  ]);
  const frames = [];
  for (let i = 0; i + FRAME <= raw.length; i += FRAME) frames.push(raw.subarray(i, i + FRAME));
  return frames;
}

/** The part of the screen that moves, in small-frame pixels. */
export function movingBox(frames) {
  const step = Math.max(1, Math.floor(frames.length / 80));
  const picked = frames.filter((_, i) => i % step === 0);
  const spread = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    let sum = 0;
    let squares = 0;
    for (const f of picked) {
      const v = f[p * 3 + 1];
      sum += v;
      squares += v * v;
    }
    const mean = sum / picked.length;
    spread[p] = Math.sqrt(Math.max(0, squares / picked.length - mean * mean));
  }
  const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const rows = Array.from({ length: H }, (_, y) => median(spread.subarray(y * W, (y + 1) * W)));
  const [top, bottom] = longestRun(rows, 12);
  const columns = Array.from({ length: W }, (_, x) => median(Array.from({ length: bottom - top }, (_, i) => spread[(top + i) * W + x])));
  const [left, right] = longestRun(columns, 12);
  // Too small to be the video itself: use the whole screen instead
  if (bottom - top < H * 0.2 || right - left < W * 0.4) return { left: 0, right: W, top: 0, bottom: H };
  return { left, right, top, bottom };
}

function longestRun(values, limit) {
  let best = [0, 0];
  let start = null;
  let gap = 0;
  values.concat(-1, -1, -1, -1).forEach((v, i) => {
    if (v > limit) {
      start ??= i;
      gap = 0;
    } else if (start !== null && ++gap > 3) {
      const end = i - gap + 1;
      if (end - start > best[1] - best[0]) best = [start, end];
      start = null;
      gap = 0;
    }
  });
  return best;
}

function describe(frame, box) {
  const histogram = new Float32Array(64);
  const cells = new Float32Array(12 * 12 * 3);
  const counts = new Float32Array(12 * 12);
  let bright = 0;
  let total = 0;
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = ((box.top + y) * W + box.left + x) * 3;
      const r = frame[p], g = frame[p + 1], b = frame[p + 2];
      histogram[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]++;
      const c = Math.floor((y * 12) / h) * 12 + Math.floor((x * 12) / w);
      cells[c * 3] += r; cells[c * 3 + 1] += g; cells[c * 3 + 2] += b;
      counts[c]++;
      if (Math.max(r, g, b) > 28) bright++;
      total++;
    }
  }
  for (let i = 0; i < 64; i++) histogram[i] /= total;
  for (let c = 0; c < 144; c++) for (let k = 0; k < 3; k++) cells[c * 3 + k] /= counts[c] || 1;
  return { histogram, cells, bright: bright / total };
}

const colourChange = (a, b) => a.histogram.reduce((s, v, i) => s + Math.abs(v - b.histogram[i]), 0) / 2; // 0 to 1
const pictureChange = (a, b) => a.cells.reduce((s, v, i) => s + Math.abs(v - b.cells[i]), 0) / a.cells.length; // 0 to 255

/** How different two frames are. Above 1 means it is a different picture. */
export function difference(a, b) {
  return Math.min(colourChange(a, b) / 0.3, pictureChange(a, b) / 24);
}

/** Finds the shots, then groups them into clips. Times are in seconds. */
export function findClips(frames, box) {
  const info = frames.map((f) => describe(f, box));
  const blank = info.map((d) => d.bright < 0.1);

  const shots = [];
  let start = 0;
  const close = (end) => {
    if (end > start) shots.push({ start: start / FPS, end: end / FPS, blank: blank[start] });
    start = end;
  };
  for (let i = 1; i < info.length; i++) {
    if (blank[i] !== blank[i - 1]) { close(i); continue; }
    if (blank[i]) continue;
    const jump = difference(info[i - 1], info[i]);
    // Fast movement gives many medium changes in a row. A cut stands alone.
    const around = [i - 3, i - 2, i + 2, i + 3].filter((j) => j > 0 && j < info.length && !blank[j] && !blank[j - 1]);
    const usual = around.reduce((s, j) => s + difference(info[j - 1], info[j]), 0) / (around.length || 1);
    if (jump > 0.8 && jump > usual * 2.5) close(i);
  }
  close(info.length);

  // Black gaps separate the ranks in many videos. Without them every shot
  // counts as a clip, and a shot that goes back to an earlier scene joins it.
  // A gap much shorter than the others is only a flash inside a clip.
  const dark = shots.filter((s) => s.blank && s.start > 0.5 && s.end < info.length / FPS);
  const longest = Math.max(0, ...dark.map((s) => s.end - s.start));
  const isGap = (s) => s.end - s.start >= Math.max(0.2, longest * 0.55);
  const gaps = dark.filter(isGap);
  const clips = [];
  let current = null;
  for (const shot of shots) {
    if (shot.blank) { if (gaps.length >= 2 && isGap(shot)) current = null; continue; }
    if (shot.end - shot.start < MIN_SHOT) continue;
    if (gaps.length >= 2) {
      if (current) current.shots.push(shot);
      else clips.push((current = { shots: [shot] }));
      continue;
    }
    const middle = (s) => info[Math.min(info.length - 1, Math.round(((s.start + s.end) / 2) * FPS))];
    const last = clips[clips.length - 1];
    const before = last?.shots.slice(-2).some((s) =>
      difference(middle(s), middle(shot)) < 0.55 || difference(info[Math.max(0, Math.round(s.end * FPS) - 2)], info[Math.round(shot.start * FPS) + 1]) < 0.55);
    if (before) last.shots.push(shot);
    else clips.push({ shots: [shot] });
  }
  return clips.map((c) => ({ start: c.shots[0].start, end: c.shots[c.shots.length - 1].end, shots: c.shots }));
}

// Clips in one video often have different heights. This takes the black bars off
// one clip, together with a title that stands on them.
function clipBox(frames, clip, box) {
  const all = frames.slice(Math.round(clip.start * FPS) + 1, Math.max(Math.round(clip.start * FPS) + 2, Math.round(clip.end * FPS) - 1));
  const step = Math.max(1, Math.floor(all.length / 12));
  const picked = all.filter((_, i) => i % step === 0);
  // Dark in a good part of the row at every moment: a bar, even with a wide title on it
  const isBar = (count, at) => picked.every((f) => {
    let dark = 0;
    for (let i = 0; i < count; i++) if (f[at(i) * 3 + 1] < 10) dark++;
    return dark > count * 0.28;
  });
  const barFrom = (from, to, test) => {
    const way = from < to ? 1 : -1;
    let edge = from;
    let gap = 0;
    for (let y = from; y !== to && gap < 3; y += way) {
      if (test(y)) { edge = y + way; gap = 0; } else gap++;
    }
    return edge;
  };
  const wide = box.right - box.left;
  const high = box.bottom - box.top;
  const row = (y) => isBar(wide, (i) => y * W + box.left + i);
  const top = barFrom(box.top, box.bottom - 1, row);
  const bottom = barFrom(box.bottom - 1, box.top, row) + 1;
  // A dark scene can look like a bar. Better too much picture than too little.
  return bottom - top < high * 0.4 ? box : { ...box, top, bottom };
}

/** "big" reads a sharp video a little quicker. Leaving out frames would be faster still, but then repeats are missed. */
export async function splitVideo(file, { big = false } = {}) {
  const [size, frames] = await Promise.all([probe(file), smallFrames(file, { big })]);
  if (frames.length < FPS) throw new Error("This video is too short to split.");
  const box = movingBox(frames);
  const clips = findClips(frames, box);
  const even = (n) => Math.floor(n / 2) * 2;
  const inPixels = (b) => ({
    x: even((b.left / W) * size.width),
    y: even((b.top / H) * size.height),
    w: even(((b.right - b.left) / W) * size.width),
    h: even(((b.bottom - b.top) / H) * size.height),
  });
  for (const clip of clips) clip.crop = inPixels(clipBox(frames, clip, box));
  return { ...size, crop: inPixels(box), clips, frames, box };
}

export { FPS, W, H, smallFrames };
