// The part of the extension that talks to RankFlow's database.
// It has no login: every call carries the key of the user, and the database only
// does what its functions (database/2-team.sql) allow for that key.

importScripts("before-team.js");

// The address and the public key of the Supabase project. Both are meant to be public.
const SUPABASE_URL = "https://lphcllxmzvyklvulcswc.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxwaGNsbHhtenZ5a2x2dWxjc3djIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMxMTEwMTAsImV4cCI6MjA4ODY4NzAxMH0.xwgjb5bgrNKQzbKRDI-hQua0Ro-QXr1NUoDoDynCCJk";
const RANKFLOW = "http://localhost:3000/*";

const VERSION = chrome.runtime.getManifest().version;

// The key is for this part and the popup only, not for the scripts inside the video sites
chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
const read = async (name) => (await chrome.storage.local.get(name))[name];

async function ask(path, method = "GET", body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new Error("No internet connection"); });
  if (res.ok) return res.json();
  const problem = await res.json().catch(() => ({}));
  const message = problem.code === "22P02" ? "This Sync Key is not right" : problem.message || `The database did not answer (${res.status})`;
  throw Object.assign(new Error(message), { code: problem.code });
}

async function call(name, args = {}) {
  const key = await read("syncKey");
  if (!key) throw new Error("Open RankFlow once to connect");
  try {
    return await ask(`rpc/${name}`, "POST", { p_key: key, ...args });
  } catch (err) {
    if (err.code !== "PGRST202") throw err; // this one means that the function is not there
    return TABLES[name](key, args);
  }
}

// ── Topics and clips ──

async function openTopic({ id, topic_name, created_at }) {
  const activeSession = { id, topic_name, created_at };
  await chrome.storage.local.set({ activeSession });
  tellPages({ type: "SESSION_STARTED", session: activeSession });
  return activeSession;
}

async function closeTopic() {
  await chrome.storage.local.remove("activeSession");
  tellPages({ type: "SESSION_ENDED" });
}

// The picture links of these sites stop working after a few days
const RUNS_OUT = /^https:\/\/[^/]+\.(tiktokcdn(-us|-eu)?\.com|cdninstagram\.com|fbcdn\.net)\//;

/** A small copy of the picture, to keep in the database. Links that last are kept as they are. */
async function small(picture) {
  if (!/^data:/.test(picture) && !RUNS_OUT.test(picture)) return picture || null;
  try {
    const answer = await fetch(picture, { signal: AbortSignal.timeout(4000) });
    const image = await createImageBitmap(await answer.blob());
    const size = Math.min(1, 360 / image.width);
    const canvas = new OffscreenCanvas(Math.round(image.width * size), Math.round(image.height * size));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.72 });
    const made = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return picture.startsWith("data:") && picture.length < made.length ? picture : made;
  } catch {
    return picture;
  }
}

async function activeId() {
  const topic = await read("activeSession");
  if (!topic) throw new Error("Pick a topic first");
  return topic.id;
}

// ── RankFlow's own page (content-rankflow.js) ──

/** The page gives the key of whoever is signed in, and says which version is the newest. */
async function meetPage({ key, account, newest }) {
  if (newest && isNewer(newest, VERSION) && (await read("triedUpdate")) !== newest) {
    // The files in the folder are newer than this. Starting again reads them.
    await chrome.storage.local.set({ triedUpdate: newest });
    setTimeout(() => chrome.runtime.reload(), 300);
    return { updating: true };
  }
  if (!key) return {};
  const [oldKey, oldAccount] = [await read("syncKey"), await read("account")];
  if (oldKey !== key || oldAccount !== account) {
    await chrome.storage.local.set({ syncKey: key, account });
    if (oldAccount && oldAccount !== account) await closeTopic(); // somebody else signed in
  }
  await call("ext_link");
  return { linked: true };
}

function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const i = x.findIndex((n, at) => n !== (y[at] || 0));
  return i >= 0 && x[i] > (y[i] || 0);
}

// Scripts only start on pages that open after them, so an open RankFlow loads again
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: RANKFLOW })) chrome.tabs.reload(tab.id);
});

// ── Messages from the popup and the pages ──

const ANSWERS = {
  PAGE: meetPage,
  LINK_ACCOUNT: () => call("ext_link"),
  GET_SESSION: async () => (await read("activeSession")) || null,
  GET_TOPICS: () => call("ext_topics"),
  CREATE_SESSION: async ({ topicName }) => openTopic((await call("ext_start_session", { p_topic: topicName }))[0]),
  OPEN_TOPIC: ({ topic }) => openTopic(topic),
  END_SESSION: async () => {
    // A topic of somebody else stays as it is, only this browser stops adding to it
    await call("ext_end_session", { p_session: await activeId() }).catch(() => {});
    await closeTopic();
    return { success: true };
  },
  SAVE_CLIP: async ({ clip, topicId }) => (await call("ext_save_clip", {
    p_session: topicId || await activeId(), p_url: clip.url, p_title: clip.title, p_platform: clip.platform,
    p_thumbnail: await small(clip.thumbnailUrl), p_views: Math.round(clip.viewCount || 0),
  }))[0],
  DELETE_CLIP: async ({ clipId }) => {
    if (!(await call("ext_delete_clip", { p_clip: clipId }))) throw new Error("This clip is already gone");
    return { success: true };
  },
  GET_RECENT_CLIPS: async () => call("ext_recent_clips", { p_session: await activeId() }),
};

/** The popup may ask everything, RankFlow's page and the video sites only what they need. */
function mayAsk(type, { origin }) {
  if (origin === location.origin) return Object.hasOwn(ANSWERS, type);
  if (origin === "http://localhost:3000") return type === "PAGE";
  return ["GET_SESSION", "SAVE_CLIP", "DELETE_CLIP"].includes(type);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!mayAsk(msg.type, sender)) return false;
  ANSWERS[msg.type](msg).then(sendResponse, (err) => sendResponse({ error: err.message }));
  return true; // the answer comes later
});

async function tellPages(message) {
  for (const tab of await chrome.tabs.query({ url: ["tiktok", "youtube", "instagram", "reddit", "facebook"].map((site) => `https://*.${site}.com/*`) })) {
    chrome.tabs.sendMessage(tab.id, message).catch(() => {});
  }
}
