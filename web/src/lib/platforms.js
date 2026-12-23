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
