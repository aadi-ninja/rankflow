// Eight moments of a clip side by side in one small picture, kept in data/strips. They are cut
// out of every clip that is downloaded, and Claude recognises the clip by them in a finished
// video, however it was cut.
import { createHash } from "crypto";
import { mkdir, readFile, readdir, rename, rm, stat } from "fs/promises";
import path from "path";
import { probe, run } from "../../../engine/splitter.mjs";
import { videoName } from "@/lib/platforms";
import { inLine } from "./lanes";
import { log } from "./log";
import { DATA } from "./store";

const FOLDER = path.join(DATA, "strips");
const MOMENTS = 8;
const KEEP_MS = 60 * 864e5; // long after the video is finished. The next download makes a new one
const SMALL = 240; // the longer side of one picture
const LONG = 45; // seconds. Shorter clips are faster to read once than to jump through eight times

const fileOf = (link) => {
  const video = videoName(link);
  const name = video && !video.startsWith("Reddit") ? video : link; // one post there can have several videos
  return path.join(FOLDER, `${createHash("sha256").update(name).digest("hex").slice(0, 40)}.jpg`);
};

const making = (globalThis.rankflowStrips ??= new Map()); // file -> a promise

export async function readStrip(link) {
  await making.get(fileOf(link));
  return readFile(fileOf(link)).catch(() => null);
}

/** Resolves when the strip is there, or when it could not be made. The download does not depend on it. */
export function makeStrip(video, link) {
  const file = fileOf(link);
  const work = new Promise((resolve) => inLine("strips", () => cut(video, file).catch((err) => log("Pictures", `no small pictures of ${link}: ${err.message}`, "warn")).then(resolve)));
  making.set(file, work);
  return work.finally(() => { if (making.get(file) === work) making.delete(file); });
}

async function cut(video, file) {
  const { width, height, duration } = await probe(video);
  const small = `scale=${width > height ? `${SMALL}:-2` : `-2:${SMALL}`},setsar=1`;
  const step = duration / MOMENTS; // every picture is from the middle of its part of the clip
  const each = Array.from({ length: MOMENTS }, (_, i) => i);
  const ways = duration < LONG
    ? ["-i", video, "-an", "-vf", `select='gte(t,(selected_n+0.5)*${step.toFixed(4)})',${small},tile=${MOMENTS}x1`]
    : [
      ...each.flatMap((i) => ["-ss", ((i + 0.5) * step).toFixed(2), "-i", video]),
      "-filter_complex", `${each.map((i) => `[${i}:v]${small}[p${i}];`).join("")}${each.map((i) => `[p${i}]`).join("")}hstack=${MOMENTS}`,
    ];
  const draft = file.replace(/jpg$/, `${process.hrtime.bigint()}.jpg`);
  await mkdir(FOLDER, { recursive: true });
  await run("ffmpeg", ["-v", "error", "-y", ...ways, "-frames:v", "1", "-q:v", "4", draft], { timeoutMs: 30000 });
  await rename(draft, file);
}

export async function removeOldStrips() {
  for (const name of await readdir(FOLDER).catch(() => [])) {
    const file = path.join(FOLDER, name);
    const { mtimeMs } = await stat(file).catch(() => ({}));
    if (Date.now() - mtimeMs > KEEP_MS) await rm(file, { force: true });
  }
}
