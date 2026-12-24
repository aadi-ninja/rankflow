import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { GET } from "../src/app/api/thumbnail/route.js";
import { inLine } from "../src/lib/server/lanes.js";

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
const LIVE = `x-expires=${Math.round(Date.now() / 1000) + 9999}`;
const OVER = "x-expires=1700000000";
const TIKTOK = (id) => `https://www.tiktok.com/@goat/video/${id}`;
const REEL = (id) => `https://www.instagram.com/reel/${id}/`;

let asked, answers;
globalThis.fetch = async (url, options = {}) => {
  url = String(url);
  asked.push(url);
  const found = Object.entries(answers).find(([part]) => url.includes(part))?.[1];
  if (!found) return new Response("no", { status: 403 });
  return typeof found === "function" ? found(url, options) : found.clone();
};
const picture = () => new Response(JPG, { headers: { "content-type": "image/jpeg" } });
const to = (location) => new Response(null, { status: 302, headers: { location } });
const ask = (url, video = "") => GET(new Request(`http://localhost:3000/api/thumbnail?${new URLSearchParams({ url, video })}`, { headers: { host: "localhost:3000" } }));
const kept = () => { try { return readdirSync(path.join(process.env.RANKFLOW_DATA, "pictures")).length; } catch { return 0; } };

/** Asks like the page does, until there is an answer */
async function askUntil(url, video, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const res = await ask(url, video);
    if (res.status !== 202) return res;
    assert.ok(Number(res.headers.get("retry-after")) > 0);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("still waiting");
}

beforeEach(() => { asked = []; answers = {}; });

test("a good link gives the picture, and it is kept", async () => {
  answers["tiktokcdn.com"] = picture;
  const before = kept();
  const res = await ask(`https://p16.tiktokcdn.com/a.jpg?${LIVE}`, TIKTOK("111"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.equal(kept(), before + 1);
  asked = [];
  answers = {};
  assert.equal((await ask(`https://p16.tiktokcdn.com/a.jpg?${OVER}`, TIKTOK("111"))).status, 200, "still there when the link has run out");
  assert.deepEqual(asked, []);
});

test("only the picture servers are asked", async () => {
  answers[""] = picture;
  for (const url of ["http://p16.tiktokcdn.com/a.jpg", "https://p16.tiktokcdn.com:444/a.jpg", "https://tiktokcdn-evil.com/a.jpg", "https://evil.com/tiktokcdn.com", "https://tiktokcdn.com.evil.com/a", "file:///c:/x.jpg", "http://192.168.1.1/a.jpg", "", "nonsense"]) {
    assert.equal((await ask(url)).status, 404, url);
  }
  assert.deepEqual(asked, []);
});

test("a server cannot send RankFlow into the home network", async () => {
  answers["tiktokcdn.com"] = () => to("http://192.168.1.1/admin.jpg");
  answers["192.168"] = picture;
  assert.equal((await ask(`https://p16.tiktokcdn.com/b.jpg?${LIVE}`)).status, 404);
  assert.equal(asked.length, 1);
});

test("only real pictures are shown, whatever they are called", async () => {
  for (const body of ["<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>", "<html><script>1</script>", ""]) {
    answers["tiktokcdn.com"] = () => new Response(body, { headers: { "content-type": "image/png" } });
    assert.equal((await ask(`https://p16.tiktokcdn.com/c.png?${LIVE}`)).status, 404);
  }
});

test("a lost TikTok picture is found again", async () => {
  answers["tikwm.com"] = () => Response.json({ code: 0, data: { cover: "https://p19.tiktokcdn-us.com/new.jpg" } });
  answers["tiktokcdn-us.com"] = picture;
  const res = await askUntil(`https://p16.tiktokcdn.com/d.jpg?${OVER}`, TIKTOK("222"));
  assert.equal(res.status, 200);
  assert.ok(!asked.some((u) => u.includes("d.jpg")), "the old link has run out, so nobody asks for it");
  assert.equal(asked.filter((u) => u.includes("tikwm")).length, 1);
});

test("the icon of TikTok and faces are no pictures of a clip", async () => {
  answers["tikwm.com"] = () => Response.json({ code: 0, data: { cover: "https://p19.tiktokcdn-us.com/new.jpg" } });
  answers["tiktokcdn-us.com"] = picture;
  assert.equal((await askUntil("https://sf-static.tiktokcdn.com/obj/tiktok-icon2.png", TIKTOK("333"))).status, 200);
  assert.ok(!asked.some((u) => u.includes("icon2")));
});

test("a clip without any picture gets one", async () => {
  answers["/media/"] = () => to("https://scontent.cdninstagram.com/x.jpg");
  answers["cdninstagram.com"] = picture;
  assert.equal((await askUntil("", REEL("CODE_1-x"))).status, 200);
  assert.ok(asked[0].startsWith("https://www.instagram.com/p/CODE_1-x/media/"));
});

test("a post that is gone is asked for only once", async () => {
  answers["/media/"] = () => new Response("", { status: 404 });
  assert.equal((await askUntil("", REEL("GONE1"))).status, 404);
  const times = asked.length;
  assert.equal((await ask("", REEL("GONE1"))).status, 404);
  assert.equal(asked.length, times);
});

test("a download never waits for lost pictures", async () => {
  const order = [];
  const work = (name) => async () => { order.push(name); };
  await new Promise((r) => setTimeout(r, 1300));
  for (let i = 0; i < 3; i++) inLine("TikTok", work(`picture ${i}`), { later: true });
  inLine("TikTok", work("download"));
  await new Promise((r) => setTimeout(r, 2700));
  assert.equal(order.indexOf("download"), 1, order.join());
});

test("when a site refuses, RankFlow leaves it alone for a while", async () => {
  answers["/media/"] = () => to("https://www.instagram.com/accounts/login/");
  assert.equal((await askUntil("", REEL("LOGIN1"))).status, 404);
  const times = asked.length;
  assert.equal((await ask("", REEL("LOGIN2"))).status, 404);
  assert.equal(asked.length, times);
});
