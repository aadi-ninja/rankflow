"use client";

import { useEffect, useState } from "react";
import { Icon, PageHead, Spinner, useToast } from "@/components/ui";
import { setApiKey } from "@/lib/apiKey";
import { useApp } from "@/lib/app";
import { supabase } from "@/lib/supabase";
import { useVisionKey } from "@/lib/useStore";
import { DAILY_POINTS, pointsUsed } from "@/lib/youtube";

export default function Settings({ active }) {
  const { user, apiKey } = useApp();
  const toast = useToast();
  const [hasVision, saveVision] = useVisionKey();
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
      <div className="max-w-2xl grid gap-10">
        <section>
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

        <section>
          <h2 className="heading">Chrome extension</h2>
          <p className="text-muted mt-1 mb-4">Paste this Sync Key into the RankFlow extension. Keep it to yourself: it opens your topics.</p>
          <div className="flex gap-2">
            <input className="field font-mono !text-[13px]" readOnly aria-label="Sync Key" value={sync?.key || ""} onFocus={(e) => e.target.select()} />
            <button className="btn" disabled={!sync} onClick={() => navigator.clipboard.writeText(sync.key).then(() => toast("Sync Key copied."))}><Icon name="copy" />Copy</button>
          </div>
          {sync?.linked && <p className="small text-good mt-2">The extension is connected.</p>}
        </section>

        <section>
          <h2 className="heading">Automatic source search</h2>
          <p className="text-muted mt-1 mb-4">Optional. With a Google Vision key, the Clip Finder looks for the original video by itself and checks if it is the same clip. The first 1,000 searches a month are free, then Google charges about $3.50 per 1,000. Google asks for a card to turn it on. See <Out href="https://cloud.google.com/vision/pricing">prices</Out>. Google Lens works without it.</p>
          <KeyForm label="Google Vision key" saved={hasVision} onSave={saveVision} canRemove />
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

  async function save(next) {
    setBusy(true);
    try {
      await onSave(next);
      setValue("");
      toast(next ? "Key saved." : "Key removed.");
    } catch (err) {
      toast(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save(value.trim()); }}>
      <input className="field" type="password" autoComplete="off" aria-label={label} placeholder={saved ? "Saved. Paste a new key to change it" : "Paste the key"} value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="btn btn-main" disabled={!value.trim() || busy}>{busy && <Spinner />}Save</button>
      {canRemove && saved && <button type="button" className="btn" onClick={() => save("")}>Remove</button>}
    </form>
  );
}
