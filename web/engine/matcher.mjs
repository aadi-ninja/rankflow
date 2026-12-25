// Tells whether two videos show the same moment, even when one of them is
// zoomed, cropped, mirrored, compressed or has text on it.
//
// A square from the middle of one frame is laid over the other frame at many
// places and sizes. If it fits well somewhere, both show the same picture.

import { ownShots } from "./repeats.mjs";
import { W, H } from "./splitter.mjs";

const GRID = 12;
const N = GRID * GRID;
const SIZES = [0.42, 0.5, 0.6, 0.71, 0.84, 1];
const PATCH = 0.6; // of the shorter side of the picture

/**
 * Frames ready to compare. "stretch" is how much wider than tall a pixel of the
 * small frame really is, because small frames always have the shape of a Short.
 * "text" are the points that stand on the picture, see overlay.mjs. They are left out.
 */
export function prepare(frames, box, { width, height }, text = null) {
  const stretch = (width / W) / (height / H);
  const views = new Array(frames.length);
  // Made when first needed, because most frames are never looked at
  return new Proxy(views, {
    get(list, key) {
      const i = typeof key === "string" ? Number(key) : NaN;
      if (!Number.isInteger(i)) return list[key];
      if (i < 0 || i >= frames.length) return undefined;
      return (list[i] ??= makeView(frames[i], box, stretch, text));
    },
  });
}

function makeView(frame, box, stretch, text) {
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  const light = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = ((box.top + y) * W + box.left + x) * 3;
    light[y * w + x] = 0.3 * frame[p] + 0.59 * frame[p + 1] + 0.11 * frame[p + 2];
  }
  let off = null;
  if (text) {
    off = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) off[y * w + x] = text[(box.top + y) * W + box.left + x];
  }
  const view = { light: detail(light, w, h, off, Math.max(3, Math.round(Math.min(w, h) * 0.09))), plain: light, fine: null, grids: {}, off, w, h, wide: w * stretch, stretch, patch: null, squares: null };
  const side = Math.min(view.wide, h) * PATCH;
  view.patch = sample(view, (view.wide - side) / 2, (h - side) / 2, side);
  return view;
}

// Takes away soft shading, which looks alike in many pictures, and keeps what is smaller than r
function detail(light, w, h, off, r) {
  const sums = new Float64Array((w + 1) * (h + 1)), many = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0, n = 0;
    for (let x = 0; x < w; x++) {
      if (!off?.[y * w + x]) { row += light[y * w + x]; n++; }
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
      many[(y + 1) * (w + 1) + x + 1] = many[y * (w + 1) + x + 1] + n;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      if (off?.[y * w + x]) continue;
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const at = (list) => list[y1 * (w + 1) + x1] - list[y0 * (w + 1) + x1] - list[y1 * (w + 1) + x0] + list[y0 * (w + 1) + x0];
      out[y * w + x] = light[y * w + x] - at(sums) / at(many);
    }
  }
  return out;
}

// A square of the picture as 12 x 12 values with average 0 and length 1
function sample({ light, w, h, stretch }, left, top, side, minimum = 4) {
  const out = new Float32Array(N);
  const cell = side / GRID;
  let sum = 0;
  for (let y = 0; y < GRID; y++) {
    const fy = Math.min(h - 1, (top + (y + 0.5) * cell) | 0);
    for (let x = 0; x < GRID; x++) {
      const fx = Math.min(w - 1, ((left + (x + 0.5) * cell) / stretch) | 0);
      sum += out[y * GRID + x] = light[fy * w + fx];
    }
  }
  const mean = sum / N;
  let length = 0;
  for (let i = 0; i < N; i++) { out[i] -= mean; length += out[i] * out[i]; }
  length = Math.sqrt(length);
  if (length / GRID < minimum) return null; // nearly one colour fits everywhere, so it says nothing
  for (let i = 0; i < N; i++) out[i] /= length;
  return out;
}

// Every square of a frame at a rough distance, made once and used for all comparisons
function squares(view) {
  if (view.squares) return view.squares;
  const short = Math.min(view.wide, view.h);
  const found = [];
  for (const size of SIZES) {
    const side = short * size;
    const step = (side / GRID) * 2;
    for (let top = 0; top <= view.h - side + 0.01; top += step) {
      for (let left = 0; left <= view.wide - side + 0.01; left += step) {
        const values = sample(view, left, top, side);
        if (values) found.push({ values, left, top, side });
      }
    }
  }
  return (view.squares = found);
}

function bestFit(patch, view) {
  let best = { score: 0 };
  for (const { values, left, top, side } of squares(view)) {
    let same = 0;
    let mirrored = 0;
    for (let y = 0; y < N; y += GRID) for (let x = 0; x < GRID; x++) {
      same += patch[y + x] * values[y + x];
      mirrored += patch[y + x] * values[y + GRID - 1 - x];
    }
    if (same > best.score) best = { score: same, left, top, side, mirror: false };
    if (mirrored > best.score) best = { score: mirrored, left, top, side, mirror: true };
  }
  return best;
}

const spread = (list, count) => Array.from({ length: Math.min(count, list.length) }, (_, i) => Math.floor(((i + 0.5) * list.length) / Math.min(count, list.length)));

const SECOND = 10; // frames per second
const CLOSER = 5; // so many places are looked at closely
const SURE = 0.8;
const MAYBE = 0.42; // below this nobody looks at the small details
const MIRRORED = 0.12; // a mirrored picture fits by luck more often, so it has to fit better

/**
 * 0 to 1: how sure it is that two clips show the same moment.
 * Each clip is a list of all its frames, made by prepare().
 *
 * One frame can fit another by luck. So the best places are checked again with
 * a bigger part of the picture, and with the frames before and after it: in the
 * same clip everything keeps fitting in the same place. Blurry pictures still do
 * that by luck sometimes, so in the end the small details have to agree too.
 */
export function similarity(a, b) {
  if (a.length < 3 || b.length < 3) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const found = [];
  for (const i of spread(short, 4)) {
    for (const j of spread(long, Math.min(20, Math.ceil(long.length / 3)))) {
      if (short[i].patch) found.push({ ...bestFit(short[i].patch, long[j]), i, j, from: short, to: long });
      if (long[j].patch) found.push({ ...bestFit(long[j].patch, short[i]), i: j, j: i, from: long, to: short });
    }
  }
  found.sort((x, y) => y.score - x.score);
  const good = [];
  for (const hit of found.slice(0, 40)) {
    if (hit.score < 0.3) break;
    const place = findPlace(hit);
    if (place.score > SURE) {
      const sure = confirm(place).score;
      if (sure > SURE) return sure;
    }
    good.push(place);
  }
  good.sort((x, y) => y.score - x.score);
  let best = { score: 0 };
  for (const place of good.slice(0, CLOSER)) {
    const now = confirm(place);
    if (now.score > best.score) best = now;
  }
  if (best.score > SURE) return best.score;
  return best.score < MAYBE ? 0 : inDetail(best);
}

function findPlace({ from, to, i, j, left, top, side, mirror }) {
  const a = from[i];
  // Where the pictures lie on top of each other
  const own = Math.min(a.wide, a.h) * PATCH;
  let place = { scale: side / own, x: left, y: top, mirror };
  let shift = 0;
  let score = overlap(a, to[j], place, own);
  for (let round = 0, step = 1; round < 7; round++) {
    let better = null;
    for (const [dx, dy, grow, dt] of [[1, 0, 1, 0], [-1, 0, 1, 0], [0, 1, 1, 0], [0, -1, 1, 0], [0, 0, 1.03, 0], [0, 0, 0.97, 0], [0, 0, 1, 1], [0, 0, 1, -1]]) {
      const view = to[j + shift + dt];
      if (!view) continue;
      const scale = place.scale * (1 + (grow - 1) * step);
      const middle = (own * (place.scale - scale)) / 2;
      const next = { ...place, scale, x: place.x + dx * step + middle, y: place.y + dy * step + middle };
      const value = overlap(a, view, next, own);
      if (value > score) { score = value; better = { place: next, shift: shift + dt }; }
    }
    if (better) ({ place, shift } = better);
    else if (step > 0.5) step = 0.5;
    else break;
  }
  return { from, to, i, j, shift, place, own, mirror, score };
}

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// The frames before and after it. Two copies are up to a tenth of a second apart, and a fast
// camera moves far in that time, so every frame may lie a little beside its place.
function confirm({ from, to, i, j, shift, place, own, mirror }) {
  const pairs = [];
  for (let d = -0.8 * SECOND; d <= 0.8 * SECOND; d += 2) {
    const a = from[i + d];
    let best = null;
    for (const dt of a ? [0, -1, 1] : []) {
      const b = to[j + shift + d + dt];
      if (!b) continue;
      let now = { a, b, place, score: overlap(a, b, place, own) };
      for (let steps = 0; steps < 4; steps++) {
        let next = null;
        for (const [dx, dy] of AROUND) {
          const beside = { ...place, x: now.place.x + dx, y: now.place.y + dy };
          const score = overlap(a, b, beside, own);
          if (score > now.score + 0.01) { next = { a, b, place: beside, score }; break; }
        }
        if (!next) break;
        now = next;
      }
      if (!best || now.score > best.score) best = now;
    }
    if (best) pairs.push(best);
  }
  if (pairs.length < 4) return { score: 0 };
  return { pairs, own, score: average(pairs.map((p) => p.score)) - (mirror ? MIRRORED : 0) };
}

const average = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;

// The same frames once more with all their points, half for the picture and half for its small details
function inDetail({ pairs, own }) {
  return average(pairs.map(({ a, b, place }) => {
    let best = 0;
    for (const grow of [0.98, 1, 1.02]) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      const middle = (own * place.scale * (1 - grow)) / 2;
      const p = { ...place, scale: place.scale * grow, x: place.x + dx + middle, y: place.y + dy + middle };
      best = Math.max(best, (overlap(a, b, p, own, "light", 64) + overlap(a, b, p, own, "fine", 64)) / 2);
    }
    return best;
  }));
}

// The points of a frame that are looked at, always the same ones, so they are read only once
function gridOf(view, kind, cells) {
  const name = kind + cells;
  if (view.grids[name]) return view.grids[name];
  const light = lightOf(view, kind);
  const values = new Float32Array(cells * cells).fill(NaN); // text stays "not a number"
  for (let r = 0; r < cells; r++) for (let c = 0; c < cells; c++) {
    const p = (((r + 0.5) * view.h) / cells | 0) * view.w + (((c + 0.5) * view.w) / cells | 0);
    if (!view.off?.[p]) values[r * cells + c] = light[p];
  }
  return (view.grids[name] = values);
}

// "fine" are only the small details. They are made when first needed, for doubtful pairs
const lightOf = (view, kind) => (kind === "light" ? view.light : (view.fine ??= detail(view.plain, view.w, view.h, view.off, 4)));

const columns = new Int32Array(64);

// How well the shared part of two frames fits, from -1 to 1
function overlap(a, b, { scale, x, y, mirror }, own, kind = "light", cells = 28) {
  const grid = gridOf(a, kind, cells);
  const light = lightOf(b, kind);
  const { off, w, h } = b;
  // The patch starts at (px, py) in a. A point of a lands in b at x + (point - px) * scale
  const px = (a.wide - own) / 2;
  const py = (a.h - own) / 2;
  for (let c = 0; c < cells; c++) {
    const across = ((c + 0.5) * a.wide) / cells - px;
    const bx = x + (mirror ? own - across : across) * scale;
    columns[c] = bx < 0 || bx >= b.wide ? -1 : (bx / b.stretch) | 0;
  }
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  for (let r = 0; r < cells; r++) {
    const by = y + (((r + 0.5) * a.h) / cells - py) * scale;
    if (by < 0 || by >= h) continue;
    const row = (by | 0) * w;
    for (let c = 0; c < cells; c++) {
      if (columns[c] < 0) continue;
      const va = grid[r * cells + c];
      if (va !== va || (off !== null && off[row + columns[c]] === 1)) continue;
      const vb = light[row + columns[c]];
      sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; n++;
    }
  }
  if (n < cells * cells * 0.2) return 0;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  const plain = kind === "light" ? 9 : 0.5; // of nearly one colour
  if (va / n < plain || vb / n < plain) return 0;
  return (sab - (sa * sb) / n) / Math.sqrt(va * vb);
}

export const SAME_CLIP = 0.45;

/** Up to four sharp moments of a clip, in seconds, spread over its camera shots. */
export function clearPictures(frames, video, clip) {
  // One of each camera shot, the longest first. A clip with few shots gives more of its longest one.
  const shots = [...ownShots(clip)].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, 4);
  const parts = shots.length > 2 ? shots : [...thirds(shots[0]), ...shots.slice(1)];
  return parts.map(({ start, end }) => {
    const from = Math.round(start * SECOND) + 1;
    const views = prepare(frames.slice(from, Math.max(from + 1, Math.round(end * SECOND) - 1)), video.box, video);
    let best = { i: 0, sharp: -1 };
    for (let i = 0; i < views.length; i += 2) {
      const { light } = views[i];
      let sharp = 0;
      for (let p = 0; p < light.length; p += 3) sharp += Math.abs(light[p]);
      if (sharp > best.sharp) best = { i, sharp };
    }
    return Number(((from + best.i) / SECOND).toFixed(2));
  });
}

// The middle one first: it is the furthest from the cuts
function thirds({ start, end }) {
  if (end - start < 1.4) return [{ start, end }];
  const step = (end - start) / 3;
  return [1, 0, 2].map((n) => ({ start: start + n * step, end: start + (n + 1) * step }));
}
