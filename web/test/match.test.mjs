// The same clip in two ranking videos is found, whatever text stands on it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SAME_CLIP, prepare, similarity } from "../engine/matcher.mjs";
import { textOn } from "../engine/overlay.mjs";
import { H, W } from "../engine/splitter.mjs";

const box = { left: 0, right: W, top: 20, bottom: 140 }, size = { width: 1080, height: 1920 };

/** A camera that moves over a landscape of soft hills. Every seed is another landscape. */
function film(seed, bright = 1) {
  const waves = Array.from({ length: 14 }, (_, i) => [1, 2, 3, 4].map((k) => (Math.sin(seed * 91.7 + i * 12.9 + k * 78.2) * 43758.5) % 1));
  return Array.from({ length: 30 }, (_, t) => {
    const frame = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (const [a, b, c, d] of waves) v += Math.sin((x + t * 1.5) * a * 0.5 + y * b * 0.5 + c * 6) * (0.5 + Math.abs(d));
      const p = (y * W + x) * 3;
      frame[p] = frame[p + 1] = frame[p + 2] = Math.max(0, Math.min(255, 110 + v * 14)) * bright;
    }
    return frame;
  });
}

/** A title, and a list with long names on the left, as a pattern of white bars. */
const withList = (frames, wide, from) => frames.map((f) => {
  const frame = Buffer.from(f);
  for (let row = 0; row < 6; row++) for (let y = 0; y < 7; y++) for (let x = 0; x < wide; x++) {
    if ((x * 7 + row * 3) % 5 < 3 && y % 6) frame.fill(250, ((from + row * 14 + y) * W + 4 + x) * 3, ((from + row * 14 + y) * W + 4 + x) * 3 + 3);
  }
  return frame;
});

function views(clips) {
  const text = textOn(clips);
  return clips.map((c, i) => prepare(c, box, size, text[i]));
}

test("the text on the picture is found, and the picture is not", () => {
  const [first] = textOn([1, 2, 3].map((n) => withList(film(n), 50, 40)));
  const share = (x0, x1, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += first[y * W + x]; return n / ((x1 - x0) * (y1 - y0)); };
  assert.ok(share(6, 52, 42, 46) > 0.8, "the list");
  assert.ok(share(60, 88, 30, 130) < 0.05, "beside it");
  const wall = [Buffer.from(Array.from({ length: W * H * 3 }, (_, i) => ((Math.floor(i / 3) % W >> 2) + (Math.floor(i / 3 / W) >> 2)) % 2 * 200))];
  assert.ok(textOn([wall, wall, wall]).every((text) => text === null), "the same background is no text");
});

test("other lists hide no repeat, and the same list makes none", () => {
  const one = views([1, 2, 3].map((n) => withList(film(n), 60, 40)));
  const two = views([1, 4, 5].map((n) => withList(film(n), 40, 52)));
  assert.ok(similarity(one[0], two[0]) > SAME_CLIP + 0.1);
  const three = views([6, 7, 8].map((n) => withList(film(n, 0.15), 60, 40)));
  const four = views([9, 10, 11].map((n) => withList(film(n, 0.15), 60, 40)));
  for (const a of three) for (const b of four) assert.ok(similarity(a, b) < SAME_CLIP);
});
