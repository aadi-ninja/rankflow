import { NextResponse } from "next/server";
import { detailsFor } from "@/lib/server/details";
import { refuseOthers } from "@/lib/server/local";

const MOST = 500;

/**
 * POST { links, key }  what is known about these videos: { known: { name: details }, waiting, wait }
 *                      Come back in "wait" seconds for more, 0 means that this is all. "key" is the
 *                      YouTube key, for videos from there.
 */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { links, key } = await request.json().catch(() => ({}));
  if (!Array.isArray(links) || links.length > MOST || !links.every((l) => typeof l === "string")) return NextResponse.json({ error: "Which videos?" }, { status: 400 });
  return NextResponse.json(await detailsFor(links, typeof key === "string" ? key : null));
}
