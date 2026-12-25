// After YouTube said no, it is left alone, and then asked by one video first.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { askYouTube, youtubeRests } from "@/lib/server/ytdlp";

const no = () => Promise.reject(Object.assign(new Error("private"), { tooMany: true }));
const minutes = () => Math.round((youtubeRests() - Date.now()) / 60000);

test("rests longer after every refusal, and one video asks first", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1e12 });
  let asked = 0;
  const work = (how) => () => { asked++; return how(); };

  const first = await Promise.allSettled([1, 2, 3].map(() => askYouTube(work(no))));
  assert.ok(first.every((r) => r.reason.refused && r.reason.until === youtubeRests()));
  assert.equal(asked, 3);
  assert.equal(minutes(), 10); // three refusals in one moment are one

  await assert.rejects(askYouTube(work(no)), { refused: true });
  assert.equal(asked, 3); // nobody was asked

  mock.timers.tick(11 * 60000);
  await Promise.allSettled([1, 2, 3, 4].map(() => askYouTube(work(no))));
  assert.equal(asked, 4); // only one
  assert.equal(minutes(), 20);

  mock.timers.tick(21 * 60000);
  assert.deepEqual(await Promise.all([1, 2, 3].map((n) => askYouTube(work(async () => n)))), [1, 2, 3]);
  await Promise.allSettled([askYouTube(work(no))]);
  assert.equal(minutes(), 10); // it worked in between, so this counts from the start
  mock.timers.reset();
});

test("other problems do not make it rest", async () => {
  mock.timers.enable({ apis: ["Date"], now: 2e12 });
  await assert.rejects(askYouTube(() => Promise.reject(new Error("This video is no longer available."))), /no longer/);
  assert.equal(youtubeRests(), 0);
  mock.timers.reset();
});
