// The lists on this computer: channels, plans, saved searches.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { inTurn, readStore, writeStore } from "@/lib/server/store";

const file = (name) => path.join(process.env.RANKFLOW_DATA, name);

test("the last change wins, and no half files stay", async () => {
  await Promise.all(Array.from({ length: 30 }, (_, i) => writeStore("plan", { round: i, text: "x".repeat(20000 - i * 500) })));
  assert.equal((await readStore("plan")).round, 29);
  assert.deepEqual(readdirSync(process.env.RANKFLOW_DATA).filter((f) => f.startsWith("plan")), ["plan.json"]);
});

test("a list that is not there yet", async () => {
  assert.equal(await readStore("uploads"), null);
  assert.deepEqual(await readStore("uploads", {}), {});
});

test("a damaged list starts empty, and the damaged file is kept", async () => {
  writeFileSync(file("channels.json"), '[{"id":"UC1","na');
  assert.deepEqual(await readStore("channels", []), []);
  assert.equal(readFileSync(file("channels.broken.json"), "utf8"), '[{"id":"UC1","na');
  assert.ok(!existsSync(file("channels.json")));
  await writeStore("channels", [{ id: "UC2" }]);
  assert.deepEqual(await readStore("channels"), [{ id: "UC2" }]);
});

test("one mistake does not stop what comes after it", async () => {
  const done = [];
  const first = inTurn("work", async () => { throw new Error("no"); });
  const second = inTurn("work", async () => done.push("second"));
  await assert.rejects(first, /no/);
  await second;
  assert.deepEqual(done, ["second"]);
});
