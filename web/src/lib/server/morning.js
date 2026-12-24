// Every morning at 6:00: what is going viral, as a message on this PC and on the
// phone. Windows starts scripts/morning.mjs, which asks this file to do the work.
import { execFile } from "child_process";
import { randomInt } from "crypto";
import { rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { promisify } from "util";
import { pickMorning } from "@/lib/insights";
import { fetchMarket, fetchUploads } from "@/lib/market";
import { formatViews } from "@/lib/numbers";
import { pointsDay } from "@/lib/youtube";
import { log } from "./log";
import { readStore, writeStore } from "./store";

const run = promisify(execFile);
const SCRIPTS = path.join(/* turbopackIgnore: true */ process.cwd(), "..", "scripts");
const TASK = process.env.RANKFLOW_TASK || "RankFlow morning message";
const PHONE = "https://ntfy.sh"; // free, needs no account
const HOUR = 36e5;
export const TIME = "06:00";

globalThis.rankflowTell ??= log;

// { on, key, phone, last: { at, title, items, error } }. The key never leaves this PC.
const read = () => readStore("morning", {});
const change = async (next) => { const all = { ...(await read()), ...next }; await writeStore("morning", all); return all; };

/** What the Settings page shows. */
export async function status() {
  const { on = false, phone = null, last = null } = await read();
  return { on, phone, last, time: TIME };
}

const powershell = (args, options) => run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], { windowsHide: true, timeout: 60000, ...options });

export async function turnOn(key) {
  // The names go in as settings of the program, so nothing in them can be read as a command
  await powershell(["-File", path.join(SCRIPTS, "morning-task.ps1"), "-Name", TASK, "-Node", process.execPath, "-Script", path.join(SCRIPTS, "morning.mjs"), "-At", TIME])
    .catch((err) => { log("Morning", err.stderr || err.message, "bad"); throw new Error("Windows did not accept the 6:00 task. The reason is in the black window."); });
  await change({ on: true, key });
  log("Morning", `on, every day at ${TIME}`, "good");
}

export async function turnOff() {
  await powershell(["-File", path.join(SCRIPTS, "morning-task.ps1"), "-Name", TASK, "-Remove"]).catch((err) => log("Morning", err.stderr || err.message, "warn"));
  await change({ on: false, key: undefined });
  log("Morning", "off");
}

export const newKey = async (key) => { if ((await read()).on) await change({ key }); };

const WORDS = "apple bear bird boat book bread cake cat chair cloud coin corn crab desk dog door duck fire fish frog gold grape green hat hill horse ice jam king kite lake lamp leaf lemon lion mango milk moon mouse nest ocean owl paint panda pearl piano plum rain ring river road rose salt sand shark ship silver snow star stone sun tiger tree wind wolf zebra".split(" ");
const word = () => WORDS[randomInt(WORDS.length)];

/** A name that is easy to type on a phone and hard to guess. */
export const phone = (on) => change({ phone: on ? `rankflow-${word()}-${word()}-${word()}-${randomInt(1000, 10000)}` : null });

/** Finds what is going viral, saves it for the pages, and sends the message. */
export async function sendMorning(givenKey, { tellFailure = false } = {}) {
  globalThis.rankflowPoints = 0;
  const settings = await read();
  const key = givenKey || settings.key;
  try {
    if (!key) throw new Error("There is no YouTube key. Turn the morning message off and on again.");
    const [channels, uploads, searches] = await Promise.all([readStore("channels", []), readStore("uploads", {}), readStore("searches", {})]);
    const fresh = (days) => Date.now() - (searches[days]?.at || 0) < 6 * HOUR;
    const old = channels.filter((c) => !(Date.now() - uploads[c.id]?.at < HOUR));
    // 3 days is for this message, 30 days is what the Today page needs
    const [rivals, now, month] = await Promise.allSettled([
      old.length ? fetchUploads(old, uploads, key) : { stats: {}, uploads: {} },
      ...[3, 30].map((days) => (fresh(days) ? { found: searches[days] } : fetchMarket(days, key).then(({ found }) => ({ found: { at: Date.now(), ...found }, isNew: true })))),
    ]);
    const failed = [rivals, now, month].find((r) => r.status === "rejected");
    if (rivals.status === "rejected" && now.status === "rejected") throw failed.reason;
    if (failed) log("Morning", failed.reason.message, "warn");

    const allUploads = { ...uploads, ...rivals.value?.uploads };
    if (rivals.value) {
      await writeStore("channels", (await readStore("channels", [])).map((c) => ({ ...c, ...rivals.value.stats[c.id] })));
      await writeStore("uploads", { ...(await readStore("uploads", {})), ...rivals.value.uploads });
    }
    const newOnes = Object.fromEntries([[3, now], [30, month]].filter(([, r]) => r.value?.isNew).map(([days, r]) => [days, r.value.found]));
    if (Object.keys(newOnes).length) await writeStore("searches", { ...(await readStore("searches", {})), ...newOnes });
    if (newOnes[30]) await writeStore("today", { ...(await readStore("today", null)), day: new Date().toLocaleDateString("en-CA"), at: Date.now() });

    const items = pickMorning({ channels, uploads: allUploads, search: now.value?.found }).filter(isVideo);
    if (!items.length) throw new Error("Nothing is clearly going viral this morning.");
    const title = "Going viral this morning";
    await change({ last: { at: Date.now(), title, items, error: null } });
    const sent = await send({ title, items, phone: settings.phone });
    log("Morning", `sent to ${sent.join(" and ")}: ${items.map((i) => i.topic).join(", ")}`, "good");
    return { items, sent };
  } catch (err) {
    log("Morning", err.message, "bad");
    await change({ last: { at: Date.now(), title: "", items: [], error: err.message } });
    if (tellFailure) await toast("No morning message today", [{ say: err.message, url: "http://localhost:3000/#settings" }]).catch(() => {});
    throw err;
  } finally {
    // The pages show how many of today's points are used
    const today = await readStore("today", null), day = pointsDay();
    if (globalThis.rankflowPoints) await writeStore("today", { ...today, points: { day, used: globalThis.rankflowPoints + (today?.points?.day === day ? today.points.used : 0) } });
  }
}

const days = (n) => `${n} day${n === 1 ? "" : "s"}`;
const speed = (i) => (i.rival ? `+${formatViews(i.perDay)} a day` : `${formatViews(i.views)} in ${days(i.days)}`);
const isVideo = (i) => i.url?.startsWith("https://www.youtube.com/"); // the message opens these links with one click
const line = (i) => `${i.topic}: ${speed(i)} (${i.channel})${i.made ? `. You made this ${days(i.made)} ago` : ""}`;

async function send({ title, items, phone: name }) {
  const rivals = items.filter((i) => i.rival), others = items.filter((i) => !i.rival);
  const block = (head, list) => (list.length ? `${head}\n${list.map((i, n) => `${n + 1}. ${line(i)}\n${i.url}`).join("\n")}` : "");
  const ways = [
    ["your PC", toast(title, items)],
    ...(name ? [["your phone", toPhone({ topic: name, title, message: [block("YOUR RIVALS", rivals), block("OTHER RANKING VIDEOS", others)].filter(Boolean).join("\n\n"), click: items[0].url })]] : []),
  ];
  const results = await Promise.allSettled(ways.map(([, work]) => work));
  results.forEach((r, i) => { if (r.status === "rejected") log("Morning", `${ways[i][0]}: ${r.reason.message}`, "bad"); });
  const sent = ways.filter((_, i) => results[i].status === "fulfilled").map(([where]) => where);
  if (!sent.length) throw new Error("The message could not be sent. The reason is in the black window.");
  return sent;
}

async function toPhone(message) {
  const res = await fetch(PHONE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`ntfy.sh answered with error ${res.status}.`);
}

/** A Windows notification. It stays on the screen until it is closed. */
async function toast(title, items) {
  const safe = (text) => String(text).replace(/[\x00-\x1f]/g, " ").replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // The best one of the rivals and of the others first, because only three fit
  const best = [items.find((i) => i.rival), items.find((i) => !i.rival), ...items].filter((i, n, all) => i && all.indexOf(i) === n).slice(0, 3);
  const file = path.join(tmpdir(), `rankflow-${process.pid}-${Date.now()}.xml`);
  await writeFile(file, `<toast scenario="reminder" activationType="protocol" launch="${safe(best[0].url)}"><visual><binding template="ToastGeneric"><text>${safe(title)}</text><text>${best.map((i, n) => safe(i.say || `${n + 1}. ${i.topic}: ${speed(i)}`)).join("&#10;")}</text></binding></visual><actions>${best.filter((i) => !i.say).map((i, n) => `<action content="Watch ${n + 1}" activationType="protocol" arguments="${safe(i.url)}"/>`).join("")}<action content="Close" activationType="system" arguments="dismiss"/></actions></toast>`);
  try {
    await powershell(["-File", path.join(SCRIPTS, "toast.ps1"), "-File", file]);
  } catch (err) {
    throw new Error(err.stderr?.trim() || err.message);
  } finally {
    rm(file, { force: true }).catch(() => {});
  }
}
