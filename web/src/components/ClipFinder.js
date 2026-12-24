"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAmbient } from "@/components/Ambient";
import { Empty, Icon, PageHead, Picture, Spinner, formatNumber, plural, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { askFinder, loadEarly } from "@/lib/finder";
import { saveClip, useLibrary } from "@/lib/library";
import { detectPlatform } from "@/lib/platforms";
import { topicName } from "@/lib/topics";
import { getStore, setVisionUsed, useStore, useVision } from "@/lib/useStore";

const MAX_LINKS = 8;
const LENS_AT_ONCE = 5; // many searches in one moment make Google ask if you are a robot
const LENS_GAP_MS = 900;

const findLinks = (text) => [...new Set((text.match(/https?:\/\/[^\s,<>"']+/g) || []).filter(detectPlatform))].slice(0, MAX_LINKS);
const pictureUrl = (p, extra = "") => `/api/clip-finder/picture?key=${p.key}&at=${p.at}${extra}`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function ClipFinder({ active }) {
  const { links } = useApp();
  const toast = useToast();
  const [text, setText] = useState("");
  const [recent, setRecent] = useStore("finder");
  const [job, setJob] = useState(null); // { id, keys, videos, shared, done }
  const [starting, setStarting] = useState(false);
  const taken = useRef(null);
  const ready = findLinks(text);

  const start = useCallback(async (urls) => {
    setStarting(true);
    try {
      const answer = await askFinder("", { urls });
      const id = answer.keys.join(",");
      setJob({ id, ...answer });
      setText("");
      setRecent((all) => {
        const known = (all || []).find((r) => r.id === id);
        return [{ joined: [], apart: [], done: [], opened: [], title: "", ...known, id, urls, at: Date.now() }, ...(all || []).filter((r) => r.id !== id)].slice(0, 24);
      });
    } catch (err) {
      toast(err.message, true);
    } finally {
      setStarting(false);
    }
  }, [setRecent, toast]);

  // A pasted link starts loading right away
  const pasted = ready.join(" ");
  useEffect(() => {
    if (!pasted) return;
    const timer = setTimeout(() => loadEarly(pasted.split(" ")), 250);
    return () => clearTimeout(timer);
  }, [pasted]);

  // Links that came from another page
  useEffect(() => {
    if (!links || taken.current === links.at) return;
    taken.current = links.at;
    queueMicrotask(() => start(links.list));
  }, [links, start]);

  // Asks how far it is, until everything is ready
  const { id, done } = job || {};
  useEffect(() => {
    if (!id || done) return;
    let stop = false;
    let timer;
    const look = async () => {
      const res = await fetch(`/api/clip-finder?keys=${id}`).catch(() => null);
      const now = res?.ok ? await res.json().catch(() => null) : null;
      if (stop) return;
      if (now) setJob((j) => (j?.id === id ? { ...j, ...now } : j));
      if (!now?.done) timer = setTimeout(look, 200);
    };
    timer = setTimeout(look, 150);
    return () => { stop = true; clearTimeout(timer); };
  }, [id, done]);

  const notes = (recent || []).find((r) => r.id === id);
  const change = useCallback((next) => setRecent((all) => all.map((r) => (r.id === id ? { ...r, ...next(r) } : r))), [setRecent, id]);

  // The list of earlier searches shows the title of the first video
  const firstTitle = job?.videos.find((v) => v.info)?.info.title;
  useEffect(() => {
    if (firstTitle && getStore("finder")?.some((r) => r.id === id && !r.title)) change(() => ({ title: firstTitle }));
  }, [firstTitle, id, change]);

  if (job && notes) return <Results job={job} notes={notes} change={change} active={active} onRetry={() => start(notes.urls)} onBack={() => setJob(null)} />;

  return (
    <>
      <PageHead title="Clip Finder" text="Paste ranking videos about one topic. RankFlow cuts them into clips, puts the same clips together, and looks each one up in Google Lens." />
      <form onSubmit={(e) => { e.preventDefault(); if (ready.length) start(ready); }}>
        <textarea
          className="field !p-4 min-h-[148px] resize-y text-[15px]"
          aria-label="Links to ranking videos"
          placeholder={"https://www.youtube.com/shorts/...\nhttps://www.youtube.com/shorts/..."}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && ready.length) start(ready); }}
        />
        <div className="flex items-center gap-4 mt-3">
          <button className="btn btn-main" disabled={!ready.length || starting}>{starting ? <Spinner /> : <Icon name="finder" />}Find the clips</button>
          <p className="text-muted">{ready.length ? `${ready.length} video${ready.length > 1 ? "s" : ""}` : text.trim() ? "No video links in this text" : `Up to ${MAX_LINKS} links, any order`}</p>
        </div>
      </form>

      {recent?.length > 0 && (
        <section className="mt-12">
          <h2 className="heading mb-3">Earlier searches</h2>
          <ul className="panel divide-y divide-line overflow-hidden">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center hover:bg-raised">
                <button className="flex-1 min-w-0 text-left flex items-center gap-4 px-4 py-3" onClick={() => start(r.urls)}>
                  <span className="shot !w-9 !rounded-md flex-none"><Picture src={youtubePicture(r.urls[0])} /></span>
                  <span className="min-w-0"><span className="block font-semibold truncate">{r.title ? topicName(r.title) : r.urls[0]}</span>
                    <span className="small text-muted">{r.urls.length} video{r.urls.length > 1 ? "s" : ""}, {timeAgo(r.at)}</span></span>
                </button>
                <button className="btn btn-plain btn-icon mr-2" aria-label="Remove from the list" onClick={() => setRecent((all) => all.filter((x) => x.id !== r.id))}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const youtubePicture = (url) => {
  const id = url?.match(/(?:youtu\.be\/|\/shorts\/|[?&]v=)([\w-]{11})/)?.[1];
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
};

/** Puts parts and repeats together: one entry for every different clip. */
function buildClips(job, notes) {
  const nodes = new Map();
  job.videos.forEach((v, order) => v.info?.clips.forEach((clip, i) => nodes.set(`${v.key}:${i}`, { ...clip, id: `${v.key}:${i}`, key: v.key, index: i, order })));
  const parent = new Map([...nodes.keys()].map((n) => [n, n]));
  const root = (n) => (parent.get(n) === n ? n : root(parent.get(n)));
  const link = (a, b) => { if (nodes.has(a) && nodes.has(b)) parent.set(root(b), root(a)); };
  for (const id of notes.joined) {
    const n = nodes.get(id);
    if (n) link(`${n.key}:${n.index - 1}`, id);
  }
  for (const { a, b } of job.shared) {
    const x = `${a.key}:${a.clip}`;
    const y = `${b.key}:${b.clip}`;
    if (!notes.apart.includes(x) && !notes.apart.includes(y)) link(x, y);
  }
  const groups = new Map();
  for (const n of nodes.values()) {
    const r = root(n.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(n);
  }
  const clips = [...groups.values()].map((parts) => {
    parts.sort((a, b) => a.order - b.order || a.start - b.start);
    const own = parts.filter((p) => p.key === parts[0].key);
    const others = parts.filter((p) => p.key !== parts[0].key);
    return {
      id: parts[0].id, key: parts[0].key, index: parts[0].index, order: parts[0].order,
      start: own[0].start, end: own[own.length - 1].end, parts: own, others,
      uses: new Set(parts.map((p) => p.key)).size,
      // The other videos show the same clip with other text on it, so their pictures help too
      pictures: [...own.flatMap((p) => p.pictures.map((at) => ({ key: p.key, at }))), ...others.flatMap((p) => p.pictures.slice(0, 1).map((at) => ({ key: p.key, at })))].slice(0, 8),
    };
  });
  return clips.sort((a, b) => (job.done ? b.uses - a.uses : 0) || a.order - b.order || a.start - b.start);
}

function Results({ job, notes, change, active, onRetry, onBack }) {
  const toast = useToast();
  const [vision] = useVision();
  const [chosen, setChosen] = useState({}); // clip id -> { picture, noList }
  const clips = useMemo(() => buildClips(job, notes), [job, notes]);
  const working = job.videos.filter((v) => !["ready", "failed"].includes(v.state));
  const failed = job.videos.filter((v) => v.state === "failed");
  const credits = [...new Set(job.videos.flatMap((v) => v.info?.credits || []))];
  const open = clips.filter((c) => !notes.done.includes(c.id));
  const fresh = open.filter((c) => !notes.opened.includes(c.id));
  const next = (fresh.length ? fresh : open).slice(0, LENS_AT_ONCE);
  const markOpened = (ids) => change((r) => ({ opened: [...new Set([...r.opened, ...ids])] }));
  const first = job.videos.find((v) => v.info)?.info.title;
  useAmbient(active, youtubePicture(job.videos[0]?.url));

  const lensUrl = (clip, wait = 0) => {
    const { picture = 0, noList } = chosen[clip.id] || {};
    const p = clip.pictures[picture] || clip.pictures[0];
    return `/api/clip-finder/lens?key=${p.key}&at=${p.at}${noList ? "&nolist=1" : ""}${wait ? `&wait=${wait}` : ""}`;
  };

  function openNext() {
    const opened = next.filter((clip, i) => window.open(lensUrl(clip, i * LENS_GAP_MS), "_blank"));
    markOpened(opened.map((c) => c.id));
    if (opened.length < next.length) toast("Chrome stopped some tabs. Click the blocked pop-up icon in the address bar, choose Always allow, and try again.", true);
  }

  return (
    <>
      <button className="btn btn-plain btn-small mb-4 -ml-3" onClick={onBack}>New search</button>
      <PageHead title={first ? topicName(first) : "Finding the clips"} text={job.done
        ? `${clips.length} different clips from ${job.videos.length - failed.length} video${job.videos.length - failed.length === 1 ? "" : "s"}.`
        : working.length ? `Working on ${working.length} of ${job.videos.length} videos.` : "Looking for clips they share."}
      >
        {!job.done && <Spinner />}
        <button className="btn btn-main" disabled={!next.length} onClick={openNext}><Icon name="out" />Open {fresh.length ? "next " : ""}{next.length || ""} in Google Lens</button>
      </PageHead>

      {(working.length > 0 || failed.length > 0) && (
        <ul className="grid gap-2 mb-6">
          {[...working, ...failed].map((v) => (
            <li key={v.key} className={`note flex items-center gap-3 ${v.state === "failed" ? "note-bad" : ""}`}>
              <span className="shot !w-8 !rounded-md flex-none"><Picture src={youtubePicture(v.url)} /></span>
              <span className="flex-1 min-w-0">
                <span className="block truncate">{v.state === "failed" ? v.error : v.state === "splitting" ? "Finding the cuts" : v.percent ? `Loading, ${v.percent}%` : "Asking for the video"}</span>
                {v.state !== "failed" && <span className="bar block mt-2"><i style={{ width: `${v.state === "splitting" ? 100 : v.percent || 3}%` }} /></span>}
              </span>
              {v.state === "failed" && <button className="btn btn-small" onClick={onRetry}>Try again</button>}
            </li>
          ))}
        </ul>
      )}

      {credits.length > 0 && (
        <p className="note mb-6"><span className="font-semibold">Named in the descriptions: </span>
          {credits.map((c, i) => <span key={c}>{i > 0 && ", "}{c.startsWith("http") ? <a className="underline underline-offset-4 break-all" href={c} target="_blank" rel="noopener noreferrer">{c}</a> : c}</span>)}
        </p>
      )}

      {vision.hasKey && clips.length > 0 && (
        <p className="small text-muted num mb-5">{vision.used == null ? "The free Google searches could not be counted, so they are off." : `${Math.max(0, vision.limit - vision.used)} free Google searches left this month. Each clip you look up uses one.`}</p>
      )}

      {clips.length ? (
        <div className="grid gap-x-4 gap-y-8 grid-cols-[repeat(auto-fill,minmax(212px,1fr))]">
          {clips.map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              total={job.videos.length}
              active={active}
              hasKey={vision.hasKey}
              lens={lensUrl(clip)}
              opened={notes.opened.includes(clip.id)}
              onLens={() => markOpened([clip.id])}
              topic={first ? topicName(first) : ""}
              choice={chosen[clip.id] || { picture: 0, noList: false }}
              onChoose={(next) => setChosen((all) => ({ ...all, [clip.id]: { picture: 0, noList: false, ...all[clip.id], ...next } }))}
              done={notes.done.includes(clip.id)}
              onDone={(on) => change((r) => ({ done: on ? [...new Set([...r.done, clip.id])] : r.done.filter((x) => x !== clip.id) }))}
              onJoin={clip.index > 0 ? () => change((r) => ({ joined: [...r.joined, clip.parts[0].id] })) : null}
              onApart={clip.parts.length > 1 || clip.others.length ? () => change((r) => ({
                joined: r.joined.filter((x) => !clip.parts.some((p) => p.id === x)),
                apart: [...new Set([...r.apart, ...clip.others.map((o) => o.id)])],
              })) : null}
            />
          ))}
        </div>
      ) : working.length ? (
        <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(212px,1fr))]" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <div key={i} className="loading rounded-[16px] aspect-[4/5]" />)}</div>
      ) : <Empty title="No clips were found" text="The videos could not be loaded. Try other links." />}
    </>
  );
}

function ClipCard({ clip, total, active, hasKey, lens, opened, onLens, topic, choice, onChoose, done, onDone, onJoin, onApart }) {
  const [playing, setPlaying] = useState(false);
  const [found, setFound] = useState(null); // { busy } or { videos, pages, about } or { error }
  const picture = clip.pictures[choice.picture] || clip.pictures[0];
  const video = useRef(null);

  async function search() {
    setFound({ busy: true });
    try {
      const result = await askFinder("/search", { ...picture, nolist: choice.noList });
      setVisionUsed(result.used);
      setFound(result);
      // Look at each video to see if it really is this clip
      for (const candidate of result.videos.slice(0, 4)) {
        const checked = await askFinder("/check", { key: clip.key, clip: clip.index, url: candidate.url }).catch((err) => ({ error: err.message }));
        setFound((f) => ({ ...f, videos: f.videos.map((v) => (v.url === candidate.url ? { ...v, checked } : v)) }));
      }
    } catch (err) {
      setFound({ error: err.message });
    }
  }

  return (
    <article className={done ? "opacity-45 hover:opacity-100 focus-within:opacity-100 transition-opacity" : ""}>
      <div className="shot !aspect-[4/5]" onMouseEnter={() => setPlaying(true)} onMouseLeave={() => setPlaying(false)}>
        <Picture src={pictureUrl(picture, `&small=1${choice.noList ? "&nolist=1" : ""}`)} alt={`Clip at ${clock(clip.start)}`} />
        {playing && active && (
          <video
            ref={video} muted autoPlay playsInline
            src={`/api/clip-finder/video?key=${clip.key}#t=${clip.start.toFixed(1)}`}
            onTimeUpdate={(e) => { if (e.target.currentTime >= clip.end - 0.1) e.target.currentTime = clip.start; }}
          />
        )}
        <span className="on-shot left-2 bottom-2">{clock(clip.start)}, {Math.max(1, Math.round(clip.end - clip.start))}s</span>
        {clip.uses > 1 && <span className="on-shot left-2 top-2 !bg-mark text-ink">In {clip.uses} of {total} videos</span>}
        <button
          className={`absolute z-[1] right-2 top-2 grid place-items-center w-8 h-8 rounded-full ${done ? "bg-mark text-ink" : "bg-[rgb(18_18_20/0.74)] text-text hover:bg-black"}`}
          onClick={() => onDone(!done)} aria-pressed={done} aria-label={done ? "Not finished yet" : "Mark as finished"} title={done ? "Finished" : "Mark as finished"}
        ><Icon name="check" size={16} /></button>
      </div>

      {clip.pictures.length > 1 && (
        <div className="flex gap-1.5 mt-2 overflow-x-auto p-0.5" role="group" aria-label="Picture to search with">
          {clip.pictures.map((p, i) => (
            <button key={`${p.key}${p.at}`} className="shot !w-9 !aspect-square !rounded-md flex-none" aria-pressed={i === choice.picture} aria-label={`Picture ${i + 1}`} onClick={() => onChoose({ picture: i })}
              style={i === choice.picture ? { boxShadow: "0 0 0 2px var(--color-mark)" } : undefined}><Picture src={pictureUrl(p, "&small=1")} /></button>
          ))}
        </div>
      )}

      <div className="flex gap-1.5 mt-2.5">
        <a className="btn btn-small flex-1" href={lens} target="_blank" rel="noopener" onClick={onLens}><Icon name={opened ? "check" : "search"} size={16} />Google Lens</a>
        <button className={`btn btn-small btn-icon ${choice.noList ? "!bg-mark !text-ink" : ""}`} aria-pressed={choice.noList} aria-label="Cut off the side with the ranking list" title="Cut off the side with the ranking list" onClick={() => onChoose({ noList: !choice.noList })}><Icon name="text" size={16} /></button>
        {onApart
          ? <button className="btn btn-small btn-icon" aria-label="Take apart again" title="Not the same clip: take apart again" onClick={onApart}><Icon name="close" size={16} /></button>
          : onJoin && <button className="btn btn-small btn-icon" aria-label="Join with the clip before" title="Join with the clip before" onClick={onJoin}><Icon name="join" size={16} /></button>}
      </div>
      {hasKey && <button className="btn btn-small w-full mt-1.5" disabled={found?.busy} onClick={search}>{found?.busy && <Spinner />}{found && !found.busy ? "Search again" : "Find the source"}</button>}
      {found?.error && <p className="note note-bad small mt-2">{found.error}</p>}
      {found?.videos && <Sources found={found} topic={topic} onSaved={() => onDone(true)} />}
    </article>
  );
}

function Sources({ found, topic, onSaved }) {
  const { user } = useApp();
  const { sessions } = useLibrary(user);
  const toast = useToast();
  const [saving, setSaving] = useState(null); // the video that is about to be saved
  const [name, setName] = useState(topic);
  const order = (v) => (v.checked?.same ? 0 : v.checked ? 2 : 1);

  async function save(e) {
    e.preventDefault();
    try {
      await saveClip(name, { url: saving.url, platform: saving.platform, title: saving.checked?.title || saving.title, views: saving.checked?.views });
      toast(`Saved under ${name.trim()}.`);
      setSaving(null);
      onSaved();
    } catch (err) {
      toast(err.message, true);
    }
  }

  if (!found.videos.length && !found.pages.length) return <p className="small text-muted mt-2">Nothing found. Try another picture, or Google Lens.</p>;
  return (
    <div className="mt-2 small">
      <ul className="grid gap-2">
        {[...found.videos].sort((a, b) => order(a) - order(b)).map((v) => (
          <li key={v.url} className="note !p-2.5">
            <a className="font-semibold line-clamp-2 hover:text-mark" href={v.url} target="_blank" rel="noopener noreferrer">{v.checked?.title || v.title || v.url}</a>
            <span className="flex items-center justify-between gap-2 mt-1.5">
              <span className={v.checked?.same ? "text-good" : "text-muted"}>
                {v.platform}{v.checked ? (v.checked.same ? ", same clip" : v.checked.error ? ", not checked" : ", looks different") : ", checking"}
                {v.checked?.views ? `, ${formatNumber(v.checked.views)} views` : ""}
              </span>
              <button className="btn btn-small !min-h-7 !px-2.5" onClick={() => { setSaving(v); setName((n) => n || topic); }}>Save</button>
            </span>
            {saving?.url === v.url && (
              <form className="mt-2 flex gap-1.5" onSubmit={save}>
                <input className="field !min-h-9 !py-1 !px-2.5 small" list="rf-topics" aria-label="Topic" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                <button className="btn btn-main btn-small" disabled={!name.trim()}>Save</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {found.pages.length > 0 && (
        <details className="mt-2 text-muted"><summary>{plural(found.pages.length, "other page")}</summary>
          <ul className="mt-1.5 grid gap-1">{found.pages.map((p) => <li key={p.url}><a className="underline underline-offset-4 line-clamp-1" href={p.url} target="_blank" rel="noopener noreferrer">{p.title || p.url}</a></li>)}</ul>
        </details>
      )}
      <datalist id="rf-topics">{(sessions || []).slice(0, 40).map((s) => <option key={s.id} value={s.topic_name} />)}</datalist>
    </div>
  );
}
