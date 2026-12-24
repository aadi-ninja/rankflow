"use client";

import { useMemo, useState } from "react";
import { Choices, Icon, Picture, formatNumber, plural, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { insightsOf, risingOf } from "@/lib/insights";
import { daysOld } from "@/lib/numbers";
import { sameTopic } from "@/lib/topics";
import { useStore } from "@/lib/useStore";

const times = (n) => `${n < 10 ? n.toFixed(1).replace(/\.0$/, "") : Math.round(n)}×`;
const day = (date) => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const small = (title) => title.toLowerCase();

/** What to say about each finding. */
function words(a, { usual, followUp, advice }) {
  const than = `${formatNumber(a.usual)} against ${formatNumber(a.others)} for the others`;
  switch (a.kind) {
    case "again": return ["Make a second one", a.title, `It got ${formatNumber(a.videos[0].views)}, ${times(a.videos[0].views / usual)} your usual, and you never tried it again.${followUp && a === advice.find((o) => o.kind === "again")
      ? ` The second try of your hits usually gets ${formatNumber(followUp.views)}. Less than the first, but ${times(followUp.views / usual)} a usual Short.` : ""}`];
    case "next": return [`Make part ${a.part}`, a.title, "The last three each did better than the one before."];
    case "stop": return ["Stop making", a.title, `The last one got ${formatNumber(a.videos.at(-1).views)}, less than your usual ${formatNumber(usual)}. The best one got ${formatNumber(Math.max(...a.videos.map((v) => v.views)))}.`];
    case "length": return a.times > 1
      ? [`Keep them at ${a.seconds} seconds or less`, "", `Your short ones usually get ${formatNumber(a.usual)}. The longer ones get ${formatNumber(a.others)}.`]
      : [`Make them longer than ${a.seconds} seconds`, "", `Your long ones usually get ${formatNumber(a.others)}. The shorter ones get ${formatNumber(a.usual)}.`];
    case "time": return [`Post ${a.times > 1 ? "more" : "less"} ${a.title}`, "", `Shorts posted then usually get ${than}.`];
    case "busy": return a.times > 1
      ? ["Post 3 or more on one day", "", `On those days each Short usually gets ${than}.`]
      : ["Post 2 a day at most", "", `On days with 3 or more, each Short usually gets ${than}.`];
    case "wordUp": return [`Use "${a.title}" ideas more`, "", `${plural(a.videos.length, "Short")} with this word usually get ${than}.`];
    default: return [`Use "${a.title}" ideas less`, "", `${plural(a.videos.length, "Short")} with this word usually get ${than}.`];
  }
}

const DO = ["again", "next", "length", "time", "busy", "wordUp"];

/** Personal advice for my channels, made from their own numbers. */
export default function Insights({ channels, uploads }) {
  const [chosen, setChosen] = useState(null);
  const channel = channels.find((c) => c.id === chosen) || channels[0];
  const saved = uploads?.[channel.id];
  const found = useMemo(() => insightsOf(saved?.videos), [saved]);
  const rising = useMemo(() => risingOf(saved?.videos, saved?.at).slice(0, 4), [saved]);
  if (!saved) return null;

  return (
    <section className="mt-12" aria-label="Insights">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h2 className="title !text-[28px]">What to do next</h2>
        {channels.length > 1 && <Choices label="Channel" options={channels.map((c) => ({ value: c.id, label: c.title.trim() }))} value={channel.id} onChange={setChosen} />}
      </div>
      {!found ? <p className="note">RankFlow needs at least 12 Shorts on this channel before the numbers mean anything.</p> : (
        <Findings key={channel.id} found={found} rising={rising} />
      )}
    </section>
  );
}

function Findings({ found, rising }) {
  const { usual, trend, advice, checked, shorts, hits, settled } = found;
  const good = advice.filter((a) => DO.includes(a.kind) && !(["length", "time", "busy"].includes(a.kind) && a.times === 1));
  const bad = advice.filter((a) => !good.includes(a));
  return (
    <>
      {trend && (
        <p className={`note mb-4 ${trend.up ? "" : "note-bad"}`}>
          <strong>{trend.up ? "Going up." : "Going down."}</strong> A Short from the last two weeks usually gets {formatNumber(trend.now)}. Before that it was {formatNumber(trend.then)}.
          {!trend.up && trend.below > 1 && ` It is not one bad topic: ${trend.below === trend.count ? `all of the last ${trend.count}` : `${trend.below} of the last ${trend.count}`} are below the old number. Open those in YouTube Studio and look at "Viewed vs swiped away". Only you can see that number.`}
        </p>
      )}

      <div className="panel p-5">
        <dl className="flex flex-wrap gap-x-10 gap-y-3 num mb-5">
          <Fact label="Usual Short" value={formatNumber(usual)} note="half get more, half less" />
          <Fact label="Hits" value={`${hits} of ${settled}`} note={`${formatNumber(usual * 3)} views or more`} />
          <Fact label="Pace" value={`${(shorts.filter((v) => daysOld(v.publishedAt) < 14).length / 2).toFixed(1).replace(/\.0$/, "")} a week`} note="in the last two weeks" />
        </dl>
        <Shorts shorts={shorts} usual={usual} />
      </div>

      {good.length > 0 && <Advice title="Do this" list={good} found={found} />}
      {bad.length > 0 && <Advice title="Stop this" list={bad} found={found} bad />}

      {rising.length > 0 && (
        <>
          <h3 className="heading mt-9 mb-3">Growing fastest right now</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {rising.map((v) => (
              <li key={v.id} className="min-w-0"><a className="panel panel-link flex items-center gap-4 p-3" href={v.url} target="_blank" rel="noopener noreferrer">
                <span className="shot !w-11 !rounded-lg flex-none"><Picture src={v.thumbnail} /></span>
                <span className="min-w-0"><span className="block font-semibold truncate">{v.title}</span><span className="small text-muted num">+{formatNumber(v.perDay)} views a day, {formatNumber(v.views)} in total</span></span>
              </a></li>
            ))}
          </ul>
        </>
      )}

      <p className="small text-muted mt-5 max-w-[78ch]">
        Only things that are clearly more than luck are shown, and every Short is compared with the ones you posted around the same time.
        {checked.length > 0 && ` Also checked, but it makes no clear difference here: ${checked.join(", ")}.`}
        {" "}How long people watch and how many swipe away is only in your YouTube Studio.
      </p>
    </>
  );
}

const Fact = ({ label, value, note }) => (
  <div><dt className="small text-muted">{label}</dt><dd className="heading !text-[22px]">{value}</dd><dd className="small text-muted">{note}</dd></div>
);

function Advice({ title, list, found, bad }) {
  const { openTopic } = useApp();
  const toast = useToast();
  const [plan, setPlan] = useStore("plan");
  const [channels] = useStore("channels");

  function add(topic, videos) {
    setPlan((all) => [...all, { id: crypto.randomUUID(), topic, channelId: channels.find((c) => c.id === videos[0].channelId)?.id || null, date: "", status: "idea", at: Date.now() }]);
    toast("Added to your plan.");
  }

  return (
    <>
      <h3 className="heading mt-9 mb-3">{title}</h3>
      <ul className="grid gap-3 lg:grid-cols-2">
        {list.map((a) => {
          const [what, name, why] = words(a, found);
          const topic = a.topic && !bad ? (a.part ? `${a.title} part ${a.part}` : a.title) : null;
          const planned = topic && (plan || []).some((p) => p.status !== "posted" && sameTopic(p.topic, topic));
          return (
            <li key={a.kind + a.title} className="panel p-5 flex gap-4">
              {a.topic && <span className="shot !w-16 !rounded-xl flex-none self-start"><Picture src={a.videos.at(-1).thumbnail} /></span>}
              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-[16px] leading-snug">{what}{name && <>: <span className={bad ? "" : "text-mark"}>{small(name)}</span></>}</h4>
                <p className="text-muted mt-1">{why}</p>
                {a.topic && a.videos.length > 1 && <p className="small num mt-2" aria-label="Views of each one, oldest first">{a.videos.slice(-6).map((v) => formatNumber(v.views)).join(" → ")}</p>}
                {topic && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button className="btn btn-small" disabled={planned} onClick={() => add(topic, a.videos)}><Icon name={planned ? "check" : "plus"} size={16} />{planned ? "In your plan" : "Add to plan"}</button>
                    <button className="btn btn-small" onClick={() => openTopic(a.title)}>Look at topic</button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Every Short as a dot: when it was posted, and how many views it got. */
function Shorts({ shorts, usual }) {
  const [over, setOver] = useState(null);
  const at = (v) => new Date(v.publishedAt).getTime();
  const first = at(shorts[0]), last = at(shorts.at(-1));
  // Views go from thousands to millions, so each line is 10 times the one below
  const low = Math.floor(Math.log10(Math.max(100, Math.min(...shorts.map((v) => v.views)))));
  const high = Math.ceil(Math.log10(Math.max(...shorts.map((v) => v.views)) * 1.05));
  const x = (t) => 1.5 + ((t - first) / Math.max(1, last - first)) * 97;
  const y = (views) => Math.max(0, ((Math.log10(Math.max(1, views)) - low) / (high - low)) * 100);
  const lines = Array.from({ length: high - low + 1 }, (_, i) => 10 ** (low + i));
  const shown = shorts.find((v) => v.id === over);

  return (
    <figure>
      <figcaption className="small text-muted mb-3">Views of each Short, by the day you posted it</figcaption>
      <div className="flex gap-3">
        <div className="relative w-9 h-[230px] small text-muted num text-right" aria-hidden="true">
          {lines.map((n) => <span key={n} className="absolute right-0 translate-y-1/2" style={{ bottom: `${y(n)}%` }}>{formatNumber(n)}</span>)}
        </div>
        <div className="relative flex-1 h-[230px]" onMouseLeave={() => setOver(null)}>
          {lines.map((n) => <span key={n} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${y(n)}%` }} />)}
          <span className="absolute inset-x-0 border-t-[1.5px] border-dashed border-muted" style={{ bottom: `${y(usual)}%` }} />
          {shorts.map((v) => (
            <a
              key={v.id} href={v.url} target="_blank" rel="noopener noreferrer" aria-label={`${v.title}: ${formatNumber(v.views)} views, ${day(v.publishedAt)}`}
              className="dot" data-on={over === v.id || undefined} style={{ left: `${x(at(v))}%`, bottom: `${y(v.views)}%` }}
              onMouseEnter={() => setOver(v.id)} onFocus={() => setOver(v.id)} onBlur={() => setOver(null)}
            />
          ))}
          {shown && (
            <div className="float absolute z-10 rounded-[13px] px-3.5 py-2.5 w-60 pointer-events-none" style={{ [x(at(shown)) > 55 ? "right" : "left"]: `calc(${x(at(shown)) > 55 ? 100 - x(at(shown)) : x(at(shown))}% + 14px)`, [y(shown.views) > 50 ? "top" : "bottom"]: `${y(shown.views) > 50 ? 100 - y(shown.views) : y(shown.views)}%` }}>
              <strong className="num">{formatNumber(shown.views)} views</strong>
              <span className="small block mt-0.5 line-clamp-2">{shown.title}</span>
              <span className="small text-muted num block mt-0.5">{day(shown.publishedAt)}, {shown.seconds} seconds</span>
            </div>
          )}
        </div>
      </div>
      <div className="flex justify-between small text-muted num mt-2.5 pl-12"><span>{day(first)}</span><span>Dashed line: your usual {formatNumber(usual)}</span><span>{day(last)}</span></div>
      <details className="mt-4">
        <summary className="small text-muted cursor-pointer w-max hover:text-text">Show as a list</summary>
        <div className="max-h-80 overflow-y-auto mt-3">
          <table className="w-full text-left num small">
            <thead className="text-muted"><tr><th className="font-normal py-1.5 pr-4">Posted</th><th className="font-normal pr-4">Short</th><th className="font-normal pr-4 text-right">Seconds</th><th className="font-normal text-right pr-2">Views</th></tr></thead>
            <tbody className="divide-y divide-line">{[...shorts].reverse().map((v) => <tr key={v.id}><td className="py-1.5 pr-4 whitespace-nowrap">{day(v.publishedAt)}</td><td className="pr-4">{v.title}</td><td className="pr-4 text-right">{v.seconds}</td><td className="text-right pr-2">{formatNumber(v.views)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
