// Loads something from the internet. Links lead to other links, and each of them has to be
// allowed, so no website can send RankFlow to other things in the home network.
export const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const MOST_HOPS = 5;

export const problem = (message, more) => Object.assign(new Error(message), more);

/** Encrypted and without a special port. Things in the home network cannot answer to that. */
export const isPublic = (url) => url.protocol === "https:" && !url.port;

/** Returns { res, url }, where url is the address at the end of the way. */
export async function visit(address, allowed, { headers, ...options } = {}) {
  let url = new URL(address);
  for (let hop = 0; hop < MOST_HOPS; hop++) {
    if (!allowed(url)) throw problem("it leads to an address that is not allowed", { refused: true });
    const res = await fetch(url, { ...options, redirect: "manual", headers: { "User-Agent": USER_AGENT, Referer: `${url.origin}/`, ...headers } });
    const next = res.status >= 300 && res.status < 400 && res.headers.get("location");
    if (!next) return { res, url };
    await res.body?.cancel();
    url = new URL(next, url);
  }
  throw problem("it leads in circles");
}
