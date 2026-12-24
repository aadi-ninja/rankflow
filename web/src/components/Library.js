"use client";

import { useEffect, useRef, useState } from "react";
import { Empty, Icon, LoadingShots, PageHead, Glow, Picture, Spinner, formatNumber, plural, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { prepareDownload, saveDownload } from "@/lib/downloads";
import { loadClips, loadSessions, useLibrary } from "@/lib/library";

const SAVE_GAP_MS = 400; // pause between two files, so the browser does not block them
const COUNTED = { Instagram: "likes", Reddit: "upvotes" };

// Every typed word has to appear in the topic name, in any order
const matches = (session, query) => query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => (session.topic_name || "").toLowerCase().includes(word));

const fileName = (topic, index) => `clip_${String(index + 1).padStart(2, "0")}_${(topic || "clip").toLowerCase().replace(/[^a-z0-9\s]/g, "").trim().replace(/\s+/g, "_").slice(0, 40) || "clip"}.mp4`;

// These sites often refuse to show their pictures on other websites
const needsHelp = (url) => /tiktokcdn|cdninstagram|fbcdn\.net|redd\.it|redditmedia\.com/.test(url);
const pictureOf = (clip) => {
  const url = clip.thumbnail_url;
  if (!url || url.startsWith("data:")) return url;
  return needsHelp(url) || /tiktok|instagram/i.test(clip.platform) ? `/api/thumbnail?url=${encodeURIComponent(url)}` : url;
};

const BUSY = { waiting: () => "Waiting", ready: () => "Ready", running: (s) => (s.percent == null ? "Finding video" : s.percent < 100 ? `${s.percent}%` : "Finishing") };

export default function Library({ active }) {
  const { user } = useApp();
  const toast = useToast();
  const { sessions, clips, error } = useLibrary(user);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(null);
  const [status, setStatus] = useState({}); // clip id -> { state, percent, message }
  const [all, setAll] = useState(null); // { id, done, total } while a whole topic downloads
  const wasActive = useRef(true);

  const shown = (sessions || []).filter((s) => matches(s, query));
  const session = shown.find((s) => s.id === chosen) || shown[0] || null;
  const list = session ? clips[session.id] : null;


  // Clips saved with the extension show up when coming back to this page
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible" && active) loadSessions(); };
    if (active && !wasActive.current) look();
    wasActive.current = active;
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [active]);

  const count = session?.clips?.[0]?.count;
  useEffect(() => {
    if (session?.id) loadClips(session.id, clips[session.id] && clips[session.id].length !== count);
    // Only when another topic is opened, or its number of clips changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, count]);

  // "turn" is a promise to wait for between downloading and saving the file
  async function download(topic, clip, index, turn) {
    const say = (s) => setStatus((now) => ({ ...now, [clip.id]: s }));
    say({ state: "waiting" });
    try {
      const id = await prepareDownload(clip.video_url, say);
      say({ state: "ready" });
      await turn;
      await saveDownload(id, fileName(topic.topic_name, index));
      say({ state: "done" });
      return true;
    } catch (err) {
      say({ state: "failed", message: err.message });
      return false;
    }
  }

  // All clips start now. Each file is saved after the one before it, so they
  // arrive in order. A failed clip does not hold up the rest.
  async function downloadAll(topic, items) {
    setAll({ id: topic.id, done: 0, total: items.length });
    let saved = 0;
    let turn = Promise.resolve();
    items.forEach((clip, i) => {
      const before = turn;
      const work = download(topic, clip, i, before);
      turn = before.then(async () => {
        const ok = await work;
        if (ok) saved++;
        setAll((now) => ({ ...now, done: i + 1 }));
        if (ok) await new Promise((r) => setTimeout(r, SAVE_GAP_MS));
      });
    });
    await turn;
    setAll(null);
    const failed = items.length - saved;
    toast(failed ? `${saved} clips downloaded, ${failed} failed. The reason is under each one.` : `All ${saved} clips downloaded.`, failed > 0);
  }

  if (sessions?.length === 0) {
    return (
      <>
        <PageHead title="Library" />
        <Empty title="No topics yet" text="Start a topic in the RankFlow extension, then press Save Clip on any video. It shows up here." />
      </>
    );
  }

  return (
    <>
      <PageHead title="Library"><button className="btn" onClick={() => loadSessions()}><Icon name="refresh" />Refresh</button></PageHead>
      {error && <p className="note note-bad mb-5">{error}</p>}
      <div className="grid lg:grid-cols-[272px_minmax(0,1fr)] gap-8 items-start">
        <div className="lg:sticky lg:top-8">
          <input className="field" type="search" placeholder="Search topics" aria-label="Search topics" value={query} onChange={(e) => { setQuery(e.target.value); setChosen(null); }} />
          <ul className="mt-3 max-h-[38vh] lg:max-h-[calc(100dvh-190px)] overflow-y-auto grid gap-0.5">
            {!sessions && Array.from({ length: 7 }, (_, i) => <li key={i} className="loading rounded-[14px] h-14" />)}
            {shown.map((s) => (
              <li key={s.id}>
                <button onClick={() => setChosen(s.id)} onMouseEnter={() => loadClips(s.id)} aria-current={s.id === session?.id ? "true" : undefined}
                  className={`w-full text-left px-3.5 py-2.5 rounded-[14px] ${s.id === session?.id ? "nav-on" : "hover:bg-panel"}`}>
                  <span className="block font-semibold truncate">{s.topic_name}</span>
                  <span className="small text-muted num">{plural(s.clips?.[0]?.count ?? 0, "clip")}, {timeAgo(s.created_at)}{s.status === "active" ? <span className="text-mark">, open now</span> : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {session ? (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h2 className="heading !text-[23px]">{session.topic_name}</h2>
              <button className="btn btn-main" disabled={!!all || !list?.length} onClick={() => downloadAll(session, list)}>
                {all?.id === session.id ? <><Spinner />{all.done} of {all.total}</> : <><Icon name="down" />Download all{list?.length ? ` ${list.length}` : ""}</>}
              </button>
            </div>
            {!list ? <LoadingShots count={6} /> : !list.length ? <Empty title="No clips in this topic" text="Save some with the extension while this topic is open." /> : (
              <ol className="grid-shots">
                {list.map((clip, i) => {
                  const s = status[clip.id];
                  const busy = BUSY[s?.state];
                  return (
                    <li key={clip.id} className="min-w-0">
                      <div className="relative">
                      <Glow src={pictureOf(clip)} />
                      <a className="shot" href={clip.video_url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${clip.title || "clip"}`}>
                        <Picture src={pictureOf(clip)} large />
                        <span className="rank absolute right-3 bottom-3 text-[52px] text-white [text-shadow:0_2px_10px_rgb(0_0_0/0.7)]">{i + 1}</span>
                        <span className="on-shot left-2 bottom-2">{clip.platform}</span>
                      </a>
                      </div>
                      <h3 className="mt-2.5 text-[14px] font-semibold leading-snug line-clamp-2" title={clip.title}>{clip.title || "Untitled"}</h3>
                      <p className="small text-muted num">{clip.view_count ? `${formatNumber(clip.view_count)} ${COUNTED[clip.platform] || "views"}` : clip.platform}</p>
                      <button className="btn btn-small w-full mt-2" disabled={!!busy} onClick={() => download(session, clip, i)}>
                        {busy ? <><Spinner />{busy(s)}</> : s?.state === "done" ? <><Icon name="check" size={16} />Downloaded</> : s?.state === "failed" ? "Try again" : <><Icon name="down" size={16} />Download</>}
                      </button>
                      {s?.state === "failed" && <p className="small text-bad mt-1.5">{s.message}</p>}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        ) : sessions ? <Empty title="No topic with these words" text="Try fewer or different words." /> : <LoadingShots count={6} />}
      </div>
    </>
  );
}
