"use client";

import { useRef, useState } from "react";
import { Icon, Picture, Sheet, plural } from "@/components/ui";
import { clock, pictureUrl } from "@/lib/finder";
import { topicName } from "@/lib/topics";

const SHORT = 0.5; // seconds. Less than this between two clips is only the cut itself

/** What became of a whole video, in order: its clips, and what was left out between them. */
export function cutList(video, clips) {
  const owner = new Map(clips.flatMap((c) => [...c.parts, ...c.others].map((p) => [p.id, c])));
  const rows = [];
  let end = 0;
  let number = 0;
  const leftOut = (to) => { if (to - end >= SHORT) rows.push({ start: end, end: to, at: Number(((end + to) / 2).toFixed(2)) }); };
  video.info.clips.forEach((cut, i) => {
    const clip = owner.get(`${video.key}:${i}`);
    const before = rows[rows.length - 1];
    if (before?.clip && before.clip === clip) before.end = cut.end; // joined by hand
    else {
      leftOut(cut.start);
      rows.push({ start: cut.start, end: cut.end, at: cut.pictures[0], clip, number: ++number });
    }
    end = cut.end;
  });
  leftOut(video.info.duration);
  return rows;
}

/** Plays a whole video and shows where it was cut. */
export default function VideoCheck({ video, clips, total, onClose }) {
  return video
    ? <Check key={video.key} video={video} rows={cutList(video, clips)} total={total} onClose={onClose} />
    : <Sheet open={false} onClose={onClose} title="Video" />;
}

function Check({ video, rows, total, onClose }) {
  const player = useRef(null);
  const [time, setTime] = useState(0);
  const { info } = video;
  const found = rows.filter((r) => r.clip).length;
  const now = rows.findIndex((r) => time >= r.start && time < r.end);
  const name = (r) => (r.clip ? `Clip ${r.number}` : "Left out");

  function play(row) {
    player.current.currentTime = row.start + 0.05;
    setTime(row.start + 0.05);
    player.current.play().catch(() => {});
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={topicName(info.title) || "Video"}
      footer={
        <>
          <p className="text-muted">{plural(found, "clip")}{rows.length > found && `, ${plural(rows.length - found, "part")} left out`}</p>
          <a className="btn" href={video.url} target="_blank" rel="noopener noreferrer"><Icon name="out" />Open with sound</a>
        </>
      }
    >
      <div className="grid sm:grid-cols-[minmax(0,300px)_minmax(0,1fr)] gap-6 items-start">
        <div className="sm:sticky sm:top-0 w-full max-w-[300px] mx-auto">
          <div className="shot">
            <video ref={player} src={`/api/clip-finder/video?key=${video.key}`} controls autoPlay muted playsInline className="!object-contain" onTimeUpdate={(e) => setTime(e.target.currentTime)} />
          </div>
          <div className="relative h-8 mt-3" role="group" aria-label="Cuts in this video">
            {rows.map((r, i) => (
              <button
                key={r.start} title={name(r)} aria-label={`${name(r)}, ${clock(r.start)}`} onClick={() => play(r)}
                className={`cut ${r.clip ? "" : "cut-out"} ${i === now ? "cut-now" : ""}`}
                style={{ left: `${(r.start / info.duration) * 100}%`, width: `calc(${((r.end - r.start) / info.duration) * 100}% - 2px)` }}
              >{r.number}</button>
            ))}
          </div>
        </div>

        <ol className="grid gap-1">
          {rows.map((r, i) => (
            <li key={r.start}>
              <button className={`w-full text-left flex items-center gap-3 p-2 rounded-[14px] ${i === now ? "nav-on" : "hover:bg-panel"}`} aria-current={i === now ? "true" : undefined} onClick={() => play(r)}>
                <span className={`shot !w-12 !aspect-[4/5] !rounded-lg flex-none ${r.clip ? "" : "opacity-50"}`}><Picture src={pictureUrl({ key: video.key, at: r.at }, "&small=1")} eager /></span>
                <span className="min-w-0">
                  <span className={`block font-semibold ${r.clip ? "" : "text-muted"}`}>{name(r)}</span>
                  <span className="small text-muted num">{clock(r.start)} to {clock(r.end)}{r.clip?.uses > 1 && `, in ${r.clip.uses} of ${total} videos`}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </Sheet>
  );
}
