import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";

/** POST { area, text, kind }  a line from the page for the black window */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { area, text, kind } = await request.json().catch(() => ({}));
  if (!area || !text) return NextResponse.json({ error: "Nothing to show" }, { status: 400 });
  log(area, text, ["good", "bad", "warn", "quiet"].includes(kind) ? kind : undefined);
  return new NextResponse(null, { status: 204 });
}
