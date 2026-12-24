// Which clip does a comment mean? The comments are like the ones under real ranking videos.
import assert from "node:assert/strict";
import { test } from "node:test";
import { judge, readComment } from "@/lib/opinions";
import { rankClips } from "../engine/ranks.mjs";

// Five clips, shown in the order 2, 5, 4, 3, 1
const cuts = [2, 5, 4, 3, 1].map((rank, i) => ({ start: i * 10, end: i * 10 + 10, rank, card: `c${rank}`, ids: [`v:${i}`] }));
const video = (texts, more = {}) => ({ key: "v", title: "Ranking what sound does a dinosaur make", cuts, version: Math.random(), comments: texts.map((t, i) => ({ id: String(i), text: t, likes: 0, says: readComment(t), ...more })) });
const about = (text) => judge([video([text])]).clips.map((c) => c.card).sort().join();

test("numbers mean the number on the list", () => {
  for (const text of ["number 3 is so cute", "Number three was yoshi", "#3 is cute", "no.3 😂", "3 was soooo cuteee", "the 3 one", "Bro 3 is wild", "3: SOCUTE", "No 3 took flight"]) assert.equal(about(text), "c3", text);
  assert.equal(about("Luv number 5 and 4"), "c4,c5");
});

test("first and last mean the order in the video", () => {
  for (const text of ["The last one said hey babe", "LAST ONE 💀", "the last guy flew", "what was that at the end", "El último", "on the last one"]) assert.equal(about(text), "c1", text);
  for (const text of ["The first one 😂", "1st one is cute", "first guy", "The first girl is pretty"]) assert.equal(about(text), "c2", text);
});

test("other numbers and words are not clips", () => {
  for (const text of ["First!", "first comment", "last night I saw this", "6+7=13", "10/10", "7 likes and I jump", "number 9 is missing", "it was 1967", "I am the 3rd comment", "no one asked", "number 1 fan", "3 days ago"]) assert.equal(about(text), "", text);
  assert.equal(about("i love lvl1 number 1 number 2 number 3 number 4 number 5"), "", "about the whole video");
});

test("the second one could be two clips, so it is left out", () => {
  assert.equal(about("the second one was good"), "");
  const straight = [1, 2, 3].map((rank, i) => ({ start: i, end: i + 1, rank, card: `c${rank}`, ids: [`v:${i}`] }));
  assert.equal(judge([{ ...video(["the second one was good"]), cuts: straight }]).clips[0].card, "c2");
});

test("a time means the clip that plays then", () => assert.equal(about("0:25 got me"), "c4"));

test("learns words, and takes them from the user and from the same clip in other videos", () => {
  const texts = ["the last one is a cute kitten", "last one, that cat 😂", "the kitty was cute", "the cat one", "that kitten!"];
  const [first] = judge([video(texts)]).clips;
  assert.deepEqual([first.card, first.comments.length, first.feelings[0]], ["c1", 5, "cute"]);
  const farts = ["the fart one was good", "that fart", "the fart 😂", "bro farted"];
  const asked = judge([video(farts)]);
  assert.deepEqual(asked.open, [{ key: "v", word: "fart", times: 4 }]);
  const told = judge([video(farts)], { v: { fart: "v:1" } });
  assert.deepEqual([told.clips[0].card, told.clips[0].comments.length, told.open.length], ["c5", 4, 0]);
  assert.equal(judge([video(farts)], { v: { fart: "" } }).open.length, 0, "none of them");
  const other = { ...video(["the kitten", "that cat", "the cat", "the kitty"]), key: "w", cuts: [{ start: 0, end: 5, rank: 1, card: "x", ids: ["w:0"] }, { start: 5, end: 9, rank: 2, card: "c1", ids: ["w:1"] }] };
  assert.equal(judge([video(texts), other]).clips[0].comments.length, 9);
});

test("likes count, and complaints do not", () => {
  const v = video(["number 3 is cute", "number 5 is cringe"]);
  v.comments[0].likes = 10;
  v.comments[1].likes = 99;
  const { clips } = judge([v]);
  assert.deepEqual(clips.map((c) => [c.card, c.good, c.bad]), [["c3", 11, 0], ["c5", 0, 100]]);
});

test("gives clips the number of their row, and none when it is not sure", () => {
  const clips = () => [0, 10, 20, 30].map((start) => ({ start, end: start + 10 }));
  const ranks = (names, rows, titles) => { const c = clips(); rankClips(c, { names: names.map(([row, at]) => ({ row, at })), rows, titles }); return c.map((x) => x.rank ?? 0).join(""); };
  assert.equal(ranks([[3, 0], [2, 10], [0, 30]], 4), "4321");
  assert.equal(ranks([[2, 0], [4, 10], [3, 20], [1, 30]], 5, 1), "2431");
  assert.equal(ranks([[2, 0], [1, 20]], 4), "0000");
  assert.equal(ranks([], 4), "0000");
});
