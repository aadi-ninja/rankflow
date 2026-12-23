"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon, LoadingShots, Sheet, VideoCard, formatNumber, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { loadEarly } from "@/lib/finder";
import { daysOld, madeBefore, searchTopic, titlePrompt } from "@/lib/radar";
import { sameTopic, topicName, topicWords } from "@/lib/topics";
import { useStore } from "@/lib/useStore";

const MOST_PICKED = 8;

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
  const [live, setLive] = useState(null); // null while searching
  const [problem, setProblem] = useState(null);
  const [picked, setPicked] = useState([]);
  const name = topic ? topicName(topic) : "";

  useEffect(() => {
    if (!topic) return;
    let gone = false;
    searchTopic(name, apiKey)
      .then((videos) => { if (!gone) setLive(videos); })
      .catch((err) => { if (!gone) { setLive([]); setProblem(err.message); } });
    return () => { gone = true; };
  }, [topic, name, apiKey]);

  // Videos that are already on this computer show at once, the search adds to them
  const videos = useMemo(() => {
    if (!topic) return [];
    const words = topicWords(name);
    const known = Object.entries(searches || {}).filter(([k]) => !k.startsWith("topic:")).flatMap(([, s]) => s.videos)
      .concat(Object.values(uploads || {}).flatMap((u) => u.videos)).filter((v) => sameTopic(words, topicWords(v.title)));
    const all = new Map([...known, ...(live || [])].map((v) => [v.id, v]));
    const mine = new Set((channels || []).filter((c) => c.mine).map((c) => c.id));
    return [...all.values()].filter((v) => !mine.has(v.channelId)).sort((a, b) => b.views - a.views).slice(0, 30);
  }, [topic, name, searches, uploads, live, channels]);

  if (!topic) return <Sheet open={false} onClose={onClose} title="Topic" />;

  const mine = (channels || []).filter((c) => c.mine);
  const last = madeBefore(name, channels || [], uploads || {});
  const about = videos.filter((v) => sameTopic(name, v.title));
  const recent = about.filter((v) => daysOld(v.publishedAt) <= 30);
  const planned = (plan || []).find((p) => p.status !== "posted" && sameTopic(p.topic, name));

  function toggle(video) {
    if (picked.includes(video.id)) return setPicked(picked.filter((id) => id !== video.id));
    if (picked.length >= MOST_PICKED) return;
    setPicked([...picked, video.id]);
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
          <button className="btn btn-main" disabled={!picked.length} onClick={() => findClips(videos.filter((v) => picked.includes(v.id)).map((v) => v.url))}>
            <Icon name="finder" />Find the clips
          </button>
        </>
      }
    >
      <dl className="grid sm:grid-cols-2 gap-px bg-line border border-line rounded-[14px] overflow-hidden">
        <div className="bg-panel p-4">
          <dt className="small text-muted">On your channels</dt>
          <dd className="font-semibold mt-0.5">
            {last ? <>Made {timeAgo(last.publishedAt)} on {last.channelTitle}, {formatNumber(last.views)} views</> : mine.length ? "Not made yet" : "Add your channels to check this"}
          </dd>
        </div>
        <div className="bg-panel p-4">
          <dt className="small text-muted">On other channels</dt>
          <dd className="font-semibold mt-0.5">
            {live === null && !about.length ? "Checking" : recent.length ? `${recent.length} in the last 30 days, best ${formatNumber(Math.max(...recent.map((v) => v.views)))} views` : "None found in the last 30 days"}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2 mt-4 mb-7">
        <button className="btn" onClick={addToPlan} disabled={!!planned}><Icon name={planned ? "check" : "plus"} />{planned ? "In your plan" : "Add to plan"}</button>
        <button className="btn" onClick={copyPrompt}><Icon name="copy" />Copy title request for Claude</button>
      </div>
      {problem && <p className="note note-bad mb-5">{problem}</p>}
      {videos.length ? (
        <div className="grid-shots">
          {videos.map((v) => (
            <VideoCard key={v.id} video={v} picked={picked.includes(v.id)} onPick={() => toggle(v)}>
              <a className="small text-muted underline underline-offset-4 decoration-line hover:text-text" href={v.url} target="_blank" rel="noopener noreferrer">Watch</a>
            </VideoCard>
          ))}
        </div>
      ) : live === null ? <LoadingShots count={8} /> : !problem && <p className="text-muted">No ranking videos about this were found.</p>}
    </Sheet>
  );
}
