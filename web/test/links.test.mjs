// Links come from pages of others, so each step of the way is checked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isPublic, visit } from "@/lib/server/visit";

const goes = {}; // address -> where it leads to
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const next = goes[String(url)];
  return next ? new Response(null, { status: 302, headers: { location: next } }) : new Response("video");
};
const allowed = (url) => isPublic(url) && url.hostname.endsWith("tiktok.com");

test("follows a short link to its end", async () => {
  Object.assign(goes, { "https://vm.tiktok.com/abc": "https://m.tiktok.com/v/1", "https://m.tiktok.com/v/1": "/@goat/video/1" });
  const { res, url } = await visit("https://vm.tiktok.com/abc", allowed);
  assert.equal(res.status, 200);
  assert.equal(url.href, "https://m.tiktok.com/@goat/video/1");
});

test("stops before an address that is not allowed", async () => {
  for (const place of ["http://192.168.1.1/admin", "https://localhost:3000/api/store", "http://m.tiktok.com/plain", "https://m.tiktok.com:8443/", "https://tiktok.com.evil.example/", "file:///C:/Windows/win.ini", "https://[::1]/"]) {
    asked.length = 0;
    goes["https://vm.tiktok.com/bad"] = place;
    await assert.rejects(visit("https://vm.tiktok.com/bad", allowed), /not allowed/, place);
    assert.deepEqual(asked, ["https://vm.tiktok.com/bad"], place);
  }
});

test("does not run in circles", async () => {
  goes["https://vm.tiktok.com/loop"] = "https://vm.tiktok.com/loop";
  await assert.rejects(visit("https://vm.tiktok.com/loop", allowed), /circles/);
});
