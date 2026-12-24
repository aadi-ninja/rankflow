import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { NextResponse } from "next/server";
import { Readable } from "stream";
import { isKey, videoFile } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";

/** GET ?key=  the video itself, in parts, so the page can play one clip of it */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const key = new URL(request.url).searchParams.get("key");
  const file = isKey(key) ? videoFile(key) : null;
  const size = file && (await stat(file).then((s) => s.size, () => 0));
  if (!size) return new NextResponse(null, { status: 404 });
  const [, from, to] = (request.headers.get("range") || "").match(/^bytes=(\d*)-(\d*)$/) || [];
  const start = from ? Number(from) : to ? Math.max(0, size - Number(to)) : 0;
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new NextResponse(Readable.toWeb(createReadStream(file, { start, end })), {
    status: request.headers.has("range") ? 206 : 200,
    headers: {
      "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`, "Cache-Control": "private, max-age=86400",
    },
  });
}
