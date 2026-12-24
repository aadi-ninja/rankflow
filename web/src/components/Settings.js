"use client";

import { useEffect, useState } from "react";
import { Icon, PageHead, Spinner, useToast } from "@/components/ui";
import { setApiKey } from "@/lib/apiKey";
import { useApp } from "@/lib/app";
import { supabase } from "@/lib/supabase";
import { useVision } from "@/lib/useStore";
import { DAILY_POINTS, pointsUsed } from "@/lib/youtube";

export default function Settings({ active }) {
  const { user, apiKey } = useApp();
  const toast = useToast();
  const [vision, saveVision] = useVision();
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

        <section className="panel p-6">
          <h2 className="heading">Chrome extension</h2>
          <p className="text-muted mt-1 mb-4">Paste this Sync Key into the RankFlow extension. Keep it to yourself: it opens your topics.</p>
          <div className="flex gap-2">
            <input className="field font-mono !text-[13px]" readOnly aria-label="Sync Key" value={sync?.key || ""} onFocus={(e) => e.target.select()} />
            <button className="btn" disabled={!sync} onClick={() => navigator.clipboard.writeText(sync.key).then(() => toast("Sync Key copied."))}><Icon name="copy" />Copy</button>
          </div>
          {sync?.linked && <p className="small text-good mt-2">The extension is connected.</p>}
        </section>

        <section className="panel p-6">
          <h2 className="heading">Automatic source search</h2>
          <p className="text-muted mt-1 mb-4">Optional. With a Google Vision key, each clip in the Clip Finder gets a Find the source button. Google gives 1,000 searches a month for free. RankFlow stops at {vision.limit || 900}, so you never pay. Google Lens works without it.</p>
          <KeyForm label="Google Vision key" saved={vision.hasKey} onSave={saveVision} canRemove />
          {vision.hasKey && (
            <div className="mt-4">
              <p className="small text-muted num">{vision.used == null ? "The count could not be read, so the search is off." : `${vision.used} of ${vision.limit} free searches used this month`}</p>
              <div className="bar mt-2"><i style={{ width: `${Math.min(100, ((vision.used ?? vision.limit) / vision.limit) * 100)}%` }} /></div>
            </div>
          )}
          <details className="mt-5">
            <summary className="font-semibold">How to get a key</summary>
            <ol className="list-decimal pl-5 mt-3 grid gap-2 text-muted">
              <li>Open <Out href="https://console.cloud.google.com/freetrial">Google Cloud</Out> and start the free trial. Google wants a card to check who you are. It does not charge you unless you press Upgrade yourself.</li>
              <li>Make a <Out href="https://console.cloud.google.com/projectcreate">new project</Out> just for this, so your YouTube key stays apart.</li>
              <li>Turn on the <Out href="https://console.cloud.google.com/apis/library/vision.googleapis.com">Cloud Vision API</Out> in that project.</li>
              <li>Open <Out href="https://console.cloud.google.com/apis/credentials">Credentials</Out>, press Create credentials, then API key, the first one in the list. Not OAuth client ID. Limit the key to the Cloud Vision API.</li>
              <li>Paste the key above. Use it only in this RankFlow, because only searches made here are counted.</li>
            </ol>
            <p className="small text-muted mt-3">The trial lasts 90 days. After that the search stops until you upgrade. The first 1,000 searches a month stay free then too, see <Out href="https://cloud.google.com/vision/pricing">prices</Out>.</p>
          </details>
        </section>
      </div>
    </>
  );
}

const Out = ({ href, children }) => <a className="text-text underline underline-offset-4 decoration-line hover:decoration-mark" href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

function KeyForm({ label, saved, onSave, canRemove }) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function save(next) {
    setBusy(true);
    setProblem("");
    try {
      const problem = await onSave(next);
      if (problem) setProblem(`The key is saved, so you do not have to paste it again. ${problem}`);
      setValue("");
      toast(next ? "Key saved." : "Key removed.");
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
      {canRemove && saved && <button type="button" className="btn" onClick={() => save("")}>Remove</button>}
      {problem && <p className="note note-bad w-full" role="alert">{problem}</p>}
    </form>
  );
}
