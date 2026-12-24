import { NextResponse } from "next/server";
import { detectPlatform } from "@/lib/platforms";
import { check, isKey, remember } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";

/** POST { key, clip, url }  is this video the same as the clip? */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { key, clip, url } = await request.json().catch(() => ({}));
  if (!isKey(key) || !Number.isInteger(clip) || !detectPlatform(url)) return NextResponse.json({ error: "Wrong request" }, { status: 400 });
  try {
    await remember(key);
    return NextResponse.json(await check(key, clip, url));
  } catch (err) {
    log("Clip Finder", `checking ${url} failed: ${err.message}`, "warn");
    return NextResponse.json({ error: err.message }, { status: 422 });
  }
}
