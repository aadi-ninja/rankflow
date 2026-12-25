// RankFlow asks the sites about the clips of a topic, gently and only once.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { detailsFor, remember } from "@/lib/server/details";
import { videoName } from "@/lib/platforms";

const TIKTOK = (id) => `https://www.tiktok.com/@goat/video/${id}`;
const REEL = (id) => `https://www.instagram.com/reel/${id}/`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let asked, answer;
globalThis.fetch = async (url) => {
  const link = decodeURIComponent(String(url));
  asked.push(link.includes("comment/list") ? `comments ${link.match(/video\/(\w+)/)[1]}` : link.match(/(?:video|p)\/(\w+)/)?.[1] || link);
  return answer(link);
};
const tells = (views) => ({ data: { play_count: views, digg_count: views / 10, comment_count: 30, share_count: 4, duration: 12, title: "He took the hat #goat", author: { unique_id: "goat" } } });
beforeEach(() => { asked = []; answer = (link) => (link.includes("comment/list") ? json({ data: { comments: [{ text: "that goat is a thief", digg_count: 900 }] } }) : json(tells(5000))); });

/** Asks like the page does, until nothing more comes */
async function askAll(links, key) {
  const waited = [];
  for (let i = 0; i < 100; i++) {
    const { known, waiting, wait } = await detailsFor(links, key);
    waited.push(waiting);
    if (!wait) return { known, waited };
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("still waiting");
}

test("numbers come first, then the comments, both in the order of the page", async () => {
  const { known, waited } = await askAll([TIKTOK(101), TIKTOK(102)]);
  assert.deepEqual(asked, ["101", "102", "comments 101", "comments 102"]);
  assert.equal(waited[0], 2);
  assert.equal(waited.at(-1), 0);
  const { at, ...goat } = known["TikTok 101"];
  assert.ok(Date.now() - at < 20000);
  assert.deepEqual(goat, { views: 5000, likes: 500, comments: 30, shares: 4, seconds: 12, text: "He took the hat #goat", by: "@goat", said: [{ text: "that goat is a thief", likes: 900 }], story: [] });
  asked = [];
  assert.equal((await detailsFor([TIKTOK(101), TIKTOK(102)])).wait, 0);
  assert.deepEqual(asked, [], "nobody is asked twice");
});

test("Instagram only tells the text, so nobody waits for its numbers", async () => {
  answer = () => json({ title: "Queen of drama", author_name: "goat.daily" });
  const first = await detailsFor([REEL("Aa1")]);
  assert.equal(first.waiting, 0);
  assert.ok(first.wait > 0);
  const { known } = await askAll([REEL("Aa1")]);
  assert.equal(known["Instagram Aa1"].text, "Queen of drama");
  assert.equal(known["Instagram Aa1"].by, "@goat.daily");
});

test("what a download tells is kept, but numbers that are still fresh stay", async () => {
  await remember(REEL("Bb2"), { likes: 700, comments: 8, text: "Jump" });
  const known = await remember(REEL("Bb2"), { likes: 900, comments: 9, seconds: 7 });
  assert.deepEqual([known.likes, known.comments, known.seconds, known.text], [700, 8, 7, "Jump"]);
  assert.deepEqual(asked, []);
});

test("a download answers the question that is still in line", async () => {
  const { waiting } = await detailsFor([TIKTOK(201)]);
  assert.equal(waiting, 1);
  await remember(TIKTOK(201), { views: 80, likes: 7, comments: 0 });
  const { known, wait } = await detailsFor([TIKTOK(201)]);
  assert.equal(wait, 0, "no comments to ask for either");
  assert.equal(known["TikTok 201"].views, 80);
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual(asked, []);
});

test("a video that is gone is not asked for again, until a download works", async () => {
  answer = () => json({ code: -1, msg: "Url parsing is failed! Please check url." });
  const { known } = await askAll([TIKTOK(301)]);
  assert.equal(known["TikTok 301"].gone, true);
  assert.deepEqual(asked, ["301"]);
  assert.equal((await remember(TIKTOK(301), { views: 5, comments: 0 })).gone, undefined);
});

test("links that do not say which video they mean are left out", async () => {
  assert.equal(videoName("https://vm.tiktok.com/ZM1/"), null);
  assert.deepEqual(await detailsFor(["https://vm.tiktok.com/ZM1/", "nonsense", "https://www.reddit.com/r/goats/comments/1ab/"]), { known: {}, waiting: 0, wait: 0 });
  assert.equal((await detailsFor(["https://www.youtube.com/shorts/abc"])).wait, 0, "YouTube needs a key");
  assert.deepEqual(asked, []);
});

test("a site that refuses is left alone", async () => {
  answer = () => new Response("no", { status: 429 });
  await askAll([REEL("Cc3"), REEL("Dd4"), REEL("Ee5")]);
  assert.equal(asked.length, 1);
  assert.equal((await detailsFor([REEL("Ff6")])).wait, 0);
});
