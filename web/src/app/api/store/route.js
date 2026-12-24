import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";
import { readStore, writeStore } from "@/lib/server/store";
import { LIMIT, checkKey, isUsable, visionUsed } from "@/lib/server/vision";

const NAMES = ["channels", "uploads", "searches", "today", "plan", "finder"];

/** GET ?names=a,b  { a: value, b: value }    PUT { name, value } */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const names = (new URL(request.url).searchParams.get("names") || "").split(",").filter((n) => NAMES.includes(n));
  const values = await Promise.all(names.map((n) => readStore(n)));
  const secrets = await readStore("secrets", {});
  return NextResponse.json({ ...Object.fromEntries(names.map((n, i) => [n, values[i]])), vision: { hasKey: isUsable(secrets.vision), used: await visionUsed(), limit: LIMIT } });
}

export async function PUT(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { name, value } = await request.json().catch(() => ({}));
  if (name === "visionKey") {
    // The key stays on the server side and is never sent back to the page
    const key = String(value || "").trim();
    const { problem, keep } = key ? await checkKey(key) : {};
    if (problem && !keep) return NextResponse.json({ error: problem }, { status: 400 });
    await writeStore("secrets", { ...(await readStore("secrets", {})), vision: key });
    log("Settings", key ? "Google Vision key saved" : "Google Vision key removed");
    return NextResponse.json({ ok: true, problem });
  }
  if (!NAMES.includes(name)) return NextResponse.json({ error: "Unknown list" }, { status: 400 });
  await writeStore(name, value);
  log("Saved", name, "quiet");
  return NextResponse.json({ ok: true });
}
