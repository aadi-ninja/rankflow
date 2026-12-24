// Splits a ranking video into its clips, using only ffmpeg.
//
// 1. Look at small copies of the frames to find the part of the screen that
//    moves. The title and the black bars stay still, so they fall away.
// 2. Find the cuts inside that part. A cut changes the colours of the picture
//    and most of its pixels at once. A moving camera or a caption does not.
// 3. Leave out what stands between the clips: cards with text and still pictures.
// 4. Group the shots into clips with the help of the ranking list on the screen.

import { spawn } from "child_process";
import { rankClips, readRanks } from "./ranks.mjs";
import { markRepeats, ownFrames } from "./repeats.mjs";

const W = 90;
const H = 160;
const FPS = 10;
const FRAME = W * H * 3;
const MAX_SECONDS = 180;
const MIN_SHOT = 0.6; // seconds. Anything shorter is a flash or a transition

export function run(command, args, { timeoutMs = 120000, onLine, onData } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const out = [];
    let err = "";
    const timer = setTimeout(() => {
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      else child.kill("SIGKILL");
      err = "took too long";
    }, timeoutMs);
    child.stdout.on("data", (d) => { if (onData) return onData(d); out.push(d); onLine?.(String(d)); });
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

// yuv420p keeps the brightness at full size and the colours at half size. So one
// pass gives grey pictures to read the list with and small ones in colour.
async function smallFrames(file, { fps = FPS, seconds = MAX_SECONDS, big = false } = {}) {
  const pixels = W * H;
  const frames = [];
  const grey = [];
  let raw = Buffer.allocUnsafe(pixels * 6);
  let filled = 0;
  // The colours are worked out while ffmpeg is still busy with the next pictures
  const onData = (data) => {
    for (let from = 0; from < data.length;) {
      const part = Math.min(raw.length - filled, data.length - from);
      data.copy(raw, filled, from, from + part);
      from += part;
      filled += part;
      if (filled < raw.length) break;
      const light = raw.subarray(0, pixels * 4);
      grey.push(light);
      frames.push(inColour(light, raw.subarray(pixels * 4, pixels * 5), raw.subarray(pixels * 5)));
      raw = Buffer.allocUnsafe(pixels * 6);
      filled = 0;
    }
  };
  await run("ffmpeg", [
    "-v", "error", ...(big ? ["-skip_loop_filter", "all"] : []), "-t", String(seconds), "-i", file, "-an",
    "-vf", `fps=${fps},scale=${W * 2}:${H * 2}:flags=area`, "-f", "rawvideo", "-pix_fmt", "yuv420p", "-",
  ], { onData });
  return { frames, grey };
}

function inColour(light, blue, red) {
  const out = new Uint8ClampedArray(FRAME);
  for (let y = 0, p = 0; y < H; y++) {
    for (let x = 0, q = y * 4 * W; x < W; x++, p++, q += 2) {
      const l = 0.291 * (light[q] + light[q + 1] + light[q + 2 * W] + light[q + 2 * W + 1]) - 18.624;
      const u = blue[p] - 128, v = red[p] - 128;
      out[p * 3] = l + 1.596 * v;
      out[p * 3 + 1] = l - 0.392 * u - 0.813 * v;
      out[p * 3 + 2] = l + 2.017 * u;
    }
  }
  return Buffer.from(out.buffer);
}

/** A plain card with text on it: nearly everything has exactly the same colour. No filmed picture has that. */
function isCard(frame, box) {
  // Every third point is enough
  const points = [];
  for (let y = box.top; y < box.bottom; y += 3) for (let x = box.left; x < box.right; x += 3) points.push((y * W + x) * 3);
  const near = (r, g, b, range) => points.filter((p) => Math.abs(frame[p] - r) < range && Math.abs(frame[p + 1] - g) < range && Math.abs(frame[p + 2] - b) < range);
  const colours = new Uint16Array(4096);
  let most = 0;
  for (const p of points) {
    const c = (frame[p] >> 4) * 256 + (frame[p + 1] >> 4) * 16 + (frame[p + 2] >> 4);
    if (++colours[c] > colours[most]) most = c;
  }
  if (colours[most] < points.length * 0.15) return false;
  const about = near((most >> 8) * 16 + 8, ((most >> 4) & 15) * 16 + 8, (most & 15) * 16 + 8, 12);
  const [r, g, b] = [0, 1, 2].map((k) => about.reduce((sum, p) => sum + frame[p + k], 0) / about.length);
  // Black bars and night scenes have a lot of black too
  return near(r, g, b, 5).length / points.length > (Math.max(r, g, b) < 40 ? 0.85 : 0.62);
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

/** 1 when the light and dark parts are in the same places, whatever the colours are. */
function sameScene(a, b) {
  const light = ({ cells }) => {
    const values = new Float32Array(cells.length / 3);
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i] = cells[i * 3] * 0.3 + cells[i * 3 + 1] * 0.59 + cells[i * 3 + 2] * 0.11;
    return values.map((v) => v - sum / values.length);
  };
  const u = light(a), v = light(b);
  let uu = 1, vv = 1, uv = 0;
  for (let i = 0; i < u.length; i++) { uu += u[i] * u[i]; vv += v[i] * v[i]; uv += u[i] * v[i]; }
  return uv / Math.sqrt(uu * vv);
}

/** A short still picture, like a meme shown as a reaction. Filmed clips always move a little. */
function isStill(frames, box, { start, end }) {
  if (end - start > 2.5) return false;
  const moves = [];
  for (let i = Math.round(start * FPS) + 1; i < Math.round(end * FPS) - 2; i++) {
    let sum = 0, count = 0;
    for (let y = box.top + 4; y < box.bottom - 4; y += 2) for (let x = W / 3; x < box.right - 4; x += 2, count++) {
      const p = (y * W + x) * 3;
      sum += Math.abs(frames[i][p] - frames[i + 1][p]) + Math.abs(frames[i][p + 1] - frames[i + 1][p + 1]) + Math.abs(frames[i][p + 2] - frames[i + 1][p + 2]);
    }
    moves.push(sum / count / 3);
  }
  return moves.length > 2 && moves.sort((a, b) => a - b)[Math.floor(moves.length * 0.7)] < 0.2;
}

/** Finds the shots, then groups them into clips. Times are in seconds. "list" is what the ranking list on the screen says. */
export function findClips(frames, box, grey, cards = frames.map((f) => isCard(f, box))) {
  const info = frames.map((f) => describe(f, box));
  // What is not a clip: black gaps and plain cards with text
  const kind = info.map((d, i) => (d.bright < 0.1 ? "black" : cards[i] ? "card" : ""));

  const jumps = info.map((d, i) => (i && !kind[i] && !kind[i - 1] ? difference(info[i - 1], d) : 0));
  const maybe = []; // changes that could be a cut, the ranking list decides
  const pieces = [];
  let start = 0;
  const close = (end) => {
    if (end > start) pieces.push({ start: start / FPS, end: end / FPS, kind: kind[start] });
    start = end;
  };
  for (let i = 1; i < info.length; i++) {
    if (kind[i] !== kind[i - 1]) { close(i); continue; }
    if (kind[i]) continue;
    const jump = jumps[i];
    // Fast movement gives many medium changes in a row. A cut stands alone.
    const around = [i - 3, i - 2, i + 2, i + 3].filter((j) => j > 0 && j < info.length && !kind[j] && !kind[j - 1]);
    const usual = around.reduce((s, j) => s + jumps[j], 0) / (around.length || 1);
    if (jump > 0.8 && jump > usual * 2.5) close(i);
    else if (jump > 0.4 && jump > usual * 5) maybe.push(i);
    else if (jump > 0.65 && jump > usual * 2.5) maybe.push(i);
    // Flashes and quick moves are used between two clips
    else if (jump > 1.5 && i + 4 < info.length && Math.max(...jumps.slice(i + 2, i + 8)) < 0.3 && sameScene(info[Math.max(0, i - 4)], info[i + 4]) < 0.5) maybe.push(i);
  }
  close(info.length);

  // Black gaps and cards separate the ranks in many videos. A black gap much
  // shorter than the others is only a flash inside a clip.
  const between = pieces.filter((s) => s.kind && s.start > 0.5 && s.end < info.length / FPS);
  const longest = Math.max(0, ...between.filter((s) => s.kind === "black").map((s) => s.end - s.start));
  const isGap = (s) => s.end - s.start >= (s.kind === "card" ? 0.3 : Math.max(0.2, longest * 0.55));
  const byGaps = between.filter(isGap).length >= 2;
  const shots = [];
  let part = 0;
  for (const piece of pieces) {
    if (piece.kind) { if (isGap(piece) && (byGaps || piece.kind === "card")) part++; }
    else if (piece.end - piece.start >= MIN_SHOT && !isStill(frames, box, piece)) shots.push({ start: piece.start, end: piece.end, part });
  }

  if (!shots.length) shots.push({ start: 0, end: info.length / FPS, part });

  const at = (seconds) => info[Math.max(0, Math.min(info.length - 1, Math.round(seconds * FPS)))];
  const middle = (s) => at((s.start + s.end) / 2);
  // The same picture goes on, only in other colours or after a flash
  for (let i = shots.length - 1; i > 0; i--) {
    const [a, b] = [shots[i - 1], shots[i]];
    if (a.part === b.part && b.start - a.end < 0.3 && sameScene(at(a.end - 0.2), at(b.start + 0.1)) > 0.85) shots.splice(i - 1, 2, { ...a, end: b.end });
  }

  const read = (list) => {
    if (!grey) return { answer: [], late: [] };
    const said = readRanks(grey, list, (a, b) => colourChange(middle(list[a]), middle(list[b])));
    return byGaps ? { answer: [], late: [], list: said.list, names: said.names, titles: said.titles } : said; // the gaps are surer than the list
  };
  let { answer, late, own, list, names, titles } = read(shots);
  // Is it another scene after this moment? A flash or a shake is over a moment later.
  const isOther = (i) => [0.3, 0.6, 0.9].every((t) => sameScene(at(i / FPS - 0.4), at(i / FPS + t)) < 0.6);
  if (own) {
    // Every name is only there while its clip plays, so a small change with other names is a cut too
    const more = [...shots];
    for (const i of maybe.filter(isOther)) {
      const n = more.findIndex((s) => i / FPS - s.start > 0.8 && s.end - i / FPS > 0.8);
      if (n >= 0) more.splice(n, 1, { ...more[n], end: i / FPS }, { ...more[n], start: i / FPS, soft: true });
    }
    if (more.length > shots.length) { shots.splice(0, shots.length, ...more); ({ answer, list, names, titles } = read(shots)); }
  }
  // A name that comes long after the cut can mean that there was one more cut
  for (const { shot, at: moment, second } of late.sort((a, b) => b.shot - a.shot || b.at - a.at)) {
    const { start, end, part } = shots[shot];
    if (!second && moment - start < 1.5) continue;
    const from = Math.round(Math.max(start + MIN_SHOT, moment - 1.6) * FPS), to = Math.round(Math.min(end - MIN_SHOT, moment + 0.3) * FPS);
    let cut = maybe.filter((i) => i >= from && i <= to && isOther(i)).pop();
    if (!cut) {
      let best = second ? 0.9 : 1.4;
      for (let i = from; i <= to; i++) {
        const before = at(i / FPS - 0.4), after = at(i / FPS + 0.3);
        const change = difference(before, after), same = sameScene(before, after);
        if (change > 0.3 && same < 0.7 && change + 1 - same > best && isOther(i)) { best = change + 1 - same; cut = i; }
      }
    }
    if (!cut) {
      // No cut there: the name came a little before the next clip
      if (!second && shot > 0 && moment - start > end - moment && answer[shot] === 1) [answer[shot - 1], answer[shot]] = [1, -1];
      continue;
    }
    shots.splice(shot, 1, { start, end: cut / FPS, part }, { start: cut / FPS, end, part });
    if (shot > 0 && !second && answer[shot - 1] === -1) answer[shot - 1] = 1; // that part still belongs to the clip before
    answer.splice(shot, 0, -1);
  }

  const clips = [];
  shots.forEach((shot, i) => {
    const last = clips[clips.length - 1];
    const said = i ? answer[i - 1] : 0;
    let together = false;
    if (last && last.part === shot.part) {
      if (byGaps) together = true;
      else if (said || shot.soft) together = said === 1;
      // Without a hint from the list: does it go back to the scene before?
      else together = last.shots.slice(-2).some((s) => difference(middle(s), middle(shot)) < 0.55 || difference(at(s.end - 0.2), at(shot.start + 0.1)) < 0.55);
    }
    if (together) last.shots.push(shot);
    else clips.push({ shots: [shot], part: shot.part });
  });
  return {
    list: { names, titles, rows: list?.rows },
    clips: clips.map((c) => ({ start: c.shots[0].start, end: c.shots[c.shots.length - 1].end, shots: c.shots.map(({ start, end }) => ({ start, end })) })),
  };
}

// Clips in one video often have different heights. This takes the black bars off
// one clip, together with a title that stands on them.
function clipBox(frames, clip, box) {
  const all = ownFrames(frames, clip);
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
  const [size, { frames, grey }] = await Promise.all([probe(file), smallFrames(file, { big })]);
  if (frames.length < FPS) throw new Error("This video is too short to split.");
  // Cards cover the title too, so without them the moving part is found better
  const rough = movingBox(frames);
  const cards = frames.map((f) => isCard(f, rough));
  const filmed = frames.filter((_, i) => !cards[i]);
  const box = cards.includes(true) && filmed.length > FPS ? movingBox(filmed) : rough;
  const found = findClips(frames, box, grey, cards);
  const clips = markRepeats(frames, { ...size, box }, found.clips);
  rankClips(clips, found.list);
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
