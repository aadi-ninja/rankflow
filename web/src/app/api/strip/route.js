import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { readStrip } from "@/lib/server/strips";

/** GET ?video=LINK  eight moments of a clip side by side, or 204 if it was not downloaded lately. */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const strip = await readStrip(new URL(request.url).searchParams.get("video") || "");
  return strip
    ? new NextResponse(strip, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } })
    : new NextResponse(null, { status: 204 });
}
