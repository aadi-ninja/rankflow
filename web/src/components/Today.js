"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import NeedKey from "@/components/NeedKey";
import { Empty, Icon, PageHead, Glow, Picture, Spinner, VideoCard, formatNumber, plural, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { daysOld, pickToday, uploadsOf } from "@/lib/numbers";
import { searchMarket } from "@/lib/radar";
import { useStore } from "@/lib/useStore";

const dayName = () => new Date().toLocaleDateString("en-CA");

export default function Today({ active }) {
  const { apiKey, keyLoaded, openTopic, go } = useApp();
  const toast = useToast();
  const [saved, setSaved] = useStore("today");
  const [searches] = useStore("searches");
  const [channels] = useStore("channels");
  const [uploads] = useStore("uploads");
  const [plan] = useStore("plan");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const started = useRef(null);
  const ready = channels !== null;

  // One search a day (800 of the 10,000 free points), then the list is made from it
  const search = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { missed } = await searchMarket(30, apiKey);
      setSaved((now) => ({ ...now, day: dayName(), at: Date.now() }));
      if (missed) toast(`${missed} of the searches did not work, so a topic may be missing.`, true);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }, [apiKey, setSaved, toast]);

  useEffect(() => {
    if (!apiKey || !ready || saved?.day === dayName() || started.current === dayName()) return;
    started.current = dayName();
    queueMicrotask(search);
  }, [apiKey, ready, saved, search]);

  const month = searches?.["30"];
  const topics = useMemo(() => (ready ? pickToday({ search: month, channels, uploads }) : []), [ready, month, channels, uploads]);
  const rivals = useMemo(() => (ready
    ? uploadsOf(channels.filter((c) => !c.mine), uploads).filter((v) => v.times >= 2 && daysOld(v.publishedAt) < 10).sort((a, b) => b.times - a.times).slice(0, 6)
    : []), [ready, channels, uploads]);
  const next = (plan || []).filter((p) => p.status !== "posted" && p.date).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);

  return (
    <>
      <PageHead title="Five topics for today" text={saved?.at ? `Checked ${timeAgo(saved.at)}. Topics you made lately come last.` : undefined}>
        {apiKey && <button className="btn" onClick={search} disabled={busy}>{busy ? <Spinner /> : <Icon name="refresh" />}Check again</button>}
      </PageHead>
      {problem && <p className="note note-bad mb-5 flex items-center justify-between gap-4" role="alert">{problem}<button className="btn btn-small" onClick={search}>Try again</button></p>}

      {keyLoaded && !apiKey ? <NeedKey /> : topics.length ? (
        <ol className="grid gap-3">
          {topics.map((t, i) => (
            <li key={t.topic} className="panel panel-link">
              <button onClick={() => openTopic(t.topic)} className="w-full text-left grid grid-cols-[44px_72px_minmax(0,1fr)] sm:grid-cols-[72px_84px_minmax(0,1fr)_auto] items-center gap-4 sm:gap-5 p-4 rounded-[22px]">
                <span className={`rank text-center text-[60px] sm:text-[92px] ${i === 0 ? "text-mark" : "rank-glass"}`}>{i + 1}</span>
                <span className="relative"><Glow src={t.video.thumbnail} className="glow-wide" /><span className="shot"><Picture src={t.video.thumbnail} eager large /></span></span>
                <span className="min-w-0">
                  <span className="heading block !text-[21px]">{t.topic}</span>
                  <span className="block text-muted mt-1 max-w-[56ch]">{t.reason}</span>
                  {t.made && <span className="small text-mark block mt-1">You made this {plural(t.made, "day")} ago</span>}
                </span>
                <span className="hidden sm:block text-right pr-2">
                  <span className="heading num block">{formatNumber(t.video.views)}</span>
                  <span className="small text-muted">views in {plural(Math.max(1, Math.round(daysOld(t.video.publishedAt))), "day")}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : problem ? null : busy || !ready || !keyLoaded || (apiKey && saved?.day !== dayName()) ? (
        <div className="grid gap-3" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <div key={i} className="loading rounded-[22px] h-[181px]" />)}</div>
      ) : (
        <Empty title="Nothing stands out today" text="Watch more rival channels, or look through all results yourself.">
          <button className="btn btn-main" onClick={() => go("channels")}>Add rivals</button>
          <button className="btn" onClick={() => go("discover")}>Open Discover</button>
        </Empty>
      )}

      {rivals.length > 0 && (
        <section className="mt-12">
          <h2 className="heading mb-4">Rivals with a hit</h2>
          <div className="grid-shots">
            {rivals.map((v) => (
              <VideoCard key={v.id} video={v} badge={`${v.times < 10 ? v.times.toFixed(1) : Math.round(v.times)}× usual`}>
                <button className="btn btn-small mt-2.5" onClick={() => openTopic(v.title)}>Look at topic</button>
              </VideoCard>
            ))}
          </div>
        </section>
      )}

      {next.length > 0 && (
        <section className="mt-12">
          <h2 className="heading mb-3">Next in your plan</h2>
          <ul className="panel divide-y divide-line">
            {next.map((p) => (
              <li key={p.id}><button onClick={() => go("plan")} className="w-full text-left px-4 py-3 flex justify-between gap-4 hover:text-mark"><span className="font-semibold truncate">{p.topic}</span><span className="text-muted num whitespace-nowrap">{new Date(p.date + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span></button></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
