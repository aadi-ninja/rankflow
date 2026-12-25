// The window that opens with a click on the RankFlow icon in Chrome.
const $ = (id) => document.getElementById(id);

async function ask(type, more) {
  const answer = await chrome.runtime.sendMessage({ type, ...more });
  if (answer?.error) throw new Error(answer.error);
  return answer;
}

let errorTimer;
function showError(err) {
  $("error").textContent = err.message;
  $("error").hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => { $("error").hidden = true; }, 6000);
}

/** Runs work with the button switched off, and shows what went wrong. */
async function busy(button, work) {
  button.disabled = true;
  try { await work(); } catch (err) { showError(err); }
  button.disabled = false;
}

const show = (name) => ["connect", "choose", "again", "collecting"].forEach((id) => { $(id).hidden = id !== name; });
const make = (tag, text, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
const clips = (n) => `${n} clip${n === 1 ? "" : "s"}`;

function showTopic(topic) {
  show("collecting");
  $("topic").textContent = topic.topic_name;
  loadRecent();
}

async function loadRecent() {
  try {
    const list = await ask("GET_RECENT_CLIPS");
    $("count").textContent = list[0]?.total || 0;
    $("recent").replaceChildren(...list.map((clip) => {
      const row = make("li", "", "clip");
      row.append(make("span", clip.title || "Untitled"));
      if (clip.may_delete) {
        const remove = make("button", "✕");
        remove.title = "Delete this clip";
        remove.addEventListener("click", () => busy(remove, async () => { await ask("DELETE_CLIP", { clipId: clip.id }); await loadRecent(); }));
        row.append(remove);
      }
      return row;
    }));
  } catch (err) {
    showError(err);
  }
}

let topics = [];

async function showChoose() {
  show("choose");
  $("new-topic").focus();
  try {
    topics = await ask("GET_TOPICS");
    $("topics").replaceChildren(...topics.map((topic) => {
      const row = make("li", ""), button = make("button", "");
      button.append(make("span", topic.topic_name), make("span", topic.by_name ? `${topic.by_name}, ${clips(topic.clips)}` : clips(topic.clips), "quiet"));
      button.addEventListener("click", () => busy(button, () => openOrAsk(topic)));
      row.append(button);
      return row;
    }));
    findTopics();
  } catch (err) {
    showError(err);
  }
}

const sameName = (name) => topics.find((t) => t.topic_name.toLowerCase() === name.toLowerCase());

/** A name that is still free: "snow" becomes "snow 2", and "snow 2" becomes "snow 3". */
function freeName(name) {
  const before = name.replace(/ \d+$/, "");
  const start = before !== name && sameName(before) ? before : name;
  let n = 2;
  while (sameName(`${start} ${n}`)) n++;
  return `${start} ${n}`;
}

/** Opens a topic. One from another day with clips in it may be meant for another video, so that one is asked about first. */
async function openOrAsk(topic) {
  const made = new Date(topic.created_at), now = new Date();
  if (!topic.clips || made.toDateString() === now.toDateString()) return showTopic(await ask("OPEN_TOPIC", { topic }));
  const day = made.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: made.getFullYear() === now.getFullYear() ? undefined : "numeric" });
  const topicName = freeName(topic.topic_name);
  $("again-name").textContent = `"${topic.topic_name}" is an older topic`;
  $("again-text").textContent = `It already has ${clips(topic.clips)}. ${topic.by_name || "You"} started it on ${day}.`;
  $("again-new").textContent = `Your new clips stay separate, in "${topicName}".`;
  $("start-new").onclick = () => busy($("start-new"), async () => showTopic(await ask("CREATE_SESSION", { topicName })));
  $("add-to-it").onclick = () => busy($("add-to-it"), async () => showTopic(await ask("OPEN_TOPIC", { topic })));
  show("again");
  $("start-new").focus();
}

/** While a name is typed, only the topics with these words stay in the list. */
function findTopics() {
  const words = $("new-topic").value.toLowerCase().split(/\s+/);
  const rows = [...$("topics").children];
  rows.forEach((row, i) => { row.hidden = !words.every((word) => `${topics[i].topic_name} ${topics[i].by_name || ""}`.toLowerCase().includes(word)); });
  $("topics-title").hidden = rows.every((row) => row.hidden);
}

/** After an update the files in the folder are newer than what Chrome has running. */
async function updated() {
  const { version } = await (await fetch("manifest.json", { cache: "no-store" })).json();
  if (version === chrome.runtime.getManifest().version) return false;
  document.body.replaceChildren(make("p", "RankFlow was updated. Click the icon again."));
  setTimeout(() => chrome.runtime.reload(), 900);
  return true;
}

async function start() {
  if (await updated()) return;
  const { syncKey } = await chrome.storage.local.get("syncKey");
  if (!syncKey) return show("connect");
  const topic = await ask("GET_SESSION");
  if (topic?.id) showTopic(topic);
  else showChoose();
}

$("open-rankflow").addEventListener("click", () => chrome.tabs.create({ url: "http://localhost:3000" }));
$("key-form").addEventListener("submit", (e) => {
  e.preventDefault();
  busy(e.submitter, async () => {
    await chrome.storage.local.set({ syncKey: $("key").value.trim() });
    try { await ask("LINK_ACCOUNT"); } catch (err) { await chrome.storage.local.remove("syncKey"); throw err; }
    await start();
  });
});
$("new-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const topicName = $("new-topic").value.trim();
  if (!topicName) return;
  busy(e.submitter, async () => {
    const topic = sameName(topicName); // it is there already
    if (topic) await openOrAsk(topic);
    else showTopic(await ask("CREATE_SESSION", { topicName }));
    $("new-topic").value = "";
    findTopics();
  });
});
$("new-topic").addEventListener("input", findTopics);
$("again-back").addEventListener("click", () => { show("choose"); $("new-topic").focus(); });
$("done").addEventListener("click", () => busy($("done"), async () => { await ask("END_SESSION"); showChoose(); }));

start().catch(showError);
