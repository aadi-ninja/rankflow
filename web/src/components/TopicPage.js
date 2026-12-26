"use client";

import { useEffect, useRef, useState } from "react";
import { Face, Finders, firstName } from "@/components/Team";
import { Choices, Confirm, CopyLink, Empty, Icon, LoadingShots, Picture, Spinner, formatNumber, plural, timeAgo, useToast } from "@/components/ui";
import { useApp } from "@/lib/app";
import { ORDERS, inOrder, likedBy, nameOf, numberTexts, numbersOf } from "@/lib/clips";
import { askAll, knownAbout, useDetails } from "@/lib/details";
import { deleteClips, deleteTopic, mayDelete } from "@/lib/library";
import { knownPicture, pictureOf } from "@/lib/pictures";
import { detectPlatform } from "@/lib/platforms";
import { MOST, drawSheet, stripOf } from "@/lib/sheet";
import { isBusy, percentOf, restsUntil } from "@/lib/useDownloads";

// These sites often refuse to show their pictures on other websites, and their links stop working
const needsHelp = ({ picture, platform }) => /tiktok|instagram/i.test(platform) || /^saved$|tiktokcdn|cdninstagram|fbcdn\.net|redd\.it|redditmedia\.com/.test(picture);

/** The picture of a clip, from wherever it is kept. Loads when it comes near the screen. Needs key={clip.id}. */
export function ClipPicture({ clip }) {
  const { id, picture, platform, video_url } = clip;
  const [src, setSrc] = useState(() => (needsHelp(clip) ? knownPicture(id) : picture)); // undefined while it loads
  const box = useRef(null);
  const loading = src === undefined;
  useEffect(() => {
    if (!loading) return;
    const stop = new AbortController();
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      watch.disconnect();
      pictureOf({ id, picture, platform, video_url }, stop.signal).catch(() => null).then((found) => { if (!stop.signal.aborted) setSrc(found); });
    }, { rootMargin: "300px" });
    watch.observe(box.current);
    return () => { stop.abort(); watch.disconnect(); };
  }, [loading, id, picture, platform, video_url]);

  return loading ? <span ref={box} className="absolute inset-0 loading" /> : <Picture src={src} large />;
}

/** The clips as they stand on the page. With "still" nothing moves, only new ones come at the end. */
function usePlaces(clips, by, of, still) {
  const [now, setNow] = useState({ by, list: [] });
  let list = inOrder(clips, by, of);
  if (still && now.by === by && now.list.length) {
    const places = new Map(now.list.map((c, i) => [c.id, i]));
    const placeOf = (c) => places.get(c.id) ?? places.size + clips.indexOf(c);
    list = [...clips].sort((a, b) => placeOf(a) - placeOf(b));
  }
  if (now.by !== by || list.length !== now.list.length || list.some((c, i) => c !== now.list[i])) setNow({ by, list });
  return list;
}

export default function TopicPage({ topic, clips: saved, people, downloads, by, onSort, onBack }) {
  const { user, apiKey } = useApp();
  const toast = useToast();
  const [picked, setPicked] = useState(null); // ids while selecting, or null
  const [ask, setAsk] = useState(null);
  const [copying, setCopying] = useState(false);
  const { status, download, downloadMany, lookAt, progressOf } = downloads;
  const progress = progressOf(topic.id);
  const { of, waiting } = useDetails(saved, apiKey);
  const places = usePlaces(saved || [], by, of, waiting > 0 || !!picked);
  const clips = saved && (waiting !== null || saved.every(of)) ? places : null; // null while loading
  const canDelete = (clip) => topic.user_id === user.id || mayDelete(clip.user_id);
  const count = topic.clips.length;

  const work = (start, message) => async () => {
    try {
      await start();
      toast(message);
    } catch (err) {
      toast(err.message, true);
    }
  };

  function askClips(list) {
    const allowed = list.filter(canDelete);
    if (!allowed.length) return toast("These clips are from somebody else. Only they or the owner of the team can delete them.", true);
    setAsk({
      title: allowed.length === 1 ? "Delete this clip?" : `Delete ${allowed.length} clips?`, action: "Delete",
      text: `${allowed.length === 1 ? "It leaves" : "They leave"} ${people.size > 1 ? "the library of the whole team" : "your library"}. For 30 days you can bring ${allowed.length === 1 ? "it" : "them"} back in Settings. Files you already downloaded stay on your PC.${allowed.length < list.length ? ` ${plural(list.length - allowed.length, "clip")} of others will stay.` : ""}`,
      onYes: work(async () => { await deleteClips(topic.id, allowed.map((c) => c.id)); setPicked(null); }, `${plural(allowed.length, "clip")} deleted.`),
    });
  }

  const askTopic = () => setAsk({
    title: `Delete "${topic.topic_name}"?`, action: "Delete topic",
    text: `The topic and its ${plural(count, "clip")} leave ${people.size > 1 ? "the library of the whole team" : "your library"}. For 30 days you can bring them back in Settings. Files you already downloaded stay on your PC.`,
    onYes: work(async () => { await deleteTopic(topic.id); onBack(); }, "Topic deleted."),
  });

  const chosen = picked && clips ? clips.filter((c) => picked.includes(c.id)) : [];

  // The small pictures are there for every clip that was downloaded lately. The others are loaded
  // first. What viewers wrote is there too, unless the topic was opened just now.
  async function makeSheet(list) {
    const strips = await Promise.all(list.map(stripOf));
    const missing = list.filter((_, i) => !strips[i]);
    if (missing.length) await lookAt(topic, missing);
    await askAll(saved, apiKey, "wait", 30000);
    // Numbered like the files, also when the numbers of the clips came just now
    const rows = inOrder(saved, by, knownAbout).map((clip, i) => ({ clip, number: i + 1, known: knownAbout(clip) })).filter(({ clip }) => list.includes(clip));
    return drawSheet(topic.topic_name, await Promise.all(rows.map(async (row) => ({ ...row, strip: await stripOf(row.clip) }))));
  }

  async function copyForClaude(list) {
    if (list.length > MOST) return toast(`One sheet has room for ${MOST} clips. Press Select and choose the ones in your video.`, true);
    setCopying(true);
    try {
      // The browser gets the sheet later, but has to hear about it right after the click
      await navigator.clipboard.write([new ClipboardItem({ "image/png": makeSheet(list) })]);
      toast("Copied. Paste it into Claude together with your video.");
    } catch (err) {
      toast(err.name === "NotAllowedError" ? "The sheet is ready. Click Copy for Claude once more." : err.message, true);
    }
    setCopying(false);
  }

  return (
    <>
      <button className="btn btn-plain -ml-4 mb-3" onClick={onBack}><Icon name="back" />Library</button>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 mb-7">
        <div className="min-w-0">
          <h1 className="title break-words">{topic.topic_name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 text-muted num"><Finders topic={topic} people={people} userId={user.id} size={24} /><span>{plural(count, "clip")}, {timeAgo(topic.last)}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mayDelete(topic.user_id) && <button className="btn btn-plain btn-icon" disabled={!!progress} aria-label="Delete topic" title="Delete topic" onClick={askTopic}><Icon name="trash" /></button>}
          {count > 0 && <button className="btn" disabled={!clips || !!progress} aria-pressed={!!picked} onClick={() => setPicked(picked ? null : [])}>{picked ? "Cancel" : "Select"}</button>}
          {count > 0 && <button className="btn" disabled={!clips || !!progress || copying} title="One picture with all clips and ideas for their labels and story texts, to paste into Claude with your finished video" onClick={() => copyForClaude(clips)}>{copying ? <Spinner /> : <Icon name="copy" />}Copy for Claude</button>}
          {count > 0 && <button className="btn btn-main" disabled={!clips || !!progress} onClick={() => downloadMany(topic, clips)}>{progress && !progress.looking ? <Spinner /> : <Icon name="down" />}{progress && !progress.looking ? "Downloading" : `Download all ${count}`}</button>}
        </div>
      </header>

      {progress && (
        <div className="mb-7" role="progressbar" aria-valuenow={Math.round(progress.percent)} aria-label={progress.looking ? "Getting pictures for Claude" : "Downloading this topic"}>
          <p className="flex justify-between small num mb-2"><span>{progress.looking && "Getting pictures for Claude, "}{progress.done} of {progress.total} done</span><span className="text-muted">{Math.round(progress.percent)}%</span></p>
          <div className="bar bar-big"><i style={{ width: `${progress.percent}%` }} /></div>
        </div>
      )}

      {count > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-6">
          <Choices label="Order of the clips" options={ORDERS} value={by} onChange={onSort} />
          {waiting > 0 && <span className="flex items-center gap-2 small text-muted num" role="status"><Spinner />Getting the numbers of {plural(waiting, "clip")}</span>}
          {!waiting && by === "views" && clips?.some((c) => c.platform === "Instagram") && <span className="small text-muted">Instagram does not tell the views, so its clips come last.</span>}
        </div>
      )}

      {!count ? <Empty title="No clips yet" text="Click the RankFlow icon in Chrome, choose this topic, then press Save Clip on any video." /> : !clips ? <LoadingShots count={Math.min(count, 12)} /> : (
        <ol className="grid-shots">
          {clips.map((clip, i) => (
            <Clip
              key={clip.id} clip={clip} known={of(clip)} number={i + 1} status={status[clip.id]} person={people.get(clip.user_id)} mine={clip.user_id === user.id}
              picked={picked && picked.includes(clip.id)} onPick={() => setPicked(picked.includes(clip.id) ? picked.filter((id) => id !== clip.id) : [...picked, clip.id])}
              onDownload={() => download(topic, clip, i)} onDelete={canDelete(clip) && !progress ? () => askClips([clip]) : null}
            />
          ))}
        </ol>
      )}

      {picked && (
        <div className="float picked-bar" role="toolbar" aria-label="Selected clips">
          <span className="font-semibold num px-2">{chosen.length ? `${chosen.length} selected` : "Click the clips you want"}</span>
          <button className="btn btn-small" onClick={() => setPicked(chosen.length === clips.length ? [] : clips.map((c) => c.id))}>{chosen.length === clips.length ? "None" : "All"}</button>
          <button className="btn btn-small" disabled={!chosen.length || !!progress} onClick={() => { downloadMany(topic, clips, chosen); setPicked(null); }}><Icon name="down" size={16} />Download</button>
          <button className="btn btn-small" disabled={!chosen.length || !!progress || copying} onClick={() => copyForClaude(chosen)}><Icon name="copy" size={16} />Copy for Claude</button>
          <button className="btn btn-small btn-bad" disabled={!chosen.length || !!progress} onClick={() => askClips(chosen)}><Icon name="trash" size={16} />Delete</button>
        </div>
      )}
      <Confirm ask={ask} onClose={() => setAsk(null)} />
    </>
  );
}

function Clip({ clip, known, number, status, person, mine, picked, onPick, onDownload, onDelete }) {
  const busy = isBusy(status);
  const failed = status?.state === "failed", done = status?.state === "done";
  const { text: name, own } = nameOf(clip, known);
  const liked = likedBy(numbersOf(clip, known));
  const numbers = [...numberTexts(clip, known), liked && `${liked} liked it`].filter(Boolean);
  const inside = (
    <>
      <ClipPicture clip={clip} />
      <span className="on-shot left-2 top-2">{clip.platform}</span>
      <span className="rank absolute left-3 bottom-3 text-[46px] text-white [text-shadow:0_2px_10px_rgb(0_0_0/0.7)]">{number}</span>
    </>
  );
  return (
    <li className="clip min-w-0">
      <div className="relative">
        {picked === null
          ? <a className="shot" href={detectPlatform(clip.video_url) ? clip.video_url : undefined} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name}`}>{inside}</a>
          : (
            <button className="shot" aria-pressed={picked} aria-label={`Select ${name}`} onClick={onPick} style={picked ? { boxShadow: "0 0 0 3px var(--color-mark)" } : undefined}>
              {inside}
              <span className={`absolute z-[1] right-2 top-2 grid place-items-center w-7 h-7 rounded-full ${picked ? "bg-mark text-ink" : "bg-[rgb(18_18_20/0.74)]"}`}>{picked && <Icon name="check" size={16} />}</span>
            </button>
          )}
        {picked === null && onDelete && !busy && <button className="clip-button clip-delete right-2 top-2" aria-label={`Delete ${name}`} title="Delete" onClick={onDelete}><Icon name="trash" size={16} /></button>}
        {picked === null && !busy && <button className={`clip-button clip-get right-2 bottom-2 ${done ? "is-done" : ""}`} aria-label={`Download ${name}`} title={done ? "Downloaded. Click to download it again" : "Download"} onClick={onDownload}><Icon name={done ? "check" : failed ? "refresh" : "down"} size={19} /></button>}
        {busy && (
          <div className="clip-bar" role="progressbar" aria-valuenow={percentOf(status)} aria-label={`Downloading ${name}`}>
            <span className="small font-semibold num">{status.state === "waiting" ? "Waiting" : status.state === "ready" ? "Saving" : status.percent == null ? "Finding video" : `${status.percent}%`}</span>
            <div className="bar"><i style={{ width: `${percentOf(status)}%` }} /></div>
          </div>
        )}
      </div>
      {failed && <p className="small text-bad mt-2.5">{status.message}</p>}
      {restsUntil(status) && <p className="small text-muted mt-2.5">YouTube says no right now. Next try at {restsUntil(status)}, by itself.</p>}
      {(failed || restsUntil(status)) && <CopyLink url={clip.video_url} className="mt-2.5" />}
      {numbers.length > 0 && (
        <ul className="numbers num mt-3" aria-label="Numbers">
          {numbers.map((text) => { const [count, ...words] = text.split(/ (?=\D+$)/); return <li key={words[0]}><b>{count}</b> {words.join(" ")}</li>; })}
        </ul>
      )}
      <div className="mt-2 -mx-2">
        <h2>{own ? <Idea icon="text" text={name} from="The words of the clip" /> : <span className="idea text-muted">{name}</span>}</h2>
        {known?.said?.[0] && <Idea icon="comment" text={known.said[0].text} from={`A comment with ${formatNumber(known.said[0].likes)} likes`} />}
      </div>
      {person && <p className="small text-muted flex items-center gap-1.5 mt-2 min-w-0"><Face person={person} size={18} /><span className="truncate">{mine ? "You" : firstName(person)}</span></p>}
    </li>
  );
}

/** A text that could stand on the label of a clip */
function Idea({ icon, text, from }) {
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied: ${text}`);
    } catch {
      toast("Your browser did not allow copying.", true);
    }
  }
  return (
    <button type="button" className="idea" title={`${text}\n${from}. Click to copy.`} onClick={copy}>
      <Icon name={icon} size={15} className="mt-0.5 text-muted" />
      <span className="line-clamp-2 min-w-0">{text}</span>
    </button>
  );
}
