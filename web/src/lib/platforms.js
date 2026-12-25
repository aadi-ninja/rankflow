const PLATFORM_HOSTS = {
  TikTok: ["tiktok.com"],
  Instagram: ["instagram.com"],
  YouTube: ["youtube.com", "youtu.be"],
  Reddit: ["reddit.com", "redd.it"],
  Facebook: ["facebook.com", "fb.watch"],
};

/** Platform name for a video link, or null if RankFlow cannot download from it. */
export function detectPlatform(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  for (const [platform, hosts] of Object.entries(PLATFORM_HOSTS)) {
    if (hosts.some((h) => url.hostname === h || url.hostname.endsWith("." + h))) return platform;
  }
  return null;
}

// The part of a link that names one video, whatever else stands in it
const IDS = {
  TikTok: ({ pathname }) => pathname.match(/\/(?:video|photo)\/(\d+)/)?.[1],
  Instagram: ({ pathname }) => pathname.match(/^\/(?!share\/)(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]+)/)?.[1],
  YouTube: ({ hostname, pathname, searchParams }) => searchParams.get("v")?.match(/^[\w-]+$/)?.[0] || pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1] || (hostname.endsWith("youtu.be") && pathname.match(/^\/([\w-]+)/)?.[1]),
  Reddit: ({ pathname }) => pathname.match(/\/comments\/(\w+)/)?.[1],
  Facebook: ({ pathname, searchParams }) => searchParams.get("v")?.match(/^\d+$/)?.[0] || pathname.match(/\/(?:reel|videos(?:\/[^/]+)?)\/(\d+)/)?.[1],
};

/** "TikTok 7487906303680122158", the same for every link to this video. null if the link does not say which video it is. */
export function videoName(link) {
  const site = detectPlatform(link);
  const id = site && IDS[site](new URL(link));
  return id ? `${site} ${id}` : null;
}

// The same video can come with different tracking parts in its link
function sameVideo(url, platform) {
  const { pathname, searchParams, hash } = url;
  const name = platform !== "Reddit" && videoName(url.href); // one post there can have several videos
  if (name) return name;
  const facebook = platform === "Facebook" ? ["v", "fbid", "story_fbid", "id"].map((k) => searchParams.get(k) || "").join() : "";
  return `${platform}${pathname.replace(/\/+$/, "")}${facebook}${platform === "Reddit" ? hash : ""}`;
}

/** Finds all video links in a pasted text, each video once: { links: [{ url, platform }], others } */
export function videoLinks(text) {
  const links = new Map();
  let others = 0;
  // Links may stick together, stand in a sentence, or miss their "https://"
  const spaced = text.replace(/(?!^)(?=https?:\/\/)/gi, " ").replace(/(^|[\s"'(<[,;])((?:[\w-]+\.)*(?:tiktok\.com|instagram\.com|youtube\.com|youtu\.be|reddit\.com|redd\.it|facebook\.com|fb\.watch)\/)/gi, "$1https://$2");
  for (const found of spaced.match(/https?:\/\/[^\s"'<>\\|]+/gi) || []) {
    const link = found.replace(/^http:/i, "https:").replace(/[)\]}.,;:!?*]+$/, "");
    const platform = detectPlatform(link);
    const url = platform && new URL(link);
    if (!platform || url.pathname === "/") { others++; continue; }
    const key = sameVideo(url, platform);
    if (!links.has(key)) links.set(key, { url: link, platform });
  }
  return { links: [...links.values()], others };
}
