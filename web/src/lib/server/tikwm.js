// TikWM knows TikTok videos without a login. It answers one question per second. Everything
// that asks it waits in the line for TikTok in lanes.js, and here its second try does too.
import { USER_AGENT, problem } from "./visit";

const GAP_MS = 1150;
const MOST_TRIES = 3; // when two questions still come too close together
const gate = (globalThis.rankflowTikWM ??= { next: 0 });

/** What TikWM says about a TikTok video. "more" is for example "&hd=1". */
export const askTikWM = (link, more = "") => ask(`?url=${encodeURIComponent(link)}${more}`);

/** The comments of a TikTok video: [{ text, likes }] */
export async function tikTokComments(link) {
  const { comments } = await ask(`comment/list/?url=${encodeURIComponent(link)}&count=50&cursor=0`);
  return (comments || []).map((c) => ({ text: c.text || "", likes: c.digg_count || 0 }));
}

async function ask(question) {
  for (let tries = 1; ; tries++) {
    const wait = gate.next - Date.now();
    gate.next = Math.max(gate.next, Date.now()) + GAP_MS;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const res = await fetch(`https://www.tikwm.com/api/${question}`, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
    const { data, msg } = await res.json().catch(() => { throw problem(`TikWM answered with error ${res.status}`, { refused: [403, 429, 503].includes(res.status) }); });
    if (data) return data;
    if (tries === MOST_TRIES || !/limit/i.test(msg)) throw problem(msg || "no answer", { gone: /parsing/i.test(msg) });
  }
}
