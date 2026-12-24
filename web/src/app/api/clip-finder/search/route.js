import { NextResponse } from "next/server";
import { detectPlatform } from "@/lib/platforms";
import { isKey, picture, remember } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";
import { readStore } from "@/lib/server/store";
import { countSearch, saveAnswer, savedAnswer, visionUsed } from "@/lib/server/vision";

/**
 * POST { key, at, nolist }  looks for the picture on the web with Google Cloud
 * Vision. Needs the user's own key. One call here is one search at Google, and
 * lib/server/vision.js stops before the free ones are used up.
 */
export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { key, at, nolist } = await request.json().catch(() => ({}));
  if (!isKey(key) || !(at >= 0) || !(await remember(key))) return NextResponse.json({ error: "This clip is not open any more." }, { status: 404 });
  const { vision } = await readStore("secrets", {});
  if (!vision) return NextResponse.json({ error: "Add a Google Vision key in Settings first." }, { status: 400 });

  const name = `${key}:${at}${nolist ? ":nolist" : ""}`;
  const known = await savedAnswer(name);
  if (known) return NextResponse.json({ ...known, used: await visionUsed() });

  const image = await picture(key, at, { withoutList: !!nolist });
  let used;
  try {
    used = await countSearch();
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 429 });
  }
  const res = await fetch("https://vision.googleapis.com/v1/images:annotate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": vision },
    body: JSON.stringify({ requests: [{ image: { content: image.toString("base64") }, features: [{ type: "WEB_DETECTION", maxResults: 40 }] }] }),
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  const body = await res?.json().catch(() => null);
  const problem = body?.error?.message || body?.responses?.[0]?.error?.message;
  if (!res?.ok || problem) return NextResponse.json({ error: problem || "Google did not answer. Try again.", used }, { status: 502 });

  const web = body.responses?.[0]?.webDetection || {};
  const pages = (web.pagesWithMatchingImages || []).map((p) => ({
    url: p.url,
    title: String(p.pageTitle || "").replace(/<[^>]*>/g, ""),
    platform: isVideoLink(p.url) ? detectPlatform(p.url) : null,
    exact: !!p.fullMatchingImages?.length,
  }));
  const answer = {
    about: web.bestGuessLabels?.[0]?.label || "",
    videos: pages.filter((p) => p.platform).slice(0, 6),
    pages: pages.filter((p) => !p.platform).slice(0, 6),
  };
  await saveAnswer(name, answer).catch(() => {}); // the answer still counts
  return NextResponse.json({ ...answer, used });
}

// A profile or a search page has the picture too, but there is nothing to save there
function isVideoLink(link) {
  return /\/(shorts|video|reels?|p|watch|comments|videos|share)\b|youtu\.be\/|v\.redd\.it\//.test(link);
}
