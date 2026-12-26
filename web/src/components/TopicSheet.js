"use client";

import { useEffect, useMemo, useState } from "react";
import { Choices, Icon, LoadingShots, Sheet, Spinner, VideoCard, formatNumber, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { loadEarly } from "@/lib/finder";
import { daysOld, madeBefore, titlePrompt } from "@/lib/numbers";
import { searchTopic } from "@/lib/radar";
import { sameTopic, topicName, topicWords } from "@/lib/topics";
import { useStore } from "@/lib/useStore";

const MOST_PICKED = 8;
const SHOWN = 40;
const ORDERS = [{ value: "views", label: "Most viewed" }, { value: "new", label: "Newest" }];
const PERIODS = [{ value: 7, label: "Last 7 days" }, { value: 30, label: "Last 30 days" }, { value: 120, label: "Last 4 months" }];
const FEW_VIEWS = 10000; // nothing to learn from yet

// What was chosen last is used for the next topic too
const CHOICE = "rf_topic_order";
function lastChoice() {
  try {
    const { order, days } = JSON.parse(localStorage.getItem(CHOICE));
    if (ORDERS.some((o) => o.value === order) && PERIODS.some((p) => p.value === days)) return { order, days };
  } catch { /* nothing chosen yet */ }
  return { order: "views", days: 30 };
}

export default function TopicSheet({ topic, onClose }) {
  return (
    <Topic key={topic || ""} topic={topic} onClose={onClose} />
  );
}

function Topic({ topic, onClose }) {
  const { apiKey, findClips } = useApp();
  const toast = useToast();
  const [searches] = useStore("searches");
  const [channels] = useStore("channels");
  const [uploads] = useStore("uploads");
  const [plan, setPlan] = useStore("plan");
  const [live, setLive] = useState({}); // days -> { videos, problem }, nothing while searching
  const [picked, setPicked] = useState([]);
  const [{ order, days }, setChoice] = useState(lastChoice);
  const name = topic ? topicName(topic) : "";
  // The most viewed ones of a month are rarely from this week, so the newest get their own search
  const alsoWeek = order === "new" && days > 7;

  useEffect(() => {
    if (!topic) return;
    for (const d of alsoWeek ? [days, 7] : [days]) {
      searchTopic(name, d, apiKey).then((videos) => ({ videos }), (err) => ({ videos: [], problem: err.message }))
        .then((found) => setLive((all) => ({ ...all, [d]: found })));
    }
  }, [topic, name, days, alsoWeek, apiKey]);

  const needed = [live[days], ...(alsoWeek ? [live[7]] : [])];
  const searching = needed.includes(undefined);
  const problem = needed.find((found) => found?.problem)?.problem;

  // Videos that are already on this computer show at once, the search adds to them
  const all = useMemo(() => {
    if (!topic) return [];
    const words = topicWords(name);
    const known = Object.entries(searches || {}).filter(([k]) => !k.startsWith("topic:")).flatMap(([, s]) => s.videos)
      .concat(Object.values(uploads || {}).flatMap((u) => u.videos)).filter((v) => sameTopic(words, topicWords(v.title)));
    const byId = new Map([...known, ...Object.values(live).flatMap((found) => found.videos)].map((v) => [v.id, v]));
    const mine = new Set((channels || []).filter((c) => c.mine).map((c) => c.id));
    return [...byId.values()].filter((v) => !mine.has(v.channelId) && v.views >= FEW_VIEWS);
  }, [topic, name, searches, uploads, live, channels]);
  const inTime = useMemo(() => all.filter((v) => daysOld(v.publishedAt) <= days), [all, days]);
  const videos = useMemo(() => [...inTime]
    .sort(order === "new" ? (a, b) => new Date(b.publishedAt) - new Date(a.publishedAt) : (a, b) => b.views - a.views).slice(0, SHOWN), [inTime, order]);

  if (!topic) return <Sheet open={false} onClose={onClose} title="Topic" />;

  const mine = (channels || []).filter((c) => c.mine);
  const last = madeBefore(name, channels || [], uploads || {});
  const about = inTime.filter((v) => sameTopic(name, v.title));
  const time = PERIODS.find((p) => p.value === days).label.toLowerCase();
  const planned = (plan || []).find((p) => p.status !== "posted" && sameTopic(p.topic, name));

  function choose(change) {
    const choice = { order, days, ...change };
    setChoice(choice);
    try { localStorage.setItem(CHOICE, JSON.stringify(choice)); } catch { /* only for this time then */ }
  }

  // Links, so that a picked video stays picked when the list shows others
  function toggle(video) {
    if (picked.includes(video.url)) return setPicked(picked.filter((url) => url !== video.url));
    if (picked.length >= MOST_PICKED) return;
    setPicked([...picked, video.url]);
    loadEarly([video.url]);
  }

  async function copyPrompt() {
    await navigator.clipboard.writeText(titlePrompt(name, { channel: mine[0], uploads: uploads || {}, others: about }));
    toast("Copied. Paste it into Claude.");
  }

  function addToPlan() {
    setPlan((all) => [...all, { id: crypto.randomUUID(), topic: name, channelId: mine[0]?.id || null, date: "", status: "idea", at: Date.now() }]);
    toast("Added to your plan.");
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={name}
      footer={
        <>
          <p className="text-muted">{picked.length ? `${picked.length} picked` : "Pick the videos to take clips from"}</p>
          <button className="btn btn-main" disabled={!picked.length} onClick={() => findClips(picked)}>
            <Icon name="finder" />Find the clips
          </button>
        </>
      }
    >
      <dl className="grid sm:grid-cols-2 gap-3">
        <div className="panel !rounded-[18px] p-4">
          <dt className="small text-muted">On your channels</dt>
          <dd className="font-semibold mt-0.5">
            {last ? <>Made {timeAgo(last.publishedAt)} on {last.channelTitle}, {formatNumber(last.views)} views</> : mine.length ? "Not made yet" : "Add your channels to check this"}
          </dd>
        </div>
        <div className="panel !rounded-[18px] p-4">
          <dt className="small text-muted">On other channels</dt>
          <dd className="font-semibold mt-0.5">
            {searching && !about.length ? "Checking" : about.length ? `${about.length} in the ${time}, best ${formatNumber(Math.max(...about.map((v) => v.views)))} views` : `None found in the ${time}`}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2 mt-4 mb-7">
        <button className="btn" onClick={addToPlan} disabled={!!planned}><Icon name={planned ? "check" : "plus"} />{planned ? "In your plan" : "Add to plan"}</button>
        <button className="btn" onClick={copyPrompt}><Icon name="copy" />Copy title request for Claude</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <Choices label="Order" options={ORDERS} value={order} onChange={(value) => choose({ order: value })} />
        <select className="field" aria-label="Posted" value={days} onChange={(e) => choose({ days: Number(e.target.value) })}>
          {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        {searching && videos.length > 0 && <span className="small text-muted flex items-center gap-2"><Spinner />Looking for more</span>}
      </div>
      {problem && <p className="note note-bad mb-5">{problem}</p>}
      {videos.length ? (
        <div className="grid-shots">
          {videos.map((v) => (
            <VideoCard key={v.id} video={v} picked={picked.includes(v.url)} onPick={() => toggle(v)}>
              <a className="small text-muted underline underline-offset-4 decoration-line hover:text-text" href={v.url} target="_blank" rel="noopener noreferrer">Watch</a>
            </VideoCard>
          ))}
        </div>
      ) : searching ? <LoadingShots count={8} /> : !problem && (
        <div className="text-muted">
          <p>No ranking videos about this with 10K views or more in the {time}.</p>
          {days < 120 && <button className="btn mt-3" onClick={() => choose({ days: 120 })}>Show the last 4 months</button>}
        </div>
      )}
    </Sheet>
  );
}
