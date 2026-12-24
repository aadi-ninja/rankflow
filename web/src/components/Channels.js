"use client";

import { useMemo, useState } from "react";
import Insights from "@/components/Insights";
import NeedKey from "@/components/NeedKey";
import { Choices, Empty, Icon, PageHead, Glow, Picture, Spinner, VideoCard, formatNumber, plural, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { daysOld, groupTopics, growth, lastMonth, uploadsOf, withTimes } from "@/lib/numbers";
import { refreshUploads } from "@/lib/radar";
import { useStore } from "@/lib/useStore";
import { findChannel } from "@/lib/youtube";

export default function Channels({ active }) {
  const { apiKey, keyLoaded, openTopic } = useApp();
  const toast = useToast();
  const [channels, setChannels] = useStore("channels");
  const [uploads] = useStore("uploads");
  const [mine, setMine] = useState(true);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => (channels || []).filter((c) => !!c.mine === mine), [channels, mine]);

  async function add(e) {
    e.preventDefault();
    // Several at once, one per line or with commas
    const names = text.split(/[\n,\s]+/).filter(Boolean).slice(0, 25);
    setBusy(true);
    try {
      const found = await Promise.all(names.map((n) => findChannel(n, apiKey)));
      const missing = names.filter((_, i) => !found[i]);
      const fresh = [...new Map(found.filter(Boolean).map((c) => [c.id, { ...c, mine }])).values()];
      if (fresh.length) {
        // Videos first: a channel without videos would be asked for a second time
        try {
          await refreshUploads(fresh, apiKey);
        } finally {
          setChannels((all) => [...all.filter((c) => !fresh.some((f) => f.id === c.id)), ...fresh]);
        }
      }
      setText(missing.join(" "));
      if (missing.length) toast(`Not found: ${missing.join(", ")}. Use the channel's link or its @name.`, true);
      else toast(fresh.length === 1 ? `${fresh[0].title} added.` : `${fresh.length} channels added.`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  const videos = useMemo(() => uploadsOf(list, uploads || {}), [list, uploads]);
  const top = useMemo(() => [...videos].filter((v) => daysOld(v.publishedAt) < 30).sort((a, b) => b.views - a.views)[0], [videos]);
  const winners = useMemo(() => videos.filter((v) => v.times >= 2).sort((a, b) => b.times - a.times).slice(0, 12), [videos]);
  // Topics with at least two videos, so one lucky video does not decide
  const topics = useMemo(() => groupTopics([...videos].sort((a, b) => b.views - a.views)).filter((g) => g.videos.length >= 2 && g.videos.every((v) => v.times != null))
    .map((g) => ({ ...g, times: g.videos.reduce((s, v) => s + v.times, 0) / g.videos.length })).sort((a, b) => b.times - a.times), [videos]);

  return (
    <>
      <PageHead title="Channels" text={mine ? "Your own channels. RankFlow learns what works for you and warns you about repeats." : "Channels to watch. Their hits show up on the Today page."}>
        <Choices label="Whose channels" options={[{ value: true, label: "Mine" }, { value: false, label: "Rivals" }]} value={mine} onChange={setMine} />
      </PageHead>

      {keyLoaded && !apiKey ? <NeedKey /> : (
        <>
          <form onSubmit={add} className="flex gap-2 max-w-xl">
            <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder={mine ? "@yourchannel or its link" : "@rival1 @rival2 or links"} aria-label="Channel names or links" readOnly={busy} />
            <button className="btn btn-main" disabled={!text.trim() || busy || !apiKey}>{busy ? <Spinner /> : <Icon name="plus" />}Add</button>
          </form>

          {channels && !list.length ? (
            <div className="mt-8"><Empty title={mine ? "Add your two channels" : "Add the channels you check by hand"} text={mine ? "Then RankFlow can tell you if you already made a topic." : "You can paste many at once. They are checked again every 3 hours while RankFlow is open."} /></div>
          ) : (
            <>
              <ul className="grid gap-3 mt-6">
                {list.map((c) => <ChannelRow key={c.id} channel={c} saved={uploads?.[c.id]} onRemove={() => setChannels((all) => all.filter((x) => x.id !== c.id))} />)}
              </ul>
              {mine && list.length > 0 && (
                <p className="small text-muted mt-4 max-w-[78ch]">
                  These are the views on the Shorts you posted in the last 30 days. YouTube Studio also counts new views on your older videos, so its number can be higher.
                  {list.some((c) => growth(uploads?.[c.id]?.totals)) ? "" : " RankFlow notes your total once a day, so from tomorrow you also see the new views on all your videos."}
                </p>
              )}
            </>
          )}

          {mine && list.length > 0 && <Insights channels={list} uploads={uploads} />}

          {!mine && topics.length > 0 && (
            <section className="mt-12">
              <h2 className="heading">What works for them</h2>
              <p className="text-muted mt-1 mb-4">Topics made at least twice, compared with the usual views of each channel.</p>
              <ul className="panel divide-y divide-line overflow-hidden">
                {topics.slice(0, 10).map((t) => (
                  <li key={t.topic}>
                    <button className="w-full text-left flex items-center gap-4 px-4 py-3 hover:bg-raised" onClick={() => openTopic(t.topic)}>
                      <span className={`heading num w-16 flex-none ${t.times >= 1.5 ? "text-mark" : t.times < 0.7 ? "text-muted" : ""}`}>{t.times < 10 ? t.times.toFixed(1) : Math.round(t.times)}×</span>
                      <span className="flex-1 min-w-0 font-semibold truncate">{t.topic}</span>
                      <span className="small text-muted whitespace-nowrap">{t.videos.length} videos</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {winners.length > 0 && (
            <section className="mt-12">
              <h2 className="heading mb-4">Biggest hits</h2>
              <div className="grid-shots">
                {winners.map((v) => (
                  <VideoCard key={v.id} video={v} badge={`${v.times < 10 ? v.times.toFixed(1) : Math.round(v.times)}× usual`}>
                    <button className="btn btn-small mt-2.5" onClick={() => openTopic(v.title)}>Look at topic</button>
                  </VideoCard>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

function ChannelRow({ channel: c, saved, onRemove }) {
  const { usual } = withTimes(saved?.videos);
  const month = lastMonth(saved?.videos);
  const more = growth(saved?.totals);
  const since = more && new Date(more.since).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <li className="panel flex flex-wrap items-center gap-x-5 gap-y-4 p-4 sm:pl-5">
      <span className="relative flex-none"><Glow src={c.picture} className="glow-round" /><span className="relative block w-14 h-14 rounded-full overflow-hidden bg-raised ring-1 ring-white/25 [&>img]:w-full [&>img]:h-full"><Picture src={c.picture} /></span></span>
      <span className="min-w-0 flex-1 basis-40">
        <a className="heading truncate block hover:text-mark" href={`https://www.youtube.com/channel/${c.id}/shorts`} target="_blank" rel="noopener noreferrer">{c.title}</a>
        <span className="small text-muted num">{c.subscribers != null && `${formatNumber(c.subscribers)} subscribers`}</span>
      </span>
      {saved ? (
        <dl className="flex flex-wrap gap-x-9 gap-y-3 num">
          <Stat label="Last 30 days" value={`${formatNumber(month.views)} views`} note={`from ${plural(month.count, "new Short")}`} />
          <Stat label="Best new Short" value={formatNumber(month.best)} note={usual != null ? `${formatNumber(usual)} is usual` : ""} />
          {more && <Stat label="All videos" value={`+${formatNumber(more.views)}`} note={`new views since ${since}`} />}
        </dl>
      ) : <span className="small text-muted">Loading</span>}
      <button className="btn btn-plain btn-icon" aria-label={`Remove ${c.title}`} onClick={onRemove}><Icon name="trash" /></button>
    </li>
  );
}

const Stat = ({ label, value, note }) => (
  <div className="min-w-[96px]">
    <dt className="small text-muted">{label}</dt>
    <dd className="heading !text-[22px] whitespace-nowrap">{value}</dd>
    <dd className="small text-muted whitespace-nowrap">{note}</dd>
  </div>
);
