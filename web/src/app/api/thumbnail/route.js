import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { pictureFor, typeOf } from "@/lib/server/pictures";

/**
 * GET ?url=&video=  the picture of a clip. The sites often refuse to show their pictures
 * on other websites, so this computer asks for them. url is the link that was saved with
 * the clip, video the link of the clip itself.
 *
 * 202 means the picture has to be looked up first: ask again after "Retry-After" seconds.
 */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { searchParams } = new URL(request.url);
  const { picture, wait } = await pictureFor(searchParams.get("url"), searchParams.get("video"));
  if (picture) return new NextResponse(picture, { headers: { "Content-Type": typeOf(picture), "Cache-Control": "private, max-age=2592000, immutable" } });
  if (wait) return new NextResponse(null, { status: 202, headers: { "Retry-After": String(wait) } });
  return new NextResponse(null, { status: 404 });
}
