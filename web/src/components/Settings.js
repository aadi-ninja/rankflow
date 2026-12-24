"use client";

import { useEffect, useState } from "react";
import { Icon, PageHead, Spinner, timeAgo, useToast } from "@/components/ui";
import { setApiKey } from "@/lib/apiKey";
import { useApp } from "@/lib/app";
import { supabase } from "@/lib/supabase";
import { DAILY_POINTS, pointsUsed } from "@/lib/youtube";

export default function Settings({ active }) {
  const { user, apiKey } = useApp();
  const toast = useToast();
  const [sync, setSync] = useState(null); // { key, linked }
  const used = active ? pointsUsed() : 0;

  useEffect(() => {
    if (!supabase || !active) return;
    let gone = false;
    (async () => {
      const mine = () => supabase.from("settings").select("*").eq("id", user.id).maybeSingle();
      let { data, error } = await mine();
      if (!data && !error) {
        // First visit: this row holds the keys of this user
        await supabase.from("settings").insert({ id: user.id, user_id: user.id });
        ({ data } = await mine());
      }
      // After supabase-lock.sql the extension has a secret key of its own
      if (!gone) setSync({ key: data?.extension_key || user.id, linked: !!data?.extension_synced });
    })();
    return () => { gone = true; };
  }, [user, active]);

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

        <section className="panel p-6">
          <h2 className="heading">Chrome extension</h2>
          <p className="text-muted mt-1 mb-4">Paste this Sync Key into the RankFlow extension. Keep it to yourself: it opens your topics.</p>
          <div className="flex gap-2">
            <input className="field font-mono !text-[13px]" readOnly aria-label="Sync Key" value={sync?.key || ""} onFocus={(e) => e.target.select()} />
            <button className="btn" disabled={!sync} onClick={() => navigator.clipboard.writeText(sync.key).then(() => toast("Sync Key copied."))}><Icon name="copy" />Copy</button>
          </div>
          {sync?.linked && <p className="small text-good mt-2">The extension is connected.</p>}
        </section>
      </div>
    </>
  );
}

async function askMorning(body) {
  const res = await fetch("/api/morning", body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const answer = await res?.json().catch(() => null);
  if (!answer) throw new Error("RankFlow did not answer. Is it still running?");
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
