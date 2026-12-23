import { NextResponse } from "next/server";
import { detectPlatform } from "@/lib/platforms";
import { isKey, openVideo, progress, remember } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";

const MAX_LINKS = 8;

/** POST { urls }  starts, and answers with the keys.   GET ?keys=a,b  how far they are. */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { urls } = await request.json().catch(() => ({}));
  if (!Array.isArray(urls) || !urls.length) return NextResponse.json({ error: "Paste at least one link." }, { status: 400 });
  const good = urls.map(String).filter(detectPlatform);
  if (!good.length) return NextResponse.json({ error: "These links are not from YouTube, TikTok, Instagram, Reddit or Facebook." }, { status: 400 });
  const keys = [...new Set(good.slice(0, MAX_LINKS).map(openVideo))];
  return NextResponse.json({ keys, ...progress(keys) });
}

export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const keys = (new URL(request.url).searchParams.get("keys") || "").split(",").filter(isKey).slice(0, MAX_LINKS);
  await Promise.all(keys.map(remember));
  return NextResponse.json(progress(keys));
}
