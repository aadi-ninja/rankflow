// Keeps Google Vision free. Google gives 1,000 searches a month and charges
// after that, so RankFlow stops at 900. On purpose there is no setting for it.
import { readStore, writeStore } from "./store";

export const LIMIT = 900;
const KEEP = 400; // answers that are remembered, so the same picture is never paid for twice
const KEEP_DAYS = 30;

// The month in California, where Google counts
const month = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }).slice(0, 7);

async function counter() {
  const now = month();
  const saved = await readStore("vision", { month: now, used: 0 });
  // An unreadable count must never look like zero
  if (!/^\d{4}-\d\d$/.test(saved?.month) || !Number.isInteger(saved.used) || saved.used < 0) throw new Error("The count is not readable.");
  return saved.month >= now ? saved : { month: now, used: 0 };
}

/** Searches used this month, or null if that is not known. */
export const visionUsed = () => counter().then((c) => c.used, () => null);

const state = (globalThis.rankflowVision ??= { last: Promise.resolve() });
const inTurn = (work) => (state.last = state.last.catch(() => {}).then(work));

/** Counts one search. Call it before asking Google: when it throws, do not ask. */
export function countSearch() {
  return inTurn(async () => {
    const now = await counter().catch(() => {
      throw new Error("RankFlow cannot read how many free searches are used, so it does not ask Google. Use Google Lens for now.");
    });
    if (now.used >= LIMIT) throw new Error(`All ${LIMIT} free searches of this month are used. RankFlow stopped, so nothing costs money. Google Lens still works.`);
    await writeStore("vision", { month: now.month, used: now.used + 1 });
    return now.used + 1;
  });
}

const answers = () => readStore("vision-answers", {}).catch(() => ({}));

export async function savedAnswer(name) {
  const found = (await answers())[name];
  return found && Date.now() - found.at < KEEP_DAYS * 864e5 ? found.answer : null;
}

export function saveAnswer(name, answer) {
  return inTurn(async () => {
    const all = Object.entries({ ...(await answers()), [name]: { at: Date.now(), answer } });
    await writeStore("vision-answers", Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, KEEP)));
  });
}
