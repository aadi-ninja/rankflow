// Questions to a site that can wait: lost pictures, numbers and comments. They only go out
// while no download needs the site, and the newest one goes first. A question that was not
// asked again within a minute is dropped, because nobody waits for it any more. A site that
// refuses is left alone for a while.
import { inLine } from "./lanes";
import { log } from "./log";

const BREAK_MS = 18e5;
const FORGET_MS = 60000;
const MOST_TRIES = 3;
const SECONDS = { TikTok: 1.4, Instagram: 3 }; // for one question, see laterGapMs in lanes.js

// waiting: site -> Map of question -> { area, find, asked }. asking: the questions that are underway
const state = (globalThis.rankflowLookups ??= { waiting: new Map(), asking: new Set(), breakUntil: new Map(), failed: new Map() });

/**
 * Puts a question in line, and says in how many seconds to come back. 0 means no answer will
 * come. "find" keeps the answer itself and returns what the black window shows. It fails with
 * "gone" if the post is not there any more, and with "refused" if the site wants to be left alone.
 */
export function lookUp(site, name, area, find) {
  if (state.asking.has(name)) return 1;
  if (state.breakUntil.get(site) > Date.now() || state.failed.get(name) >= MOST_TRIES) return 0;
  if (!state.waiting.has(site)) state.waiting.set(site, new Map());
  const list = state.waiting.get(site);
  const known = [...list.keys()].indexOf(name);
  const before = known < 0 ? 0 : list.size - known - 1; // questions that will be asked first
  list.delete(name);
  list.set(name, { area, find, asked: Date.now() });
  if (known < 0) inLine(site, () => askNewest(site, list), { later: true });
  return Math.min(15, Math.ceil(1.5 + before * (SECONDS[site] || 0)));
}

/** The answer came in another way. */
export const stopLooking = (name) => state.waiting.forEach((list) => list.delete(name));

/** Runs work that brings the answer along the way, so the question does not go out in the meantime. */
export async function withAnswer(name, work) {
  stopLooking(name);
  state.asking.add(name);
  try {
    return await work();
  } finally {
    state.asking.delete(name);
  }
}

async function askNewest(site, list) {
  await null; // a page asks all its questions at once, and only the last one is the newest
  for (const [name, { asked }] of list) if (Date.now() - asked > FORGET_MS) list.delete(name);
  const [name, { area, find } = {}] = [...list].at(-1) || [];
  if (!name) return;
  list.delete(name);
  state.asking.add(name);
  try {
    log(area, `${name}: ${await find()}`, "quiet");
  } catch (err) {
    if (err.gone) return log(area, `${name}: the post is gone`, "quiet");
    state.failed.set(name, (state.failed.get(name) || 0) + 1);
    if (err.refused) {
      state.breakUntil.set(site, Date.now() + BREAK_MS);
      list.clear();
    }
    log(area, `${name}: not found, ${err.message}${err.refused ? `. ${site} wants a break, so everything that can wait does so for half an hour` : ""}`, "warn");
  } finally {
    state.asking.delete(name);
  }
}
