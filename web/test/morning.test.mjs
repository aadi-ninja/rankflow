// What the morning message picks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickMorning } from "@/lib/insights";

const short = (id, title, views) => ({ id, title, views, channelId: "UCrival", channelTitle: "Rival", publishedAt: new Date(Date.now() - 864e5).toISOString(), seconds: 30, url: `https://www.youtube.com/shorts/${id}` });
const pick = (...videos) => pickMorning({ channels: [{ id: "UCrival", title: "Rival" }], uploads: { UCrival: { at: Date.now(), videos } } }).map((i) => i.topic);

test("Shorts that take off, the fastest first", () => {
  assert.deepEqual(pick(short("a", "Ranking parrots that swear", 100000), short("b", "Ranking the funniest cats Part 3", 300000)), ["Funniest cats", "Parrots that swear"]);
});

test("a title without a topic is left out", () => {
  for (const title of ["Part 2", "PART 2 😂", "pt. 3 #shorts", "Top 5", "The best!", "", "😂😂"]) assert.deepEqual(pick(short("a", title, 900000), short("b", "Ranking parrots that swear", 100000)), ["Parrots that swear"], title);
});
