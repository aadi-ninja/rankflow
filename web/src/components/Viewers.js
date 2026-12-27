"use client";

// What viewers wrote about the clips: reads the comments live and shows which clip they liked most.
import { useMemo, useState } from "react";
import { Icon, Picture, Sheet, Spinner, plural } from "@/components/ui";
import { cutList } from "@/components/VideoCheck";
import { useApp } from "@/lib/app";
import { commentsOf, readAgain, timedJudge, useComments } from "@/lib/comments";
import { pictureUrl } from "@/lib/finder";
import { FEELING_NAMES } from "@/lib/opinions";
import { topicName } from "@/lib/topics";

export const youtubeId = (url) => url?.match(/(?:youtu\.be\/|\/shorts\/|[?&]v=)([\w-]{11})/)?.[1] || null;
const amount = (n) => (n >= 1000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n) : String(n));

// The page asks for the cuts again and again. The same cuts give the same object, so nothing is worked out twice.
const seen = new Map();
function steady(value) {
  const name = JSON.stringify(value);
  if (!seen.has(name)) {
    if (seen.size > 8) seen.delete(seen.keys().next().value);
    seen.set(name, value);
  }
  return seen.get(name);
}

/** Everything viewers said about these clips, up to date while the comments come in. */
export function useViewers(job, clips, names) {
  const { apiKey, keyLoaded } = useApp();
  const ids = job.videos.map((v) => youtubeId(v.url)).filter(Boolean);
  const version = useComments(ids, apiKey);
  const cuts = steady(job.videos.filter((v) => v.info && youtubeId(v.url)).map((v) => ({
    key: v.key, id: youtubeId(v.url), title: v.info.title,
    cuts: cutList(v, clips).filter((r) => r.clip).map(({ start, end, clip }) => {
      const parts = v.info.clips.map((c, i) => ({ ...c, id: `${v.key}:${i}` })).filter((c) => c.start >= start && c.start < end);
      return { start, end, rank: parts.find((c) => c.rank)?.rank, card: clip.id, ids: parts.map((c) => c.id), at: parts[0].pictures[0] };
    }),
  })));
  const said = useMemo(() => timedJudge(cuts, names, version), [cuts, names, version]);
  const read = ids.map(commentsOf).filter(Boolean);
  const loading = !apiKey || read.length < ids.length || read.some((v) => v.state === "loading");
  // "place" is 1 for the clip viewers liked most. It is given once everything is read, so no card jumps around before that.
  const cards = useMemo(() => new Map(said.clips.map((c, i) => [c.card, { ...c, place: loading ? null : i + 1 }])), [said, loading]);
  return { ...said, cards, loading, cuts, ids, others: job.videos.length - ids.length, noKey: keyLoaded && !apiKey, again: () => readAgain(ids, apiKey) };
}

const comments = (n) => `${n.toLocaleString("en-US")} comment${n === 1 ? "" : "s"}`;
const count = (r) => `${comments(r.comments.length)}${r.good + r.bad > r.comments.length ? `, ${amount(r.good + r.bad - r.comments.length)} likes` : ""}`;
const mood = (r) => r.feelings.slice(0, 2).map((f) => FEELING_NAMES[f]).join(", ");

/** The panel above the clips. */
export default function Viewers({ viewers, clips, done, onName, onOpen }) {
  const { apiKey, go } = useApp();
  const [all, setAll] = useState(false);
  const { cards, loading, ids, cuts, others, noKey, found, open, again } = viewers;
  if (!ids.length) return null;
  if (noKey) return (
    <section className="note flex items-center gap-4 mb-9">
      <span className="flex-1">Add your free YouTube key to see which clips the viewers liked most.</span>
      <button className="btn btn-small" onClick={() => go("settings")}>Open Settings</button>
    </section>
  );

  const videos = ids.map(commentsOf).filter(Boolean);
  const read = videos.reduce((sum, v) => sum + v.comments.length, 0);
  const total = videos.reduce((sum, v) => sum + Math.max(v.total || 0, v.comments.length), 0);
  const failed = videos.filter((v) => v.state === "failed");
  const off = videos.filter((v) => v.state === "off").length;
  const stopped = videos.some((v) => v.state === "stopped");
  const noNumbers = done ? cuts.filter((v) => v.cuts.length > 1 && !v.cuts.some((c) => c.rank)).length : 0;
  const list = clips.filter((c) => cards.has(c.id)).sort((a, b) => cards.get(b.id).good - cards.get(a.id).good);
  const shown = all ? list : list.slice(0, 5);
  const ask = done && !loading ? open.slice(0, 3) : [];

  return (
    <section className="panel p-5 mb-9" aria-label="What viewers liked">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="heading">What viewers liked most</h2>
        <p className="small text-muted num" role="status">
          {loading ? `Reading comments, ${read.toLocaleString("en-US")}${total > read ? ` of ${total.toLocaleString("en-US")}` : ""}`
            : `${stopped ? "" : "All "}${comments(read)} read${read ? `, ${found.toLocaleString("en-US")} of them name a clip` : ""}`}
        </p>
        {loading && <Spinner />}
      </div>
      {loading && total > 0 && <span className="bar block mt-3"><i style={{ width: `${Math.min(100, (read / total) * 100)}%` }} /></span>}

      {shown.length > 0 && (
        <ol className="grid gap-1 mt-4 -mx-2">
          {shown.map((clip, i) => {
            const r = cards.get(clip.id);
            return (
              <li key={clip.id}>
                <button className="w-full text-left flex items-center gap-4 p-2 rounded-[14px] hover:bg-raised" onClick={() => onOpen(clip.id)}>
                  <span className="heading num w-5 text-center flex-none">{i + 1}</span>
                  <span className="shot !w-12 !aspect-[4/5] !rounded-lg flex-none"><Picture src={pictureUrl(clip.pictures[0], "&small=1")} eager /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block"><span className="font-semibold">{mood(r) || "Talked about"}</span> <span className="small text-muted num ml-1">{count(r)}</span></span>
                    <span className="block text-muted line-clamp-2 [overflow-wrap:anywhere]">{r.best.text}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {list.length > 5 && <button className="btn btn-plain btn-small mt-2 -ml-2" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${list.length}`}</button>}
      {!list.length && done && !loading && read > 0 && <p className="text-muted mt-3">No comment names one of the clips.</p>}

      {ask.map(({ key, word, times }) => {
        const video = cuts.find((v) => v.key === key);
        return (
          <div key={key + word} className="mt-4 pt-4 border-t border-line">
            <p className="mb-2">{times} comments talk about <b>{word}</b>. Which clip is that? <span className="small text-muted">{topicName(video.title)}</span></p>
            <div className="flex flex-wrap items-center gap-2">
              {video.cuts.map((c, i) => (
                <button key={c.ids[0]} className="shot !w-12 !aspect-[4/5] !rounded-lg flex-none hover:ring-2 ring-mark" aria-label={`Clip ${i + 1}`} onClick={() => onName(key, word, c.ids[0])}>
                  <Picture src={pictureUrl({ key, at: c.at }, "&small=1")} eager />
                </button>
              ))}
              <button className="btn btn-plain btn-small" onClick={() => onName(key, word, "")}>None</button>
            </div>
          </div>
        );
      })}

      {(failed.length > 0 || off > 0 || stopped || others > 0 || noNumbers > 0) && (
        <div className="small text-muted mt-4 grid gap-1">
          {failed.length > 0 && <p className="text-bad">{failed[0].error} <button className="underline underline-offset-4" onClick={again}>Try again</button></p>}
          {stopped && <p>Stopped here to keep some of today&apos;s free YouTube points for the other pages. The rest can be read tomorrow.</p>}
          {off > 0 && <p>{plural(off, "video")} {off === 1 ? "has" : "have"} comments turned off.</p>}
          {others > 0 && <p>Comments can only be read on YouTube, so {plural(others, "video")} {others === 1 ? "is" : "are"} left out here.</p>}
          {noNumbers > 0 && <p>In {plural(noNumbers, "video")} the ranking numbers could not be read. Comments like &quot;number 3&quot; are left out there.</p>}
        </div>
      )}
    </section>
  );
}

/** The clips viewers liked most come first, those nobody wrote about stay behind them in their old order. */
export function byFavourite(clips, cards) {
  const place = (clip) => cards.get(clip.id)?.place ?? Infinity;
  return [...clips].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}

const ENDS = { one: "st", two: "nd", few: "rd", other: "th" };
const order = new Intl.PluralRules("en-US", { type: "ordinal" });
/** 1 is "1st favourite" */
export const placeName = (n) => `${n}${ENDS[order.select(n)]} favourite`;

/** Under a clip: how viewers liked it. */
export function Said({ said, onOpen }) {
  return (
    <button className="w-full text-left mt-2.5 p-2 -mx-2 rounded-[12px] hover:bg-raised" onClick={onOpen}>
      <span className="small flex items-center gap-1.5"><Icon name="comment" size={14} /><b>{mood(said) || "Viewers"}</b><span className="text-muted num truncate">{comments(said.comments.length)}</span></span>
      <span className="small text-muted line-clamp-2 mt-0.5 [overflow-wrap:anywhere]">{said.best.text}</span>
    </button>
  );
}

const PAGE = 60;

/** All comments about one clip. */
export function CommentList({ clip, said, onClose }) {
  return clip && said ? <List key={clip.id} clip={clip} said={said} onClose={onClose} /> : <Sheet open={false} onClose={onClose} title="Comments" />;
}

function List({ clip, said, onClose }) {
  const [howMany, setHowMany] = useState(PAGE);
  return (
    <Sheet open onClose={onClose} title="What viewers said" footer={<p className="text-muted num">{count(said)}</p>}>
      <div className="flex items-start gap-5">
        <span className="shot !w-24 !aspect-[4/5] !rounded-xl flex-none hidden sm:block sticky top-0"><Picture src={pictureUrl(clip.pictures[0], "&small=1")} eager /></span>
        <div className="flex-1 min-w-0">
          <ul className="divide-y divide-line">
            {said.comments.slice(0, howMany).map((c) => (
              <li key={c.id} className="py-3 first:pt-0">
                <p className="whitespace-pre-line [overflow-wrap:anywhere] line-clamp-6">{c.text}</p>
                {c.likes > 0 && <p className="small text-muted num mt-1">{c.likes.toLocaleString("en-US")} {c.likes === 1 ? "like" : "likes"}</p>}
              </li>
            ))}
          </ul>
          {said.comments.length > howMany && <button className="btn btn-small mt-3" onClick={() => setHowMany(howMany + PAGE * 2)}>Show more</button>}
        </div>
      </div>
    </Sheet>
  );
}
