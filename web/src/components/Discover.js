"use client";

import { useMemo, useState } from "react";
import NeedKey from "@/components/NeedKey";
import { useAmbient } from "@/components/Ambient";
import { Choices, Empty, Icon, LoadingShots, PageHead, Picture, Spinner, VideoCard, formatNumber, plural, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { daysOld, groupTopics, searchCost, searchMarket, viewsPerHour } from "@/lib/radar";
import { useStore } from "@/lib/useStore";

const VIEWS = [
  { value: "new", label: "New channels" },
  { value: "fast", label: "Fastest videos" },
  { value: "topics", label: "Hot topics" },
  { value: "channels", label: "Top channels" },
];
const PERIODS = [
  { value: 1, label: "Today" }, { value: 3, label: "3 days" }, { value: 7, label: "Week" }, { value: 30, label: "Month" }, { value: 60, label: "2 months" },
];
const AGES = [30, 60, 90].map((n) => ({ value: n, label: `Under ${n} days old` }));
const MINIMUM = [[1e5, "100K"], [1e6, "1M"], [5e6, "5M"], [1e7, "10M"]].map(([value, label]) => ({ value, label: `${label}+ views` }));
const SHOWN = 60;

export default function Discover({ active }) {
  const { apiKey, keyLoaded, openTopic } = useApp();
  const toast = useToast();
  const [searches] = useStore("searches");
  const [view, setView] = useState("new");
  const [days, setDays] = useState(30);
  const [age, setAge] = useState(60);
  const [least, setLeast] = useState(1e6);
  const [busy, setBusy] = useState(null);
  const found = searches?.[String(days)];

  async function search(deep) {
    setBusy(days);
    try {
      const { missed } = await searchMarket(days, apiKey, { deep });
      if (missed) toast(`${missed} of the searches did not work, so some videos may be missing.`, true);
    } catch (err) {
      toast(err.message, true);
    } finally {
      setBusy(null);
    }
  }

  const videos = useMemo(() => (found?.videos || []).filter((v) => v.views >= least && daysOld(v.publishedAt) <= days + 1), [found, least, days]);
  const newest = useMemo(() => videos
    .map((v) => ({ ...v, channel: found.channels[v.channelId] }))
    .filter((v) => v.channel && daysOld(v.channel.startedAt) <= age)
    .sort((a, b) => b.views - a.views), [videos, found, age]);
  const fastest = useMemo(() => [...videos].sort((a, b) => viewsPerHour(b) - viewsPerHour(a)), [videos]);
  const topics = useMemo(() => groupTopics([...videos].sort((a, b) => b.views - a.views))
    .map((g) => ({ ...g, makers: new Set(g.videos.map((v) => v.channelId)).size, views: g.videos.reduce((s, v) => s + v.views, 0) }))
    .filter((g) => g.makers >= 2).sort((a, b) => b.makers - a.makers || b.views - a.views), [videos]);
  const channels = useMemo(() => {
    const all = {};
    for (const v of found?.videos || []) {
      const c = (all[v.channelId] ??= { id: v.channelId, title: v.channelTitle, views: 0, videos: [] });
      c.views += v.views;
      c.videos.push(v);
    }
    return Object.values(all).filter((c) => c.views >= least).sort((a, b) => b.views - a.views);
  }, [found, least]);

  useAmbient(active, { new: newest[0], fast: fastest[0], topics: topics[0]?.videos[0], channels: channels[0]?.videos[0] }[view]?.thumbnail);

  const empty = { new: !newest.length, fast: !fastest.length, topics: !topics.length, channels: !channels.length }[view];

  return (
    <>
      <PageHead title="Discover" text={found ? `${found.videos.length} ranking Shorts, searched ${timeAgo(found.at)}.` : "Ranking Shorts that are taking off on YouTube."}>
        <select className="field" aria-label="Time" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <button className="btn btn-main" disabled={!apiKey || busy} onClick={() => search(false)}>{busy ? <Spinner /> : <Icon name="search" />}{found ? "Search again" : "Search"}</button>
      </PageHead>

      {keyLoaded && !apiKey ? <NeedKey /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-6">
            <Choices label="Show" options={VIEWS} value={view} onChange={setView} />
            <select className="field" aria-label="Least views" value={least} onChange={(e) => setLeast(Number(e.target.value))}>
              {MINIMUM.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            {view === "new" && (
              <select className="field" aria-label="Channel age" value={age} onChange={(e) => setAge(Number(e.target.value))}>
                {AGES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            )}
          </div>

          {busy === days && !found ? <LoadingShots /> : !found ? (
            <Empty title="Start a search" text={`It takes a few seconds and uses ${searchCost(false).toLocaleString("en-US")} of your 10,000 free YouTube points for the day. The results stay saved.`}>
              <button className="btn btn-main" disabled={!apiKey || busy} onClick={() => search(false)}>Search now</button>
            </Empty>
          ) : empty ? (
            <Empty title="Nothing fits these filters" text="Lower the views, choose a longer time, or search with more words.">
              <button className="btn btn-main" disabled={busy} onClick={() => search(true)}>{busy && <Spinner />}Search with more words</button>
            </Empty>
          ) : (
            <>
              {view === "new" && (
                <div className="grid-shots">
                  {newest.slice(0, SHOWN).map((v) => (
                    <VideoCard key={v.id} video={v} badge={`Channel ${plural(Math.max(1, Math.round(daysOld(v.channel.startedAt))), "day")} old`}>
                      <p className="small text-muted num">{plural(v.channel.videoCount, "video")}, {v.channel.subscribers == null ? "hidden subscribers" : `${formatNumber(v.channel.subscribers)} subscribers`}</p>
                      <button className="btn btn-small mt-2.5" onClick={() => openTopic(v.title)}>Look at topic</button>
                    </VideoCard>
                  ))}
                </div>
              )}
              {view === "fast" && (
                <div className="grid-shots">
                  {fastest.slice(0, SHOWN).map((v) => (
                    <VideoCard key={v.id} video={v} badge={`${formatNumber(viewsPerHour(v))} per hour`}>
                      <button className="btn btn-small mt-2.5" onClick={() => openTopic(v.title)}>Look at topic</button>
                    </VideoCard>
                  ))}
                </div>
              )}
              {view === "topics" && (
                <ul className="panel divide-y divide-line overflow-hidden">
                  {topics.slice(0, SHOWN).map((t) => (
                    <li key={t.topic}>
                      <button className="w-full text-left flex items-center gap-4 p-3 hover:bg-raised" onClick={() => openTopic(t.topic)}>
                        <span className="flex gap-1 flex-none">{t.videos.slice(0, 3).map((v) => <span key={v.id} className="shot !w-11 !rounded-md"><Picture src={v.thumbnail} /></span>)}</span>
                        <span className="min-w-0 flex-1"><span className="heading block truncate">{t.topic}</span><span className="small text-muted">{t.makers} channels made it</span></span>
                        <span className="num font-bold whitespace-nowrap">{formatNumber(t.views)} views</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {view === "channels" && (
                <ol className="panel divide-y divide-line overflow-hidden">
                  {channels.slice(0, SHOWN).map((c, i) => {
                    const more = found.channels[c.id];
                    return (
                      <li key={c.id}>
                        <a className="flex items-center gap-4 p-3 hover:bg-raised" href={`https://www.youtube.com/channel/${c.id}/shorts`} target="_blank" rel="noopener noreferrer">
                          <span className="rank text-[34px] w-12 text-center flex-none">{i + 1}</span>
                          <span className="shot !w-11 !rounded-md flex-none"><Picture src={c.videos[0].thumbnail} /></span>
                          <span className="min-w-0 flex-1"><span className="heading block truncate">{c.title}</span>
                            <span className="small text-muted">{[more?.subscribers != null && `${formatNumber(more.subscribers)} subscribers`, more && `started ${timeAgo(more.startedAt)}`, `${c.videos.length} found`].filter(Boolean).join(", ")}</span></span>
                          <span className="num font-bold whitespace-nowrap">{formatNumber(c.views)} views</span>
                        </a>
                      </li>
                    );
                  })}
                </ol>
              )}
              <p className="mt-8 small text-muted flex flex-wrap items-center gap-3">
                Missing something? A search with more words uses {searchCost(true).toLocaleString("en-US")} points.
                <button className="btn btn-small" disabled={busy} onClick={() => search(true)}>{busy && <Spinner />}Search with more words</button>
              </p>
            </>
          )}
        </>
      )}
    </>
  );
}
