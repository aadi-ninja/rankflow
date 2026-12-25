"use client";

// YouTube does not always hand out the files of videos. Then the Clip Finder watches them: this
// shows YouTube's own player, and extension/content-player.js goes through the video in it and
// gives back what the Clip Finder needs. Nobody has to do anything.
import { useEffect, useRef, useState } from "react";
import { Picture } from "@/components/ui";
import { youtubeId } from "@/components/Viewers";
import { useApp } from "@/lib/app";
import { own } from "@/lib/own";
import { aboutVideo } from "@/lib/youtube";

const AT_ONCE = 3;
const PLAYER = "https://www.youtube-nocookie.com"; // knows nothing about who is signed in to YouTube
const WIDTH = 200; // on the page
const SHARP = 720; // real pixels, so YouTube plays a sharp version
const ANSWER_MS = 4000; // the extension speaks up as soon as the player is there

/** Videos in the state "refused", see lib/server/finder.js. The server hears how it went. */
export default function Watching({ videos }) {
  const [playing, setPlaying] = useState([]); // keys. Who started stays, whatever the order of the list
  const still = playing.filter((key) => videos.some((v) => v.key === key));
  const next = [...still, ...videos.map((v) => v.key).filter((key) => !still.includes(key))].slice(0, AT_ONCE);
  if (next.join() !== playing.join()) setPlaying(next);
  if (!videos.length) return null;
  const one = videos.length === 1;
  return (
    <section className="mb-9" aria-label="Watching">
      <p className="note mb-4">YouTube does not hand out {one ? "this video" : "these videos"} right now, so RankFlow watches {one ? "it" : "them"} here instead. It goes fastest while you can see {one ? "it" : "them"}.</p>
      <ul className="flex flex-wrap gap-4">
        {videos.map((v) => <Player key={v.key} video={v} on={next.includes(v.key)} />)}
      </ul>
    </section>
  );
}

function Player({ video, on }) {
  const { apiKey } = useApp();
  const frame = useRef(null);
  const heard = useRef(false);
  const [far, setFar] = useState({}); // { percent, ad, sent }
  const id = youtubeId(video.url);
  const { key } = video;

  async function report(answer) {
    const form = new FormData();
    for (const [name, value] of Object.entries(answer)) form.set(name, value);
    // If this does not arrive, the page says that RankFlow is closed, and searches again later
    await own(`/api/clip-finder/watched?key=${key}`, { method: "POST", body: form }).catch(() => {});
  }

  useEffect(() => {
    if (!on) return;
    const about = apiKey ? aboutVideo(id, apiKey).catch(() => null) : null;
    const listen = async ({ source, origin, data }) => {
      if (origin !== PLAYER || !source || source !== frame.current?.contentWindow || data?.to !== "rankflow-page") return;
      heard.current = true;
      if (data.ad) setFar({ ad: true });
      if (data.percent != null) setFar({ percent: data.percent });
      if (data.problem) report({ problem: data.problem });
      if (data.file) {
        setFar({ percent: 100 });
        report({ file: data.file, about: JSON.stringify((await about) || { title: data.title }) });
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one player, one try
  }, [on, id]);

  const loaded = () => setTimeout(() => {
    if (!heard.current && frame.current) report({ problem: "YouTube does not hand out this video right now. With the RankFlow extension in this Chrome, RankFlow can watch it instead. The Library page shows how to add it." });
  }, ANSWER_MS);

  const real = typeof window === "undefined" ? 1 : window.devicePixelRatio;
  const saying = !on ? "Waiting" : far.ad ? "YouTube shows an ad first" : far.percent == null ? "Opening the video" : `Watching, ${far.percent}%`;
  return (
    <li style={{ width: WIDTH }}>
      <span className="shot">
        <Picture src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} />
        {on && (
          <iframe
            ref={frame} title="YouTube" allow="autoplay" referrerPolicy="strict-origin-when-cross-origin" onLoad={loaded}
            src={`${PLAYER}/embed/${id}?autoplay=1&mute=1&playsinline=1&controls=0&rel=0`}
            className="absolute left-0 top-0 border-0 origin-top-left"
            style={{ width: SHARP / real, height: (SHARP * 16) / 9 / real, transform: `scale(${(WIDTH * real) / SHARP})` }}
          />
        )}
      </span>
      <span className="block small text-muted num mt-2.5" role="status">{saying}</span>
      <span className="bar block mt-1.5"><i style={{ width: `${far.percent || 0}%` }} /></span>
    </li>
  );
}
