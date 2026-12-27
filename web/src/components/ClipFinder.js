"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Empty, Icon, PageHead, Glow, Picture, Sheet, Spinner, plural, timeAgo, useToast } from "@/components/ui";
import VideoCheck, { cutList } from "@/components/VideoCheck";
import Viewers, { CommentList, Said, byFavourite, placeName, useViewers, youtubeId } from "@/components/Viewers";
import Watching from "@/components/Watching";
import { useApp } from "@/lib/app";
import { askFinder, clock, loadEarly, pictureUrl } from "@/lib/finder";
import { own } from "@/lib/own";
import { detectPlatform } from "@/lib/platforms";
import { topicName } from "@/lib/topics";
import { getStore, useStore } from "@/lib/useStore";

const MAX_LINKS = 8;
const LENS_AT_ONCE = 5; // many searches in one moment make Google ask if you are a robot
const LENS_GAP_MS = 900;

const findLinks = (text) => [...new Set((text.match(/https?:\/\/[^\s,<>"']+/g) || []).filter(detectPlatform))].slice(0, MAX_LINKS);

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
      let now = await own(`/api/clip-finder?keys=${id}`).then((res) => (res.ok ? res.json() : null)).catch(() => null);
      // RankFlow was closed in the middle and started again, so it begins again
      const lost = now?.videos.some((v) => v.state === "unknown") && getStore("finder")?.find((r) => r.id === id)?.urls;
      if (lost) now = await askFinder("", { urls: lost }).catch(() => null);
      if (stop) return;
      if (now) setJob((j) => (j?.id === id ? { ...j, ...now } : j));
      if (!now?.done) timer = setTimeout(look, now ? 200 : 2000);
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
  const id = youtubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
};

/** Puts parts and repeats together: one entry for every different clip. */
function buildClips(job, notes) {
  const nodes = new Map();
  job.videos.forEach((v, order) => v.info?.clips.forEach((clip, i) => nodes.set(`${v.key}:${i}`, { ...clip, id: `${v.key}:${i}`, key: v.key, index: i, order })));
  const parent = new Map([...nodes.keys()].map((n) => [n, n]));
  const root = (n) => (parent.get(n) === n ? n : root(parent.get(n)));
  const link = (a, b) => { if (nodes.has(a) && nodes.has(b)) parent.set(root(b), root(a)); };
  const videosOf = (n) => [...nodes.values()].filter((x) => root(x.id) === root(n)).map((x) => x.key);
  for (const id of notes.joined) {
    const n = nodes.get(id);
    if (n) link(`${n.key}:${n.index - 1}`, id);
  }
  // The surest pairs first. Two clips of one video are never the same clip, so a pair that would bring them together is wrong.
  for (const { a, b } of [...job.shared].sort((x, y) => y.score - x.score)) {
    const x = `${a.key}:${a.clip}`;
    const y = `${b.key}:${b.clip}`;
    if (!nodes.has(x) || !nodes.has(y) || notes.apart.includes(x) || notes.apart.includes(y) || root(x) === root(y)) continue;
    const there = new Set(videosOf(x));
    if (!videosOf(y).some((key) => there.has(key))) link(x, y);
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

/** The clips right before and after this one in its video. A clip that was cut in two goes on in one of them. */
function besides(job, clips, clip) {
  const cuts = job.videos.find((v) => v.key === clip.key).info.clips;
  const last = clip.parts[clip.parts.length - 1].index;
  return [["before", clip.index - 1], ["after", last + 1]].filter(([, i]) => cuts[i]).map(([where, i]) => {
    const id = `${clip.key}:${i}`;
    // Every join is kept as "this piece belongs to the one before it"
    return { where, cut: cuts[i], joins: where === "before" ? clip.parts[0].id : id, card: clips.find((c) => [...c.parts, ...c.others].some((p) => p.id === id)) };
  });
}

function Results({ job, notes, change, active, onRetry, onBack }) {
  const toast = useToast();
  const [chosen, setChosen] = useState({}); // clip id -> { picture, noList }
  const [watched, setWatched] = useState(null); // key of the video that is open
  const clips = useMemo(() => buildClips(job, notes), [job, notes]);
  const [reading, setReading] = useState(null); // card whose comments are open
  const [joining, setJoining] = useState(null); // card that belongs to another one
  const viewers = useViewers(job, clips, notes.names);
  const ordered = useMemo(() => byFavourite(clips, viewers.cards), [clips, viewers.cards]);
  const working = job.videos.filter((v) => !["ready", "failed"].includes(v.state));
  const refused = working.filter((v) => v.state === "refused");
  const failed = job.videos.filter((v) => v.state === "failed");
  const rows = [...working.filter((v) => v.state !== "refused"), ...failed];
  const loaded = job.videos.filter((v) => v.info);
  const credits = [...new Set(job.videos.flatMap((v) => v.info?.credits || []))];
  const open = ordered.filter((c) => !notes.done.includes(c.id));
  const fresh = open.filter((c) => !notes.opened.includes(c.id));
  const next = (fresh.length ? fresh : open).slice(0, LENS_AT_ONCE);
  const markOpened = (ids) => change((r) => ({ opened: [...new Set([...r.opened, ...ids])] }));
  const first = job.videos.find((v) => v.info)?.info.title;

  const lensUrl = (clip, wait = 0) => {
    const { picture = 0, noList } = chosen[clip.id] || {};
    const p = clip.pictures[picture] || clip.pictures[0];
    return `/api/clip-finder/lens?key=${p.key}&at=${p.at}${noList ? "&nolist=1" : ""}${wait ? `&wait=${wait}` : ""}`;
  };

  function join(clip, { where, joins, card }) {
    // The joined card takes the name of its first piece, and goes on with the ticks of the card it was joined with
    const ticks = (list) => (where === "before" ? list : list.includes(card.id) ? [...new Set([...list, clip.id])] : list.filter((x) => x !== clip.id));
    change((r) => ({ joined: [...new Set([...r.joined, joins])], done: ticks(r.done), opened: ticks(r.opened) }));
    setJoining(null);
    toast("Joined. The X on the card takes it apart again.");
  }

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

      <Watching videos={refused} />
      {rows.length > 0 && (
        <ul className="grid gap-2 mb-6">
          {rows.map((v) => (
            <li key={v.key} className={`note flex items-center gap-3 ${v.state === "failed" ? "note-bad" : ""}`}>
              <span className="shot !w-8 !rounded-md flex-none"><Picture src={youtubePicture(v.url)} /></span>
              <span className="flex-1 min-w-0">
                <span className="block truncate">{v.state === "failed" ? v.error : v.state === "splitting" ? "Finding the cuts" : v.percent ? `Loading, ${v.percent}%` : "Asking for the video"}</span>
                {v.state !== "failed" && <span className="bar block mt-2"><i style={{ width: `${v.state === "splitting" ? 100 : v.percent || 3}%` }} /></span>}
              </span>
              {v.state === "failed" && !v.error?.includes("18+") && <button className="btn btn-small" onClick={onRetry}>Try again</button>}
            </li>
          ))}
        </ul>
      )}

      {loaded.length > 0 && (
        <section className="mb-9">
          <h2 className="heading mb-3">Your videos</h2>
          <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
            {loaded.map((v) => (
              <li key={v.key}>
                <button className="panel panel-link w-full h-full text-left flex items-center gap-4 p-3" onClick={() => setWatched(v.key)}>
                  <span className="shot !w-16 !rounded-xl flex-none">
                    <Picture src={youtubePicture(v.url) || pictureUrl({ key: v.key, at: v.info.clips[0].pictures[0] }, "&small=1")} />
                    <span className="absolute inset-0 z-[1] grid place-items-center bg-black/25"><Icon name="play" size={22} /></span>
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold leading-snug line-clamp-2">{v.info.title || v.url}</span>
                    <span className="small text-muted num block mt-1">{plural(cutList(v, clips).filter((r) => r.clip).length, "clip")}, {clock(v.info.duration)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <VideoCheck video={loaded.find((v) => v.key === watched)} clips={clips} total={job.videos.length} onClose={() => setWatched(null)} />

      {credits.length > 0 && (
        <p className="note mb-6"><span className="font-semibold">Named in the descriptions: </span>
          {credits.map((c, i) => <span key={c}>{i > 0 && ", "}{c.startsWith("http") ? <a className="underline underline-offset-4 break-all" href={c} target="_blank" rel="noopener noreferrer">{c}</a> : c}</span>)}
        </p>
      )}

      <Viewers
        viewers={viewers} clips={clips} done={job.done} onOpen={setReading}
        onName={(key, word, clip) => change((r) => ({ names: { ...r.names, [key]: { ...r.names?.[key], [word]: clip } } }))}
      />
      <JoinWith clip={clips.find((c) => c.id === joining)} job={job} clips={clips} onJoin={join} onClose={() => setJoining(null)} />
      <CommentList clip={clips.find((c) => c.id === reading)} said={viewers.cards.get(reading)} onClose={() => setReading(null)} />

      {clips.length ? (
        <div className="grid gap-x-4 gap-y-8 grid-cols-[repeat(auto-fill,minmax(212px,1fr))]">
          {ordered.map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              total={job.videos.length}
              active={active}
              said={viewers.cards.get(clip.id)}
              onSaid={() => setReading(clip.id)}
              lens={lensUrl(clip)}
              opened={notes.opened.includes(clip.id)}
              onLens={() => markOpened([clip.id])}
              choice={chosen[clip.id] || { picture: 0, noList: false }}
              onChoose={(next) => setChosen((all) => ({ ...all, [clip.id]: { picture: 0, noList: false, ...all[clip.id], ...next } }))}
              done={notes.done.includes(clip.id)}
              onDone={(on) => change((r) => ({ done: on ? [...new Set([...r.done, clip.id])] : r.done.filter((x) => x !== clip.id) }))}
              onJoin={besides(job, clips, clip).length ? () => setJoining(clip.id) : null}
              onApart={clip.parts.length > 1 || clip.others.length ? () => change((r) => (clip.parts.length > 1 // what was joined by hand comes apart first
                ? { joined: r.joined.filter((x) => !clip.parts.some((p) => p.id === x)) }
                : { apart: [...new Set([...r.apart, ...clip.others.map((o) => o.id)])] })) : null}
            />
          ))}
        </div>
      ) : working.length ? (
        <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(212px,1fr))]" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <div key={i} className="loading rounded-[16px] aspect-[4/5]" />)}</div>
      ) : <Empty title="No clips were found" text="The videos could not be loaded. Try other links." />}
    </>
  );
}

/** Asks which clip a piece belongs to, with pictures. */
function JoinWith({ clip, job, clips, onJoin, onClose }) {
  if (!clip) return <Sheet open={false} onClose={onClose} title="Join" />;
  const picture = (at) => <Picture src={pictureUrl({ key: clip.key, at }, "&small=1")} eager />;
  return (
    <Sheet open onClose={onClose} title="Which clip does this belong to?">
      <div className="flex items-center gap-4 mb-6">
        <span className="shot !w-20 !aspect-[4/5] !rounded-xl flex-none">{picture(clip.parts[0].pictures[0])}</span>
        <p className="text-muted">This piece goes from {clock(clip.start)} to {clock(clip.end)}. Click the picture that shows the same clip.</p>
      </div>
      <div className="grid grid-cols-2 gap-4 max-w-[420px]">
        {besides(job, clips, clip).map((beside) => (
          <button key={beside.where} className="text-left rounded-[16px] hover:ring-2 ring-mark p-1.5" onClick={() => onJoin(clip, beside)}>
            <span className="shot !aspect-[4/5] block">{picture(beside.cut.pictures[0])}</span>
            <span className="block font-semibold mt-2 px-1">The one {beside.where}</span>
            <span className="block small text-muted num px-1 pb-1">{clock(beside.cut.start)} to {clock(beside.cut.end)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function ClipCard({ clip, total, active, said, onSaid, lens, opened, onLens, choice, onChoose, done, onDone, onJoin, onApart }) {
  const [playing, setPlaying] = useState(false);
  const picture = clip.pictures[choice.picture] || clip.pictures[0];
  const video = useRef(null);

  return (
    <article className={done ? "opacity-45 hover:opacity-100 focus-within:opacity-100 transition-opacity" : ""}>
      <div className="relative">
      <Glow src={pictureUrl(picture, "&small=1")} />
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
        <span className="absolute z-[1] left-2 top-2 grid justify-items-start gap-1">
          {clip.uses > 1 && <span className="on-shot !static !bg-mark text-ink">In {clip.uses} of {total} videos</span>}
          {said?.place && <span className={`on-shot !static ${said.place <= 3 ? "!bg-text text-ink" : ""}`}>{placeName(said.place)}</span>}
        </span>
        <button
          className={`absolute z-[1] right-2 top-2 grid place-items-center w-8 h-8 rounded-full ${done ? "bg-mark text-ink" : "bg-[rgb(18_18_20/0.74)] text-text hover:bg-black"}`}
          onClick={() => onDone(!done)} aria-pressed={done} aria-label={done ? "Not finished yet" : "Mark as finished"} title={done ? "Finished" : "Mark as finished"}
        ><Icon name="check" size={16} /></button>
      </div>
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
        <a className="btn btn-small flex-1" href={lens} target="_blank" rel="noopener" onClick={onLens}><Icon name={opened ? "check" : "search"} size={16} />{onJoin && onApart ? "Lens" : "Google Lens"}</a>
        <button className={`btn btn-small btn-icon ${choice.noList ? "!bg-mark !text-ink" : ""}`} aria-pressed={choice.noList} aria-label="Cut off the side with the ranking list" title="Cut off the side with the ranking list" onClick={() => onChoose({ noList: !choice.noList })}><Icon name="text" size={16} /></button>
        {onJoin && <button className="btn btn-small btn-icon" aria-label="Join with another clip" title="Part of another clip? Join them" onClick={onJoin}><Icon name="join" size={16} /></button>}
        {onApart && <button className="btn btn-small btn-icon" aria-label="Take apart again" title="Not the same clip: take apart again" onClick={onApart}><Icon name="close" size={16} /></button>}
      </div>
      {said && <Said said={said} onOpen={onSaid} />}
    </article>
  );
}
