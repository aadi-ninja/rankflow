// Keeps Google Vision free. Google gives 1,000 searches a month and charges
// after that, so RankFlow stops at 900. On purpose there is no setting for it.
import { log } from "./log";
import { readStore, writeStore } from "./store";

export const LIMIT = 900;
const ADDRESS = "https://vision.googleapis.com/v1/images:annotate";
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
    log("Google", `picture search ${now.used + 1} of ${LIMIT} this month`);
    return now.used + 1;
  });
}

/** Things people copy by mistake, because Google shows them on the same page. */
function wrongKind(key) {
  if (/\.apps\.googleusercontent\.com$/.test(key)) return "This is an OAuth client ID, not an API key. In Google Cloud press Create credentials, then choose API key, the first one in the list.";
  if (/^GOCSPX-/.test(key)) return "This is an OAuth client secret, not an API key. In Google Cloud press Create credentials, then choose API key, the first one in the list.";
  if (!/^[\w.-]{30,}$/.test(key)) return "This does not look like an API key. Copy it again with the copy button next to the key in Google Cloud.";
  return null;
}
export const isUsable = (key) => !!key && !wrongKind(key);

/** What a refusal from Google means, in plain words. */
export function explain(error) {
  const reason = error?.details?.find((d) => d.reason)?.reason || "";
  if (reason === "API_KEY_INVALID") return "Google does not know this key. Copy it again from Credentials in Google Cloud.";
  if (reason === "SERVICE_DISABLED") return "The Cloud Vision API is not turned on in the project of this key. Turn it on, wait two minutes and try again.";
  if (reason === "API_KEY_SERVICE_BLOCKED") return "This key is not allowed to use the Cloud Vision API. Open the key in Google Cloud and add it under API restrictions.";
  if (/^API_KEY_.*_BLOCKED$/.test(reason)) return "This key only works for certain websites or programs. Open the key in Google Cloud and set Application restrictions to None.";
  if (reason === "ACCESS_DENIED" || reason === "CONSUMER_SUSPENDED") return "Google knows this key, but blocks the account it belongs to. Open Billing in Google Cloud and look for a red bar that asks you to verify the account.";
  if (reason === "BILLING_DISABLED" || /billing/i.test(error?.message)) return "Google has not opened your account yet. Finish the check in the red bar on the Billing page in Google Cloud. RankFlow stays inside the free searches.";
  return error?.message || "Google did not answer. Try again.";
}

export async function askGoogle(key, requests) {
  const res = await fetch(ADDRESS, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify({ requests }),
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  const body = await res?.json().catch(() => null);
  const reason = body?.error?.details?.find((d) => d.reason)?.reason;
  if (!res) log("Google", "did not answer", "bad");
  else if (!res.ok && (reason || requests.length)) log("Google", `refused: ${res.status} ${reason || ""} ${body?.error?.message || ""}`, "bad");
  return { ok: !!res?.ok, status: res?.status, body };
}

/**
 * Says what is wrong with a key. Sends no picture, so it is not a search.
 * keep: the key itself is right and works once the account at Google is ready.
 */
export async function checkKey(key) {
  const wrong = wrongKind(key);
  if (wrong) return { problem: wrong };
  const { ok, status, body } = await askGoogle(key, []);
  // Google may dislike the empty question, but that means it accepted the key
  if (ok || (body?.error?.status === "INVALID_ARGUMENT" && !body.error.details?.some((d) => d.reason))) return {};
  return { problem: explain(body?.error), keep: status === 403 };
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
