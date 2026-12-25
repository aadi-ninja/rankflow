// What a clip tells: its numbers, its place, the name of its file, and ideas for its label.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileName, inOrder, labelComments, likedBy, nameOf, numberTexts, numbersOf, ownText, storyComments } from "@/lib/clips";
import { videoName } from "@/lib/platforms";

const clip = (platform, view_count, more = {}) => ({ platform, view_count, title: "", video_url: "https://www.tiktok.com/@goat/video/1", created_at: "2026-12-27", ...more });
const TOLD = { views: 3.9e6, likes: 642000, comments: 3200, shares: 120000 };

test("the saved number is likes on Instagram and Reddit, and views everywhere else", () => {
  assert.deepEqual(numberTexts(clip("Instagram", 412000)), ["412K likes"]);
  assert.deepEqual(numberTexts(clip("Reddit", 1)), ["1 upvote"]);
  assert.deepEqual(numberTexts(clip("Facebook", 5200)), ["5.2K views"]);
  assert.deepEqual(numberTexts(clip("TikTok", 0)), []);
});

test("what the site tells is better than what was saved, but likes stay as they were", () => {
  assert.deepEqual(numberTexts(clip("TikTok", 0), TOLD), ["3.9M views", "642K likes", "3.2K comments", "120K shares"]);
  assert.equal(numbersOf(clip("Instagram", 412000), { likes: 415000 }).likes, 412000);
});

test("old versions of the extension guessed the views of a TikTok", () => {
  const old = clip("TikTok", 7e6, { created_at: "2026-12-20" });
  assert.deepEqual(numberTexts(old), ["about 7M views"]);
  assert.deepEqual(numberTexts(old, TOLD).slice(0, 1), ["3.9M views"]);
});

test("how many of the viewers liked it", () => {
  assert.equal(likedBy(numbersOf(clip("TikTok", 0), TOLD)), "16%");
  assert.equal(likedBy({ views: 1000, likes: 59 }), "5.9%");
  assert.equal(likedBy({ views: 1000, likes: 50 }), "5%");
  assert.equal(likedBy({ views: 1000, likes: 9 }), "under 1%");
  assert.equal(likedBy({ views: null, likes: 9 }), "");
  assert.equal(likedBy({ views: 5, likes: 9 }), "", "one of the two is wrong");
});

test("sorts by likes or views, and what is not known comes last", () => {
  const clips = [clip("Instagram", 300, { id: "a" }), clip("TikTok", 0, { id: "b" }), clip("TikTok", 0, { id: "c" }), clip("Instagram", 900, { id: "d" }), clip("TikTok", 0, { id: "e" })];
  const known = { b: { views: 10000, likes: 500 }, c: { views: 90000, likes: 400 } };
  const order = (by) => inOrder(clips, by, (c) => known[c.id]).map((c) => c.id).join("");
  assert.equal(order("likes"), "dbcae");
  assert.equal(order("views"), "cbdae", "Instagram does not tell views, so its clips are sorted by likes behind the others");
  assert.equal(order("saved"), "abcde");
});

test("the name of a file has its place, the topic, and the number it is sorted by", () => {
  const name = (c, known, by) => fileName("Funny Dogs! 😂", 0, c, known, by);
  assert.equal(name(clip("TikTok", 0), TOLD, "likes"), "clip_01_funny_dogs_642K_likes.mp4");
  assert.equal(name(clip("TikTok", 0), TOLD, "views"), "clip_01_funny_dogs_3.9M_views.mp4");
  assert.equal(name(clip("TikTok", 0), TOLD), "clip_01_funny_dogs_3.9M_views.mp4");
  assert.equal(name(clip("Instagram", 412000), undefined, "views"), "clip_01_funny_dogs_412K_likes.mp4");
  assert.equal(name(clip("TikTok", 0), undefined, "likes"), "clip_01_funny_dogs.mp4");
  assert.equal(fileName("मज़ेदार", 11, clip("Reddit", 5200)), "clip_12_clip_5.2K_upvotes.mp4");
});

test("the clip's own words, without everything around them", () => {
  for (const [text, words] of Object.entries({
    "The look on his face. 😂😂 (Via @goat 🦅)": "The look on his face. 😂😂",
    "ice cream funny video Pakistani #": "ice cream funny video Pakistani",
    "Reply to @goat.fan he did it again #fyp": "he did it again",
    "Wait for it… 🤣 #dog #funny\n\nFollow @dogs for more": "Wait for it… 🤣",
    "Credit: @goat": "", "#fyp #viral": "", "🤣🤣🤣": "",
    "“Gingerton”": "Gingerton",
    "See https://x.test/a?b=1 this": "See this",
  })) assert.equal(ownText(text), words, text);
  assert.ok(ownText("word ".repeat(60)).length <= 81);
});

test("what to call a clip", () => {
  const name = (title, known) => { const { text, own } = nameOf(clip("TikTok", 0, { title }), known); return `${text}${own ? "" : " (not its words)"}`; };
  assert.equal(name("Goat steals a hat #goat"), "Goat steals a hat");
  assert.equal(name("(3) funny goats - TikTok Search", { text: "He took it #goat" }), "He took it");
  assert.equal(name("(3) funny goats - TikTok Search"), "By @goat (not its words)");
  assert.equal(name("goat on TikTok | TikTok"), "By @goat (not its words)");
  assert.equal(name("Post by goat.daily", { by: "@goat.daily" }), "By @goat.daily (not its words)");
  assert.equal(name("Post by goat.daily"), "By @goat.daily (not its words)");
  assert.equal(name(null), "By @goat (not its words)");
});

test("comments that could stand on a label, the most liked first", () => {
  const say = (text, likes = 100) => ({ text, likes });
  const good = ["New reaction unlocked", "bro is sleeping with a backpack lol", "Bro got scared, thought it was deodorant", "Why did he charge up 😭"];
  const bad = ["first", "LOL", "😂😂😂", "the first one🤣", "thanks a lot", "what song is this", "Part 2?", "follow me back", "who is here in 2026", "que risa jajaja", "kya baat hai bhai", "это смешно", "x".repeat(60), "@goat @dog"];
  assert.deepEqual(labelComments([...bad, ...good].map((t, i) => say(t, 1000 - i)), { most: 20 }).map((c) => c.text), good);
  assert.deepEqual(labelComments([say("he is so done", 9)]), [], "nobody liked it");
  assert.deepEqual(labelComments([say("He flew!", 20), say("he flew", 50)]), [say("he flew", 50)], "each one once");
  assert.equal(labelComments(Array.from({ length: 9 }, (_, i) => say(`he jumped ${"so ".repeat(i)}high`))).length, 5);
});

test("comments that tell what happens, without those that are used already", () => {
  const c = (text, likes) => ({ text, likes });
  const label = c("Bro turned into Mike Tyson at the end", 600);
  const told = storyComments([
    c("I have been laughing at this for 5 minutes now", 5000), c("the way he thought nobody was watching 😭", 90), label,
    c("why is no one talking about the dog that just did a backflip", 15000), c("so good 😂", 9000), c("How the dog was moving:", 80),
    c("el perro se cayó cuando vio la pelota", 700), c("he was so scared when it moved", 2), c("Forgive me.\nForgive him.\nForgive them all.", 900),
  ], { without: [label] }).map((s) => s.text);
  assert.deepEqual(told, ["why is no one talking about the dog that just did a backflip", "the way he thought nobody was watching 😭", "How the dog was moving:"]);
});

test("a video has the same name in every link to it", () => {
  for (const [link, name] of Object.entries({
    "https://www.tiktok.com/@goat/video/74?is_from_webapp=1": "TikTok 74",
    "https://www.tiktok.com/@goat/photo/74": "TikTok 74",
    "https://www.instagram.com/goat.daily/reel/Cx_1-a/?igsh=x": "Instagram Cx_1-a",
    "https://www.instagram.com/p/Cx_1-a/": "Instagram Cx_1-a",
    "https://youtu.be/AbC-1_2?t=3": "YouTube AbC-1_2",
    "https://www.youtube.com/shorts/AbC-1_2": "YouTube AbC-1_2",
    "https://www.facebook.com/watch/?v=99": "Facebook 99",
    "https://www.reddit.com/r/goats/comments/1ab/title/": "Reddit 1ab",
  })) assert.equal(videoName(link), name, link);
  for (const link of ["https://vm.tiktok.com/ZM1/", "https://www.instagram.com/share/reel/abc/", "https://youtu.be/", "https://evil.example/@goat/video/74", "nonsense"]) assert.equal(videoName(link), null, link);
});
