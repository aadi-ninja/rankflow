// What people paste into Bulk Download is rarely one clean link per line.
import assert from "node:assert/strict";
import { test } from "node:test";
import { videoLinks } from "@/lib/platforms";

const urls = (text) => videoLinks(text).links.map((l) => l.url);

test("finds links on lines, in sentences and stuck together, in order", () => {
  assert.deepEqual(urls("1. https://www.tiktok.com/@a/video/1\n(see https://youtu.be/rYmRDYC1N1A), and https://www.instagram.com/reel/Abc/.https://www.reddit.com/r/a/comments/1x/b/"), [
    "https://www.tiktok.com/@a/video/1", "https://youtu.be/rYmRDYC1N1A", "https://www.instagram.com/reel/Abc/", "https://www.reddit.com/r/a/comments/1x/b/",
  ]);
});

test("takes links without https", () => assert.deepEqual(urls("youtube.com/shorts/rYmRDYC1N1A\nwww.tiktok.com/@a/video/1 vm.tiktok.com/ZMabc"), ["https://youtube.com/shorts/rYmRDYC1N1A", "https://www.tiktok.com/@a/video/1", "https://vm.tiktok.com/ZMabc"]));

test("takes the same video once", () => {
  assert.equal(urls("https://www.youtube.com/watch?v=rYmRDYC1N1A&t=3 https://youtu.be/rYmRDYC1N1A?si=x https://www.youtube.com/shorts/rYmRDYC1N1A").length, 1);
  assert.equal(urls("https://www.instagram.com/reel/Abc/?igsh=1 https://www.instagram.com/reel/Abc").length, 1);
  assert.equal(urls("https://www.facebook.com/watch/?v=1 https://www.facebook.com/watch/?v=2").length, 2);
  assert.equal(urls("https://www.youtube.com/watch?v=aaaaaaaaaaa https://www.youtube.com/watch?v=bbbbbbbbbbb").length, 2);
});

test("leaves out other sites and says how many", () => {
  assert.deepEqual(videoLinks("https://example.com/v.mp4 https://tiktok.com.evil.example/a javascript:alert(1) https://www.youtube.com/"), { links: [], others: 3 });
  assert.deepEqual(videoLinks("https://evil.example/?u=https://www.tiktok.com/@a/video/1").links.length, 1);
  assert.deepEqual(videoLinks(""), { links: [], others: 0 });
});
