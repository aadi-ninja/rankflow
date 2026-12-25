"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TeamSheet, { Face, Finders, firstName } from "@/components/Team";
import TopicPage, { ClipPicture } from "@/components/TopicPage";
import { Empty, Icon, PageHead, Spinner, plural, timeAgo, useToast } from "@/components/ui";
import Welcome from "@/components/Welcome";
import { useApp } from "@/lib/app";
import { ORDERS } from "@/lib/clips";
import { useDetails } from "@/lib/details";
import { addTopic, loadLibrary, useLibrary, wantClips } from "@/lib/library";
import { useDownloads } from "@/lib/useDownloads";

// Every typed word has to appear in the topic name, in any order
const matches = (topic, query) => query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => (topic.topic_name || "").toLowerCase().includes(word));

// ── What is new ── Clips of others that came since this topic was opened last
const SEEN = "rf_seen";
function readSeen() {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN));
    if (seen) return seen;
    const first = { from: new Date().toISOString() }; // everything from before the first visit is old
    localStorage.setItem(SEEN, JSON.stringify(first));
    return first;
  } catch {
    return { from: new Date().toISOString() };
  }
}

const ORDER = "rf_order";
function readOrder() {
  const kept = localStorage.getItem(ORDER);
  return ORDERS.some((o) => o.value === kept) ? kept : ORDERS[0].value;
}

const NEW_MS = 2 * 864e5;
const isNew = ({ created_at }) => Date.now() - new Date(created_at) < NEW_MS;

const topicInAddress = () => location.hash.match(/^#library\/(.+)$/)?.[1] || null;

export default function Library({ active }) {
  const { user, apiKey } = useApp();
  const toast = useToast();
  const { topics, clips, team, teams, loading, error } = useLibrary(user, active);
  const [by, setBy] = useState(readOrder);
  const downloads = useDownloads(toast, { by, key: apiKey });
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState(null);
  const [opened, setOpened] = useState(topicInAddress);
  const [showTeam, setShowTeam] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  const place = useRef(0); // how far the list was scrolled

  const people = useMemo(() => new Map((team?.members || []).map((m) => [m.id, m])), [team]);
  const topic = topics?.find((t) => t.id === opened) || null;
  const chosen = people.has(person) ? person : null;
  const shown = (topics || []).filter((t) => matches(t, query) && (!chosen || t.user_id === chosen || t.clips.some((c) => c.user_id === chosen)));

  // The numbers of new clips are there before their topic is opened
  useDetails(!topic && active ? Object.values(clips).flat().filter(isNew).slice(-100) : null, apiKey);

  function sortBy(order) {
    localStorage.setItem(ORDER, order);
    setBy(order);
  }

  // The back button of the browser leaves a topic
  useEffect(() => {
    const move = () => { if (location.hash.startsWith("#library")) setOpened(topicInAddress()); };
    window.addEventListener("popstate", move);
    return () => window.removeEventListener("popstate", move);
  }, []);

  const last = topic?.last;
  useEffect(() => {
    if (!opened || !last) return;
    wantClips(opened);
    queueMicrotask(() => setSeen((now) => {
      const next = { ...now, [opened]: new Date().toISOString() };
      try { localStorage.setItem(SEEN, JSON.stringify(next)); } catch { /* only the mark comes back */ }
      return next;
    }));
  }, [opened, last]);

  function open(id) {
    place.current = window.scrollY;
    history.pushState(null, "", `#library/${id}`);
    setOpened(id);
    window.scrollTo(0, 0);
  }

  function close() {
    history.pushState(null, "", "#library");
    setOpened(null);
    requestAnimationFrame(() => window.scrollTo(0, place.current));
  }

  const newIn = (t) => t.clips.filter((c) => c.user_id !== user.id && c.created_at > (seen[t.id] || seen.from)).length;

  return (
    <>
      {/* Shows that something is loading, without moving the page */}
      <div className={`load-line ${loading ? "" : "opacity-0"}`} role={loading ? "progressbar" : undefined} aria-label="Loading the library" />
      <Welcome team={team} teams={teams} loaded={!!topics} />
      {error && <p className="note note-bad mb-5 flex items-center justify-between gap-4">{error}<button className="btn btn-small" onClick={loadLibrary}>Try again</button></p>}

      {topic ? <TopicPage key={topic.id} topic={topic} clips={clips[topic.id]} people={people} downloads={downloads} by={by} onSort={sortBy} onBack={close} /> : (
        <>
          <PageHead title="Library">
            <input className="field !w-56" type="search" placeholder="Search topics" aria-label="Search topics" value={query} onChange={(e) => setQuery(e.target.value)} />
            {teams && <button className="btn" onClick={() => setShowTeam(true)}><Icon name="channels" />{team ? "Team" : "Work together"}</button>}
          </PageHead>

          {people.size > 1 && (
            <div className="choices mb-6" role="group" aria-label="Whose clips">
              <button aria-pressed={!chosen} onClick={() => setPerson(null)}>Everyone</button>
              {[...people.values()].map((m) => (
                <button key={m.id} className="inline-flex items-center gap-2" aria-pressed={chosen === m.id} onClick={() => setPerson(m.id)}><Face person={m} size={20} />{m.id === user.id ? "You" : firstName(m)}</button>
              ))}
            </div>
          )}

          <ul className="grid-topics">
            {topics && !query && <li><NewTopic team={people.size > 1} /></li>}
            {!topics && !error && Array.from({ length: 8 }, (_, i) => <li key={i} className="loading rounded-[22px] h-[262px]" aria-hidden="true" />)}
            {shown.map((t) => (
              <TopicCard key={t.id} topic={t} clips={clips[t.id]} people={people} userId={user.id} fresh={newIn(t)} progress={downloads.progressOf(t.id)} onOpen={() => open(t.id)} onDownload={() => downloads.downloadMany(t, clips[t.id])} />
            ))}
          </ul>
          {topics?.length > 0 && !shown.length && <div className="mt-6"><Empty title="Nothing found" text="Try fewer or different words, or choose Everyone." /></div>}
        </>
      )}
      <TeamSheet open={showTeam} onClose={() => setShowTeam(false)} team={team} userId={user.id} />
    </>
  );
}

function TopicCard({ topic, clips, people, userId, fresh, progress, onOpen, onDownload }) {
  const box = useRef(null);
  const count = topic.clips.length;

  // Pictures are only loaded for topics that are on the screen, or almost
  useEffect(() => {
    if (!count) return;
    const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) wantClips(topic.id); }, { rootMargin: "400px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [topic.id, count]);

  return (
    <li ref={box} className="topic panel panel-link">
      <button className="topic-open" onClick={onOpen} aria-label={`Open ${topic.topic_name}`} />
      <div className="grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((i) => <span key={i} className={`shot topic-shot ${i < count && !clips ? "loading" : ""}`}>{clips?.[i] && <ClipPicture key={clips[i].id} clip={clips[i]} />}</span>)}
        {!count && <span className="absolute inset-x-0 top-[66px] text-center small text-muted">No clips yet</span>}
        {fresh > 0 && <span className="on-shot left-5 top-5 !bg-mark text-ink">{fresh} new</span>}
      </div>
      <h2 className="font-bold text-[16px] leading-snug mt-3.5 line-clamp-1" title={topic.topic_name}>{topic.topic_name}</h2>
      {progress ? (
        <div className="mt-3 mb-1" role="progressbar" aria-valuenow={Math.round(progress.percent)} aria-label={`Downloading ${topic.topic_name}`}>
          <p className="small text-muted num mb-1.5">{progress.done} of {progress.total} done</p>
          <div className="bar"><i style={{ width: `${progress.percent}%` }} /></div>
        </div>
      ) : (
        <div className="flex items-end justify-between gap-2 mt-1.5 small text-muted num min-h-11">
          <span className="min-w-0 grid gap-1.5">
            <Finders topic={topic} people={people} userId={userId} />
            <span>{plural(count, "clip")}, {timeAgo(topic.last)}</span>
          </span>
          {count > 0 && <button className="btn btn-icon relative z-[2]" disabled={!clips} onClick={onDownload} aria-label={`Download all clips of ${topic.topic_name}`} title="Download all"><Icon name="down" /></button>}
        </div>
      )}
    </li>
  );
}

function NewTopic({ team }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef(null);

  const add = useCallback(async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await addTopic(name.trim());
      setName("");
      toast("Topic added. It is in the RankFlow extension now.");
    } catch (err) {
      toast(err.message, true);
    }
    setBusy(false);
  }, [name, toast]);

  return (
    <form className="topic topic-new" onSubmit={add} onClick={() => field.current.focus()}>
      <span className="grid place-items-center w-11 h-11 rounded-full bg-raised"><Icon name="plus" size={22} /></span>
      <div>
        <h2 className="font-bold text-[16px]">New topic</h2>
        <p className="small text-muted mt-1">{team ? "Your team can add clips to it with the extension." : "Then add clips to it with the extension."}</p>
      </div>
      <div className="flex gap-2 mt-auto">
        <input ref={field} className="field !min-h-[42px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="Funniest goats" aria-label="Name of the new topic" maxLength={200} />
        <button className="btn btn-main" disabled={!name.trim() || busy}>{busy ? <Spinner /> : "Add"}</button>
      </div>
    </form>
  );
}
