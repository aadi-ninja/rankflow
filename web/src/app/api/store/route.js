import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";
import { readStore, writeStore } from "@/lib/server/store";

const NAMES = ["channels", "uploads", "searches", "today", "plan", "finder"];

/** GET ?names=a,b  { a: value, b: value }    PUT { name, value } */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const names = (new URL(request.url).searchParams.get("names") || "").split(",").filter((n) => NAMES.includes(n));
  const values = await Promise.all(names.map((n) => readStore(n)));
  return NextResponse.json(Object.fromEntries(names.map((n, i) => [n, values[i]])));
}

export async function PUT(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { name, value } = await request.json().catch(() => ({}));
  if (!NAMES.includes(name)) return NextResponse.json({ error: "Unknown list" }, { status: 400 });
  await writeStore(name, value);
  log("Saved", name, "quiet");
  return NextResponse.json({ ok: true });
}
