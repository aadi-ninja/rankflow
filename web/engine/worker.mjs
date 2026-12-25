// Runs the heavy picture work in its own thread, so the website never waits for it.
import { parentPort } from "worker_threads";
import { textOn } from "./overlay.mjs";
import { ownFrames } from "./repeats.mjs";
import { splitVideo } from "./splitter.mjs";
import { SAME_CLIP, clearPictures, prepare, similarity } from "./matcher.mjs";

const TASKS = {
  // One video: where its clips are, and the clearest moments of each
  async split({ file, big }) {
    const { frames, ...video } = await splitVideo(file, { big });
    const shared = new Uint8Array(new SharedArrayBuffer(frames.length * frames[0].length));
    frames.forEach((f, i) => shared.set(f, i * f.length));
    for (const clip of video.clips) clip.pictures = clearPictures(frames, video, clip);
    return { ...video, frames: shared, frameSize: frames[0].length };
  },

  // Two videos: which clips they share. "clips" is a list of { shots }
  match({ a, b }) {
    const [left, right] = [a, b].map(prepared);
    const found = [];
    left.forEach((x, i) => right.forEach((y, j) => {
      const score = similarity(x, y);
      if (score >= SAME_CLIP) found.push({ a: i, b: j, score });
    }));
    // A clip of one video can only be one clip of the other
    found.sort((x, y) => y.score - x.score);
    const used = new Set();
    return found.filter(({ a: i, b: j }) => {
      if (used.has("a" + i) || used.has("b" + j)) return false;
      used.add("a" + i).add("b" + j);
      return true;
    });
  },
};

// The same video is compared with several others, so its prepared clips are kept
// for a moment. They are big, so only the last few stay.
const kept = new Map();
let forget;

function prepared(video) {
  const name = video.key && `${video.key} ${video.clips.map((c) => c.start).join()}`;
  let clips = kept.get(name);
  if (!clips) {
    const frames = [];
    for (let i = 0; i < video.frames.length; i += video.frameSize) frames.push(video.frames.subarray(i, i + video.frameSize));
    const own = video.clips.map((clip) => ownFrames(frames, clip));
    const text = textOn(own);
    clips = own.map((list, i) => prepare(list, video.box, video, text[i]));
  }
  if (name) {
    kept.delete(name);
    kept.set(name, clips);
    if (kept.size > 3) kept.delete(kept.keys().next().value);
    clearTimeout(forget);
    forget = setTimeout(() => kept.clear(), 5000);
  }
  return clips;
}

parentPort.on("message", async ({ id, task, input }) => {
  try {
    parentPort.postMessage({ id, result: await TASKS[task](input) });
  } catch (err) {
    parentPort.postMessage({ id, error: err.message });
  }
});
