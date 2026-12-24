"use client";

import { useEffect, useState } from "react";
import { Icon, PageHead, Spinner, plural, timeAgo, useToast } from "@/components/ui";
import { setApiKey } from "@/lib/apiKey";
import { useApp } from "@/lib/app";
import { lastCopy } from "@/lib/backup";
import { useExtension } from "@/lib/extension";
import { bringBack, findDeleted } from "@/lib/library";
import { own } from "@/lib/own";
import { supabase } from "@/lib/supabase";
import { DAILY_POINTS, pointsUsed } from "@/lib/youtube";

export default function Settings({ active }) {
  const { user, apiKey } = useApp();
  const toast = useToast();
  const used = active ? pointsUsed() : 0;

  async function saveYouTube(key) {
    const { error } = await supabase.from("settings").upsert({ id: user.id, user_id: user.id, youtube_api_key: key, updated_at: new Date().toISOString() });
    if (error) throw new Error("The key could not be saved. Check your internet connection.");
    setApiKey(key);
    askMorning({ action: "key", key }).catch(() => {});
  }

  return (
    <>
      <PageHead title="Settings" />
      <div className="max-w-2xl grid gap-4">
        <section className="panel p-6">
          <h2 className="heading">YouTube key</h2>
          <p className="text-muted mt-1 mb-4">For searching Shorts and channels. Make one at <Out href="https://console.cloud.google.com/apis/credentials">Google Cloud</Out>: turn on YouTube Data API v3, then create an API key.</p>
          <KeyForm label="YouTube key" saved={!!apiKey} onSave={saveYouTube} />
          {apiKey && (
            <div className="mt-4">
              <p className="small text-muted num">About {used.toLocaleString("en-US")} of {DAILY_POINTS.toLocaleString("en-US")} free points used today on this computer</p>
              <div className="bar mt-2"><i style={{ width: `${Math.min(100, (used / DAILY_POINTS) * 100)}%` }} /></div>
            </div>
          )}
        </section>

        <Morning apiKey={apiKey} active={active} />

        <Copies userId={user.id} active={active} />

        <Extension />
      </div>
    </>
  );
}

async function askMorning(body) {
  const res = await own("/api/morning", body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const answer = await res.json().catch(() => null);
  if (!answer) throw new Error("This did not work. The reason is in the black window.");
  if (!res.ok) throw Object.assign(new Error(answer.error), { answer });
  return answer;
}

/** What is going viral, every morning at 6:00. */
function Morning({ apiKey, active }) {
  const toast = useToast();
  const [now, setNow] = useState(null); // { on, phone, last }
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    if (active) askMorning().then(setNow, () => {});
  }, [active]);

  async function ask(body, message) {
    setBusy(body.action);
    try {
      const answer = await askMorning(body);
      setNow(answer);
      toast(message(answer));
    } catch (err) {
      if (err.answer) setNow(err.answer);
      toast(err.message, true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="heading">Morning message</h2>
          <p className="text-muted mt-1">Every day at 6:00: which Shorts of your rivals are taking off, and which other ranking videos go viral.</p>
        </div>
        <button className={`btn ${now?.on ? "" : "btn-main"}`} disabled={!now || !!busy || (!now.on && !apiKey)} onClick={() => ask(now.on ? { action: "off" } : { action: "on", key: apiKey }, (a) => (a.on ? "On. The first message comes at 6:00." : "The morning message is off."))}>
          {["on", "off"].includes(busy) && <Spinner />}{now?.on ? "Turn off" : "Turn on"}
        </button>
      </div>
      {now?.on && (
        <>
          <p className="small text-muted mt-3">It shows on this PC, also when RankFlow is closed. If the PC sleeps and is plugged in, it wakes up for it. If it is off or on battery, the message comes when you use it again. For this, your YouTube key is also kept on this PC until you turn it off.</p>
          <div className="border-t border-line mt-5 pt-5">
            <h3 className="font-bold">On your phone too</h3>
            {now.phone ? (
              <>
                <ol className="text-muted mt-2 grid gap-1 list-decimal pl-5">
                  <li>Install the free app <Out href="https://ntfy.sh/#subscribe-phone">ntfy</Out> on your phone.</li>
                  <li>Tap the plus in the app and type this name:</li>
                </ol>
                <div className="flex gap-2 mt-3">
                  <input className="field font-mono !text-[14px]" readOnly aria-label="Name for the phone app" value={now.phone} onFocus={(e) => e.target.select()} />
                  <button className="btn" disabled={!!busy} onClick={() => ask({ action: "phone", on: false }, () => "Your phone gets no more messages.")}>Stop</button>
                </div>
                <p className="small text-muted mt-2">Anyone who knows this name can read the messages, so keep it to yourself. They only contain public video titles and links.</p>
              </>
            ) : (
              <button className="btn mt-3" disabled={!!busy} onClick={() => ask({ action: "phone", on: true }, () => "Now follow the two steps.")}>{busy === "phone" ? <Spinner /> : <Icon name="plus" />}Set up my phone</button>
            )}
          </div>
          <div className="border-t border-line mt-5 pt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button className="btn" disabled={!!busy} onClick={() => ask({ action: "send" }, (a) => `Sent to ${a.sent.join(" and ")}.`)}>{busy === "send" ? <Spinner /> : <Icon name="play" size={16} />}Send one now</button>
            {now.last && <p className={`small flex-1 min-w-48 ${now.last.error ? "text-bad" : "text-muted"}`}>{now.last.error ? `The last one failed: ${now.last.error}` : `Last one ${timeAgo(now.last.at)}: ${now.last.items.map((i) => i.topic).join(", ")}`}</p>}
          </div>
        </>
      )}
    </section>
  );
}

const dayText = (day) => (day === new Date().toLocaleDateString("en-CA") ? "today" : new Date(`${day}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" }));

/** The library is copied to this PC every day. Deleted things come back from there. */
function Copies({ userId, active }) {
  const toast = useToast();
  const [last, setLast] = useState(null);
  const [deleted, setDeleted] = useState(null);
  const [busy, setBusy] = useState(null); // "look", "all" or the id of a topic

  useEffect(() => {
    if (active) lastCopy(userId).then(setLast, () => {});
  }, [active, userId]);

  async function work(what, start) {
    setBusy(what);
    try { await start(); } catch (err) { toast(err.message, true); }
    setBusy(null);
  }
  const look = () => work("look", async () => setDeleted(await findDeleted(userId)));
  const back = (what, list) => work(what, async () => {
    await bringBack(list);
    setDeleted(deleted.filter((t) => !list.includes(t)));
    toast(list.length === 1 ? `"${list[0].topic_name}" is in your library again.` : `${plural(list.length, "topic")} are in your library again.`);
  });

  return (
    <section className="panel p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="heading">Copy of your library</h2>
          <p className="text-muted mt-1">Once a day, all topics and links are copied to this PC. What was deleted can be brought back for 30 days.</p>
        </div>
        <button className="btn" disabled={!!busy} onClick={look}>{busy === "look" && <Spinner />}Show deleted</button>
      </div>
      <p className="small text-muted mt-3 num">{last ? `Last copy ${last.day === new Date().toLocaleDateString("en-CA") ? "" : "on "}${dayText(last.day)}: ${plural(last.topics, "topic")} with ${plural(last.clips, "clip")}.` : "The first copy is made a moment after RankFlow opens."}</p>
      {deleted && !deleted.length && <p className="note mt-4">Nothing is missing. Everything from the copies is in your library.</p>}
      {deleted?.length > 0 && (
        <div className="border-t border-line mt-5 pt-3">
          <ul className="max-h-80 overflow-y-auto pr-2">
            {deleted.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 py-2">
                <span className="min-w-0"><span className="block font-semibold truncate">{t.topic_name}</span><span className="small text-muted num">{plural(t.clips.length, "clip")}{t.gone ? "" : " of this topic"}, last there {dayText(t.day) === "today" ? "today" : `on ${dayText(t.day)}`}</span></span>
                <button className="btn btn-small" disabled={!!busy} onClick={() => back(t.id, [t])}>{busy === t.id && <Spinner />}Bring back</button>
              </li>
            ))}
          </ul>
          {deleted.length > 1 && <button className="btn mt-3" disabled={!!busy} onClick={() => back("all", deleted)}>{busy === "all" && <Spinner />}Bring back all {deleted.length}</button>}
        </div>
      )}
    </section>
  );
}

/** The save buttons. They connect by themselves, the key is only for when that fails. */
function Extension() {
  const { state, key, newest, folder, error } = useExtension();
  const toast = useToast();
  return (
    <section className="panel p-6">
      <h2 className="heading">Save buttons in Chrome</h2>
      <p className={`mt-1 ${state === "connected" ? "text-good" : "text-muted"}`}>
        {{ connected: `Connected, version ${newest}.`, updating: "Being updated.", old: "There is a new version. The Library page shows what to do.", missing: "Not connected yet. The Library page shows what to do." }[state] || "Looking for the extension."}
      </p>
      {error && <p className="small text-bad mt-2">{error}</p>}
      <details className="mt-4 small text-muted">
        <summary className="w-max hover:text-text">Connect by hand</summary>
        <p className="mt-3">The extension is in {folder}. Paste this Sync Key into it. Keep the key to yourself.</p>
        <div className="flex gap-2 mt-3">
          <input className="field font-mono !text-[13px]" type="password" readOnly aria-label="Sync Key" value={key || ""} />
          <button className="btn" disabled={!key} onClick={() => navigator.clipboard.writeText(key).then(() => toast("Sync Key copied."))}><Icon name="copy" />Copy</button>
        </div>
      </details>
    </section>
  );
}

const Out = ({ href, children }) => <a className="text-text underline underline-offset-4 decoration-line hover:decoration-mark" href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

function KeyForm({ label, saved, onSave }) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function save(next) {
    setBusy(true);
    setProblem("");
    try {
      await onSave(next);
      setValue("");
      toast("Key saved.");
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); save(value.trim()); }}>
      <input className="field !w-0 flex-1" type="password" autoComplete="off" aria-label={label} placeholder={saved ? "Saved. Paste a new key to change it" : "Paste the key"} value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="btn btn-main" disabled={!value.trim() || busy}>{busy && <Spinner />}Save</button>
      {problem && <p className="note note-bad w-full" role="alert">{problem}</p>}
    </form>
  );
}
