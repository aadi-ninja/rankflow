// Small pictures of a clip, for the sheet that Claude gets.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { makeStrip, readStrip } from "@/lib/server/strips";
import { probe, run } from "../engine/splitter.mjs";

const at = (name) => path.join(process.env.RANKFLOW_DATA, name);
const works = await run("ffmpeg", ["-version"]).then(() => true, () => false);

/** A video that is black in its first half and white in its second */
const video = async (name, size, seconds) => {
  await run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=black:s=${size}:d=${seconds / 2}:r=10`, "-f", "lavfi", "-i", `color=white:s=${size}:d=${seconds / 2}:r=10`, "-filter_complex", "[0][1]concat=n=2", "-pix_fmt", "yuv420p", at(name)]);
  return at(name);
};

/** How bright each of the eight pictures is, from 0 to 9 */
async function brightness(file) {
  const grey = await run("ffmpeg", ["-v", "error", "-i", file, "-vf", "scale=8:1:flags=area", "-pix_fmt", "gray", "-f", "rawvideo", "-"]);
  return [...grey].map((v) => Math.round((v / 255) * 9)).join("");
}

for (const [name, size, seconds, wide, high] of [["upright", "180x320", 4, 8 * 136, 240], ["wide", "320x180", 4, 8 * 240, 136], ["long", "90x160", 60, 8 * 136, 240]]) {
  test(`eight moments of a clip that is ${name}`, { skip: !works && "ffmpeg is not installed" }, async () => {
    const link = `https://www.tiktok.com/@goat/video/${seconds}${wide}`;
    assert.equal(await readStrip(link), null);
    makeStrip(await video(`${name}.mp4`, size, seconds), link);
    const strip = await readStrip(`${link}?from=another`); // waits until it is ready
    assert.ok(strip?.length > 500);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(at(`${name}.jpg`), strip);
    const { width, height } = await probe(at(`${name}.jpg`));
    assert.deepEqual([width, height], [wide, high]);
    assert.equal(await brightness(at(`${name}.jpg`)), "00009999");
  });
}

test("two videos in one post on Reddit stay apart", { skip: !works && "ffmpeg is not installed" }, async () => {
  const post = "https://www.reddit.com/r/goats/comments/1abcde/two_goats/#v.redd.it/";
  await makeStrip(await video("post.mp4", "180x320", 2), `${post}first`);
  assert.ok(await readStrip(`${post}first`));
  assert.equal(await readStrip(`${post}second`), null);
});

test("a file that is no video does not stop anything", async () => {
  const link = "https://www.tiktok.com/@goat/video/9";
  await makeStrip(at("missing.mp4"), link);
  assert.equal(await readStrip(link), null);
  assert.ok(!existsSync(at("missing.jpg")));
});
