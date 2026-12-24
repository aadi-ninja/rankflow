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
 */
export function prepare(frames, box, { width, height }) {
  const stretch = (width / W) / (height / H);
  const views = new Array(frames.length);
  // Made when first needed, because most frames are never looked at
  return new Proxy(views, {
    get(list, key) {
      const i = typeof key === "string" ? Number(key) : NaN;
      if (!Number.isInteger(i)) return list[key];
      if (i < 0 || i >= frames.length) return undefined;
      return (list[i] ??= makeView(frames[i], box, stretch));
    },
  });
}

function makeView(frame, box, stretch) {
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  const light = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = ((box.top + y) * W + box.left + x) * 3;
    light[y * w + x] = 0.3 * frame[p] + 0.59 * frame[p + 1] + 0.11 * frame[p + 2];
  }
  const view = { light: detail(light, w, h), w, h, wide: w * stretch, stretch };
  const side = Math.min(view.wide, h) * PATCH;
  view.patch = sample(view, (view.wide - side) / 2, (h - side) / 2, side);
  return view;
}

// Takes away soft shading, which looks alike in many pictures, and keeps the detail
function detail(light, w, h) {
  const r = Math.max(3, Math.round(Math.min(w, h) * 0.09));
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += light[y * w + x];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const total = sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0];
      out[y * w + x] = light[y * w + x] - total / ((y1 - y0) * (x1 - x0));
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

/**
 * 0 to 1: how sure it is that two clips show the same moment.
 * Each clip is a list of all its frames, made by prepare().
 *
 * One frame can fit another by luck. So the best places are checked again with
 * a bigger part of the picture, and with the frames before and after it: in the
 * same clip everything keeps fitting in the same place.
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
  let best = 0;
  for (const hit of found.slice(0, 40)) {
    if (hit.score < 0.3) break;
    best = Math.max(best, confirm(hit));
    if (best > 0.8) break;
  }
  return best;
}

function confirm({ from, to, i, j, left, top, side, mirror }) {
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
  const scores = [];
  for (let d = -0.8 * SECOND; d <= 0.8 * SECOND; d += 2) {
    const x = from[i + d];
    const y = to[j + shift + d];
    if (x && y) scores.push(overlap(x, y, place, own));
  }
  return scores.length < 3 ? 0 : scores.reduce((s, v) => s + v, 0) / scores.length;
}

// How well the shared part of two frames fits, from -1 to 1
function overlap(a, b, { scale, x, y, mirror }, own) {
  const CELLS = 28;
  // The patch starts at (px, py) in a. A point of a lands in b at x + (point - px) * scale
  const px = (a.wide - own) / 2;
  const py = (a.h - own) / 2;
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  for (let r = 0; r < CELLS; r++) {
    const ay = ((r + 0.5) * a.h) / CELLS;
    const by = y + (ay - py) * scale;
    if (by < 0 || by >= b.h) continue;
    for (let c = 0; c < CELLS; c++) {
      const ax = ((c + 0.5) * a.wide) / CELLS;
      const across = mirror ? own - (ax - px) : ax - px;
      const bx = x + across * scale;
      if (bx < 0 || bx >= b.wide) continue;
      const va = a.light[(ay | 0) * a.w + ((ax / a.stretch) | 0)];
      const vb = b.light[(by | 0) * b.w + ((bx / b.stretch) | 0)];
      sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; n++;
    }
  }
  if (n < CELLS * CELLS * 0.2) return 0;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  if (va / n < 9 || vb / n < 9) return 0; // plain picture
  return (sab - (sa * sb) / n) / Math.sqrt(va * vb);
}

export const SAME_CLIP = 0.42;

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
