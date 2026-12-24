// Some videos play the same short scene after every clip, like a reaction or a
// moment from a film. It belongs to no clip, so it must not make two clips look
// the same. And where it stands says where a clip ends.

import { SAME_CLIP, prepare, similarity } from "./matcher.mjs";
import { W } from "./splitter.mjs";

const SECOND = 10; // frames per second
const OFTEN = 3; // twice is also what a preview of a later clip looks like

const framesIn = (frames, { start, end }) => frames.slice(Math.round(start * SECOND) + 1, Math.max(Math.round(start * SECOND) + 4, Math.round(end * SECOND) - 1));

/** The shots that belong to this clip only. */
export const ownShots = ({ shots }) => { const own = shots.filter((s) => !s.repeat); return own.length ? own : shots; };
export const ownFrames = (frames, clip) => ownShots(clip).flatMap((shot) => framesIn(frames, shot));

// Which colours a shot has, without its black bars. Shots with other colours need no closer look.
function coloursOf(frames, box) {
  const looks = [0.2, 0.5, 0.8].map((t) => frames[Math.floor(t * (frames.length - 1))]);
  return looks.map((f) => {
    const count = new Float32Array(64);
    let all = 1;
    for (let y = box.top; y < box.bottom; y += 2) for (let x = box.left; x < box.right; x += 2) {
      const p = (y * W + x) * 3;
      if (Math.max(f[p], f[p + 1], f[p + 2]) < 28) continue;
      count[(f[p] >> 6) * 16 + (f[p + 1] >> 6) * 4 + (f[p + 2] >> 6)]++;
      all++;
    }
    return count.map((n) => n / all);
  });
}
const mayBeSame = (a, b) => a.some((x) => b.some((y) => x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) < 0.6));

/** Marks the shots that come back in the same video, and cuts the clips where they end. */
export function markRepeats(frames, video, clips) {
  const shots = clips.flatMap((clip, i) => clip.shots.map((shot, n) => ({ shot, clip: i, last: n === clip.shots.length - 1 })));
  if (shots.length < OFTEN * 2) return clips;
  const views = shots.map(({ shot }) => prepare(framesIn(frames, shot), video.box, video));
  const colours = shots.map(({ shot }) => coloursOf(framesIn(frames, shot), video.box));
  const alike = shots.map(() => new Set());
  for (let a = 0; a < shots.length; a++) for (let b = a + 1; b < shots.length; b++) {
    if (shots[a].clip !== shots[b].clip && mayBeSame(colours[a], colours[b]) && similarity(views[a], views[b]) >= SAME_CLIP) { alike[a].add(b); alike[b].add(a); }
  }

  const repeats = new Set();
  const seen = new Set();
  for (let first = 0; first < shots.length; first++) {
    if (seen.has(first)) continue;
    const group = [first];
    for (const a of group) for (const b of alike[a]) if (!group.includes(b)) group.push(b);
    group.forEach((n) => seen.add(n));
    // Clips from the same room look alike too. Then nothing else is in them
    const beside = group.filter((n) => shots.some((s, i) => s.clip === shots[n].clip && !group.includes(i)));
    if (group.length >= OFTEN && beside.length > group.length / 2) group.forEach((n) => repeats.add(n));
  }
  if (!repeats.size) return clips;
  shots.forEach(({ shot }, n) => { if (repeats.has(n)) shot.repeat = true; });

  // Does it stand at the end of the clips? Then it always does
  const ends = [...repeats].filter((n) => shots[n].last).length > repeats.size * 0.6;
  if (!ends) return clips;
  const again = [];
  for (const { shot } of shots) {
    const before = again[again.length - 1];
    const ended = before?.shots[before.shots.length - 1].repeat;
    if (before && (shot.repeat ? true : !ended && clips.some((c) => c.shots.includes(shot) && c.shots.includes(before.shots[before.shots.length - 1])))) before.shots.push(shot);
    else again.push({ shots: [shot] });
  }
  return again.map(({ shots: list }) => ({ start: list[0].start, end: list[list.length - 1].end, shots: list }));
}
