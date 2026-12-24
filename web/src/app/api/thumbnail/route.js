import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { log } from "@/lib/server/log";

// Picture servers of the supported sites. Everything else is refused, also when one
// of them sends us on, so no link can reach other things in the home network.
const HOSTS =
  /(^|\.)(tiktokcdn(-\w+)?\.com|tiktok\.com|ibyteimg\.com|byteimg\.com|muscdn\.com|cdninstagram\.com|fbcdn\.net|redd\.it|redditmedia\.com|redditstatic\.com|ytimg\.com)$/;
const MOST_BYTES = 15e6;
const MOST_HOPS = 4;

function allowed(link, from) {
  const url = URL.canParse(link, from) && new URL(link, from);
  return url && /^https?:$/.test(url.protocol) && !url.port && HOSTS.test(url.hostname) ? url : null;
}

/** What a picture really is, by its first bytes. The name its server gives it may be wrong. */
function typeOf(bytes) {
  const text = bytes.toString("latin1", 0, 12);
  if (text.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (text.startsWith("\x89PNG")) return "image/png";
  if (text.startsWith("GIF8")) return "image/gif";
  if (/^RIFF.{4}WEBP/s.test(text)) return "image/webp";
  if (/^.{4}ftypavi[fs]/s.test(text)) return "image/avif";
  return null;
}

async function load(url) {
  const signal = AbortSignal.timeout(15000);
  for (let hop = 0; hop < MOST_HOPS; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Referer: url.origin + "/",
      },
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      url = allowed(res.headers.get("location"), url);
      if (!url) throw new Error("it leads to an address that is not allowed");
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      return { status: res.status };
    }
    const parts = [];
    let size = 0;
    for await (const part of res.body) {
      size += part.length;
      if (size > MOST_BYTES) throw new Error("it is too large"); // this also stops the download
      parts.push(part);
    }
    const picture = Buffer.concat(parts);
    const type = typeOf(picture);
    if (!type) throw new Error("it is not a picture");
    return { status: 200, picture, type };
  }
  throw new Error("it leads in circles");
}

/**
 * GET ?url=  a picture from TikTok, Instagram, Facebook, Reddit or YouTube. They often
 * refuse to show their pictures on other websites, so this computer asks for them.
 */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const url = allowed(new URL(request.url).searchParams.get("url"));
  if (!url) return NextResponse.json({ error: "Missing or unsupported url parameter" }, { status: 400 });

  try {
    const { status, picture, type } = await load(url);
    if (!picture) return new NextResponse(null, { status });
    return new NextResponse(picture, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" } });
  } catch (err) {
    log("Pictures", `${url.hostname} gave no picture: ${err.message}`, "warn");
    return new NextResponse(null, { status: 502 });
  }
}
