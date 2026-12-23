"use client";

import { useMemo, useState } from "react";
import NeedKey from "@/components/NeedKey";
import { Choices, Empty, Icon, PageHead, Picture, Spinner, VideoCard, formatNumber, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { daysOld, groupTopics, refreshUploads, uploadsOf, withTimes } from "@/lib/radar";
import { useStore } from "@/lib/useStore";
import { findChannel } from "@/lib/youtube";

export default function Channels() {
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
        setChannels((all) => [...all.filter((c) => !fresh.some((f) => f.id === c.id)), ...fresh]);
        await refreshUploads(fresh, apiKey);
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
            <ul className="panel divide-y divide-line mt-6 overflow-hidden">
              {list.map((c) => {
                const { usual, videos: own } = withTimes(uploads?.[c.id]?.videos);
                const best = [...own].filter((v) => daysOld(v.publishedAt) < 30).sort((a, b) => b.views - a.views)[0];
                return (
                  <li key={c.id} className="flex items-center gap-4 p-3 pl-4">
                    <span className="relative w-10 h-10 rounded-full overflow-hidden bg-raised flex-none [&>img]:w-full [&>img]:h-full"><Picture src={c.picture} /></span>
                    <span className="min-w-0 flex-1">
                      <a className="font-semibold truncate block hover:text-mark" href={`https://www.youtube.com/channel/${c.id}/shorts`} target="_blank" rel="noopener noreferrer">{c.title}</a>
                      <span className="small text-muted num">{[c.subscribers != null && `${formatNumber(c.subscribers)} subscribers`, usual != null && `${formatNumber(usual)} views is usual`].filter(Boolean).join(", ") || "Loading"}</span>
                    </span>
                    {best && <span className="small text-muted num hidden sm:block text-right">Best this month<br /><span className="text-text font-semibold">{formatNumber(best.views)} views</span></span>}
                    <button className="btn btn-plain btn-icon" aria-label={`Remove ${c.title}`} onClick={() => setChannels((all) => all.filter((x) => x.id !== c.id))}><Icon name="trash" /></button>
                  </li>
                );
              })}
            </ul>
          )}

          {topics.length > 0 && (
            <section className="mt-12">
              <h2 className="heading">{mine ? "What works for you" : "What works for them"}</h2>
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
                    <button className="btn btn-small mt-2.5" onClick={() => openTopic(v.title)}>{mine ? "Make more like this" : "Look at topic"}</button>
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
