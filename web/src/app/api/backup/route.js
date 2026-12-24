import { readFile, readdir, rm, stat } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";
import { DATA, inTurn, writeSafely } from "@/lib/server/store";

// Copies of the library on this computer, one file for each day, because the free database
// keeps none:  { whole, topics: [{ id, topic_name, created_at, user_id, deleted, clips: [...] }] }
// whole: false when only something that was deleted was put in that day
// deleted: the whole topic was deleted on this computer
const KEEP = 30;
const USER = /^[0-9a-f-]{36}$/;

const folderOf = (user) => path.join(DATA, "backup", user);
const daysOf = async (user) => (await readdir(folderOf(user)).catch(() => [])).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).map((f) => f.slice(0, 10)).sort().reverse();
const read = (user, day) => readFile(path.join(folderOf(user), `${day}.json`), "utf8").then(JSON.parse).catch(() => null);
const refuse = () => NextResponse.json({ error: "This copy is not right" }, { status: 400 });

/** Everything that is in any of these copies, once. The first ones count more. */
function together(copies) {
  const topics = new Map();
  for (const { clips, ...topic } of copies.flatMap((copy) => copy?.topics || [])) {
    if (!topics.has(topic.id)) topics.set(topic.id, { ...topic, clips: new Map() });
    const known = topics.get(topic.id).clips;
    for (const clip of clips) if (!known.has(clip.id)) known.set(clip.id, clip);
  }
  return [...topics.values()].map((t) => ({ ...t, clips: [...t.clips.values()] }));
}

/**
 * GET ?user=ID        the last whole copy: { day, topics, clips }, or null
 * GET ?user=ID&all=1  every topic of these copies, and with each clip the last day it was there
 */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { searchParams } = new URL(request.url);
  const user = searchParams.get("user");
  if (!USER.test(user)) return refuse();
  const days = await daysOf(user);
  if (searchParams.has("all")) {
    const copies = [];
    for (const day of days) copies.push({ topics: ((await read(user, day))?.topics || []).map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, day })) })) });
    return NextResponse.json(together(copies));
  }
  for (const day of days) {
    const copy = await read(user, day);
    if (copy?.whole) return NextResponse.json({ day, topics: copy.topics.length, clips: copy.topics.reduce((n, t) => n + t.clips.length, 0) });
  }
  return NextResponse.json(null);
}

/** PUT { user, whole, topics }  adds these to the copy of today */
export async function PUT(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { user, whole, topics } = await request.json().catch(() => ({}));
  if (!USER.test(user) || !Array.isArray(topics) || !topics.every((t) => t?.id && Array.isArray(t.clips))) return refuse();
  const day = new Date().toLocaleDateString("en-CA");
  await inTurn(`backup/${user}`, async () => {
    const before = await read(user, day);
    await writeSafely(path.join(folderOf(user), `${day}.json`), JSON.stringify({ whole: !!(whole || before?.whole), topics: together([{ topics }, before]) }));
    await tidy(user);
  });
  if (whole) log("Library", `the copy of today is saved: ${topics.length} topics`, "good");
  return NextResponse.json({ day });
}

/** Keeps 30 days, and of the older ones the largest, for when much was lost and nobody noticed. */
async function tidy(user) {
  const old = await Promise.all((await daysOf(user)).slice(KEEP).map(async (day) => {
    const file = path.join(folderOf(user), `${day}.json`);
    return { file, size: (await stat(file)).size };
  }));
  for (const { file } of old.sort((a, b) => b.size - a.size).slice(1)) await rm(file, { force: true });
}
