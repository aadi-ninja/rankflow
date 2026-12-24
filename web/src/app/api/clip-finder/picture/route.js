import { NextResponse } from "next/server";
import { isKey, picture, remember } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";

/** GET ?key=&at=SECONDS&small=1&nolist=1  a picture without title and black bars */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key");
  const at = Number(searchParams.get("at"));
  if (!isKey(key) || !(at >= 0 && at < 36000) || !(await remember(key))) return new NextResponse(null, { status: 404 });
  try {
    const image = await picture(key, at, { small: searchParams.has("small"), withoutList: searchParams.has("nolist") });
    return new NextResponse(image, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800, immutable" } });
  } catch (err) {
    log("Clip Finder", `a picture failed: ${err.message}`, "bad");
    return new NextResponse(null, { status: 500 });
  }
}
