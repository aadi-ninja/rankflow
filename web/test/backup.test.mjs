// The copies of the library on this computer are the only ones there are.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { GET, PUT } from "@/app/api/backup/route";

const USER = "11111111-2222-4333-8444-555555555555";
const today = new Date().toLocaleDateString("en-CA");
const folder = (user) => path.join(process.env.RANKFLOW_DATA, "backup", user);
const headers = { host: "localhost:3000" };
const get = async (query) => { const res = await GET(new Request(`http://localhost:3000/api/backup?${query}`, { headers })); return { status: res.status, body: await res.json() }; };
const put = async (body) => (await PUT(new Request("http://localhost:3000/api/backup", { method: "PUT", headers, body: JSON.stringify(body) }))).status;
const clip = (id) => ({ id, video_url: `https://www.tiktok.com/@a/video/${id}`, title: `Clip ${id}` });
const topic = (id, ...clips) => ({ id, topic_name: `Topic ${id}`, created_at: "2026-12-01", user_id: USER, clips: clips.map(clip) });

test("a whole copy, and what was deleted later that day", async () => {
  assert.equal((await get(`user=${USER}`)).body, null);
  assert.equal(await put({ user: USER, topics: [{ ...topic("a", 1), deleted: false }] }), 200);
  assert.equal((await get(`user=${USER}`)).body, null, "one deleted clip is not a whole copy");
  assert.equal(await put({ user: USER, whole: true, topics: [topic("a", 2, 3), topic("b", 4)] }), 200);
  assert.deepEqual((await get(`user=${USER}`)).body, { day: today, topics: 2, clips: 4 });
  assert.equal(await put({ user: USER, topics: [{ ...topic("b", 4, 5), deleted: true }] }), 200);
  const all = (await get(`user=${USER}&all=1`)).body;
  assert.deepEqual(all.map((t) => [t.id, !!t.deleted, t.clips.map((c) => c.id)]).sort(), [["a", false, [2, 3, 1]], ["b", true, [4, 5]]]);
  assert.ok(all.every((t) => t.clips.every((c) => c.day === today)));
});

test("copies at the same moment do not lose anything", async () => {
  const user = USER.replace("1111", "2222");
  await Promise.all(Array.from({ length: 12 }, (_, i) => put({ user, whole: i === 5, topics: [topic(`t${i}`, i)] })));
  assert.deepEqual((await get(`user=${user}`)).body, { day: today, topics: 12, clips: 12 });
  assert.deepEqual(readdirSync(folder(user)), [`${today}.json`]);
});

test("30 days stay, and the largest of the older ones", async () => {
  const user = USER.replace("1111", "3333");
  mkdirSync(folder(user), { recursive: true });
  const day = (n) => new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10);
  for (let n = 1; n <= 40; n++) writeFileSync(path.join(folder(user), `${day(n)}.json`), JSON.stringify({ whole: true, topics: [topic("old", ...Array.from({ length: n === 4 ? 90 : 5 }, (_, i) => i))] }));
  writeFileSync(path.join(folder(user), `${day(39)}.json`), "{ damaged");
  await put({ user, whole: true, topics: [topic("new", 1000)] });
  const left = readdirSync(folder(user)).map((f) => f.slice(0, 10));
  assert.equal(left.length, 31);
  assert.ok(left.includes(day(4)) && left.includes(today) && !left.includes(day(5)));
  const all = (await get(`user=${user}&all=1`)).body, old = all.find((t) => t.id === "old");
  assert.equal(old.clips.length, 90, "the large old copy still counts");
  assert.equal(old.clips.find((c) => c.id === 2).day, day(40), "the last day it was there");
  assert.equal(old.clips.find((c) => c.id === 50).day, day(4));
});

test("nothing else can be read or written", async () => {
  for (const user of ["", "..", "../..", "../../store", `${USER}/..`, `${USER}\\..`, "x".repeat(36)]) {
    assert.equal((await get(new URLSearchParams({ user }))).status, 400, user);
    assert.equal(await put({ user, topics: [] }), 400, user);
  }
  for (const topics of [null, "a", [null], [{ id: "a" }], [{ clips: [] }]]) assert.equal(await put({ user: USER, topics }), 400, JSON.stringify(topics));
  assert.ok(readFileSync(path.join(folder(USER), `${today}.json`), "utf8").startsWith('{"whole":true'));
});
