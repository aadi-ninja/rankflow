// Finds what stands on the picture in a ranking video: the title, the list and
// the name of the channel. Two videos often have their lists in the same place,
// so without this a dark clip looks like any other dark clip, and a large list
// hides that two clips are the same.

import { W, H } from "./splitter.mjs";

const EDGE = 14; // this much lighter or darker than the point beside it
const SAME = 22;
const MOST = 0.45; // when more than this seems to be text, the clips only have the same background

function look(frame) {
  const light = new Float32Array(W * H);
  for (let p = 0; p < light.length; p++) light[p] = 0.3 * frame[p * 3] + 0.59 * frame[p * 3 + 1] + 0.11 * frame[p * 3 + 2];
  const edge = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x;
    if (Math.max(...[-1, 1, -W, W].map((d) => Math.abs(light[p] - light[p + d]))) > EDGE) edge[p] = 1;
  }
  return { light, edge };
}

/**
 * For every clip of one video the points that are text, as a list of 0 and 1, or null.
 * Text has the same edges in the same place in another clip, and a filmed picture does not.
 * "clips" are the frames of each clip.
 */
export function textOn(clips) {
  const looks = clips.map((frames) => [0.55, 0.75, 0.92].map((t) => look(frames[Math.floor(t * (frames.length - 1))])));
  return looks.map((mine, c) => {
    const found = new Uint8Array(W * H);
    looks.forEach((other, o) => {
      if (o === c) return;
      for (let p = 0; p < found.length; p++) {
        if (found[p] || !mine[0].edge[p]) continue;
        let same = 0;
        for (const a of mine) for (const b of other) if (a.edge[p] && b.edge[p] && Math.abs(a.light[p] - b.light[p]) < SAME) same++;
        if (same >= 7) found[p] = 1;
      }
    });
    // A single point is luck. Around the others a little more belongs to the letter
    const text = new Uint8Array(W * H);
    const around = Array.from({ length: 25 }, (_, i) => (Math.floor(i / 5) - 2) * W + (i % 5) - 2);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const p = y * W + x;
      if (found[p] && around.reduce((n, d) => n + found[p + d], 0) >= 5) for (const d of around) text[p + d] = 1;
    }
    return text.reduce((n, v) => n + v, 0) > text.length * MOST ? null : text;
  });
}
