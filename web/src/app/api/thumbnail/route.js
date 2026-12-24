import { NextResponse } from "next/server";
import { log } from "@/lib/server/log";

// Image servers of the supported platforms. Anything else is refused, so other
// websites cannot use this route to reach addresses on this computer or network.
const IMAGE_HOSTS =
  /(^|\.)(tiktokcdn(-\w+)?\.com|tiktok\.com|ibyteimg\.com|byteimg\.com|muscdn\.com|cdninstagram\.com|fbcdn\.net|redd\.it|redditmedia\.com|redditstatic\.com|ytimg\.com)$/;

function parseImageUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && IMAGE_HOSTS.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Thumbnail proxy — fetches thumbnails server-side, because TikTok, Instagram,
 * Facebook and Reddit often refuse to show their images on other websites.
 */
export async function GET(request) {
  const imageUrl = parseImageUrl(new URL(request.url).searchParams.get("url"));
  if (!imageUrl) {
    return NextResponse.json({ error: "Missing or unsupported url parameter" }, { status: 400 });
  }

  try {
    const response = await fetch(imageUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Referer: imageUrl.origin + "/",
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      return new NextResponse(null, { status: response.status });
    }

    const contentType = response.headers.get("content-type") || "image/jpeg";
    if (!/^(image\/|application\/octet-stream|binary\/)/.test(contentType)) {
      return new NextResponse(null, { status: 502 });
    }

    return new NextResponse(await response.arrayBuffer(), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400", // Cache for 24h
      },
    });
  } catch (err) {
    log("Pictures", `${imageUrl.hostname} did not answer: ${err.message}`, "warn");
    return new NextResponse(null, { status: 502 });
  }
}
