"use client";

import { useState } from "react";
import { Icon, useToast } from "@/components/ui";
import { JoinForm } from "@/components/Team";
import { useExtension } from "@/lib/extension";

const LATER = "rf_welcome_later";
const isLater = () => { try { return localStorage.getItem(LATER) === "1"; } catch { return false; } };

/** The first steps on a new PC. Goes away by itself once everything works. */
export default function Welcome({ team, teams, loaded }) {
  const { state, folder } = useExtension();
  const toast = useToast();
  const [later, setLater] = useState(isLater);
  const copy = (text) => navigator.clipboard.writeText(text).then(() => toast("Copied."));

  if (state === "looking" || state === "connected" && (team || later || !teams)) return null;
  if (state === "updating") return <p className="note mb-7">The save buttons are being updated. This page loads again in a moment.</p>;
  if (state === "old") {
    return (
      <p className="note mb-7">
        <strong>The save buttons have a new version.</strong> Click the RankFlow icon at the top right of Chrome once, and this page loads again. If nothing happens, open <Copy text="chrome://extensions" onCopy={copy} />, remove the old RankFlow card, click Load unpacked and paste this folder: <Copy text={folder} onCopy={copy} />
      </p>
    );
  }
  if (later || !loaded) return null;
  const connected = state === "connected";
  return (
    <section className="panel p-6 mb-9" aria-label="First steps">
      <div className="flex items-start justify-between gap-4">
        <h2 className="heading !text-[23px]">First steps</h2>
        <button className="btn btn-plain btn-small -mt-1 -mr-2" onClick={() => { setLater(true); try { localStorage.setItem(LATER, "1"); } catch { /* asks again next time */ } }}>Not now</button>
      </div>
      <ol className="grid lg:grid-cols-2 gap-8 mt-5">
        <Step n={1} done={connected} title="Add the save buttons to Chrome">
          {connected ? "Connected. Click the RankFlow icon in Chrome to pick a topic." : (
            <ol className="list-decimal pl-5 grid gap-1.5">
              <li>Open a new tab and go to <Copy text="chrome://extensions" onCopy={copy} /></li>
              <li>Switch on Developer mode, at the top right, and leave it on.</li>
              <li>Click Load unpacked and paste this folder: <Copy text={folder} onCopy={copy} /></li>
            </ol>
          )}
        </Step>
        {teams && <Step n={2} done={!!team} title="Join your team">
          {team ? "You are in." : <><p className="mb-3">Did somebody invite you? Type the team code from the message.</p><JoinForm /></>}
        </Step>}
      </ol>
    </section>
  );
}

const Copy = ({ text, onCopy }) => text && (
  <button className="inline-flex items-center gap-1.5 align-middle rounded-lg px-2 py-0.5 bg-raised text-text font-mono text-[12.5px] text-left break-all hover:text-mark" title="Copy" onClick={() => onCopy(text)}>{text}<Icon name="copy" size={14} /></button>
);

const Step = ({ n, done, title, children }) => (
  <li className="flex gap-4">
    <span className={`flex-none grid place-items-center w-8 h-8 rounded-full font-bold ${done ? "bg-good text-ink" : "bg-mark text-ink"}`}>{done ? <Icon name="check" size={17} /> : n}</span>
    <div className="min-w-0 flex-1"><h3 className="font-bold text-[16px] mt-1 mb-2">{title}</h3><div className="text-muted">{children}</div></div>
  </li>
);
