import { NextResponse } from "next/server";
import { isKey, takeWatched } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";

const LARGEST = 300e6; // three minutes are about 110 MB

/**
 * POST ?key=  { file, about } or { problem } as a form: how watching a video went that YouTube
 * did not hand out. See components/Watching.js.
 */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const key = new URL(request.url).searchParams.get("key");
  const form = isKey(key) && Number(request.headers.get("content-length")) < LARGEST ? await request.formData().catch(() => null) : null;
  const file = form?.get("file"), problem = String(form?.get("problem") || "").slice(0, 300);
  if (!problem && !(file instanceof Blob && file.size)) return NextResponse.json({ error: "Nothing to look at" }, { status: 400 });
  let about = {};
  try { about = JSON.parse(form.get("about")) || {}; } catch { /* only the title is lost */ }
  return NextResponse.json({ taken: takeWatched(key, { file, about, problem }) });
}
