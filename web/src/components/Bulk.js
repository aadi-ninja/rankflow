"use client";

import { useEffect, useMemo, useState } from "react";
import { CopyLink, Icon, PageHead, Spinner, plural, useToast } from "@/components/ui";
import { canPickFolder, checkFolder, forgetFolder, keptFolder, pickFolder } from "@/lib/folder";
import { videoLinks } from "@/lib/platforms";
import { isBusy, percentOf, restsUntil, useDownloads } from "@/lib/useDownloads";

const MOST = 100; // at once. More would wait so long that finished files are thrown away

/** Many links in one box. They download together, like the clips of a topic. */
export default function Bulk() {
  const toast = useToast();
  const { status, download, downloadMany, progressOf } = useDownloads(toast);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [batch, setBatch] = useState(null); // { id, topic_name, bulk, folder, clips }
  const [folder, setFolder] = useState(null); // null is Downloads

  useEffect(() => { keptFolder().then((kept) => { if (kept && canPickFolder()) setFolder(kept); }); }, []);

  const { links, others } = useMemo(() => videoLinks(text), [text]);
  const progress = batch && progressOf(batch.id);
  const now = links.slice(0, MOST);
  const failed = batch && !progress ? batch.clips.filter((c) => status[c.id]?.state === "failed") : [];
  const resting = batch ? batch.clips.filter((c) => restsUntil(status[c.id])) : [];

  async function choose() {
    try {
      const picked = await pickFolder();
      if (picked) setFolder(picked);
    } catch (err) {
      toast(err.message, true);
    }
  }

  // Runs the work once the folder of these videos can be used
  async function withFolder(place, work) {
    try {
      if (place) await checkFolder(place);
    } catch (err) {
      return toast(err.message, true);
    }
    work();
  }

  const start = (e) => {
    e.preventDefault();
    if (now.length && !progress) withFolder(folder, begin);
  };

  function begin() {
    const next = { id: crypto.randomUUID(), topic_name: name.trim() || "bulk", bulk: true, folder, clips: now.map(({ url, platform }) => ({ id: crypto.randomUUID(), video_url: url, platform })) };
    setBatch(next);
    setText(links.slice(MOST).map((l) => l.url).join("\n"));
    downloadMany(next, next.clips);
  }

  return (
    <>
      <PageHead title="Bulk Download" text="Paste many video links. They download at the same time and are saved in this order." />
      <form onSubmit={start}>
        <textarea
          className="field !p-4 !min-h-[180px] max-h-[50vh] resize-y text-[15px]"
          aria-label="Video links"
          placeholder={"https://www.tiktok.com/@name/video/...\nhttps://www.instagram.com/reel/...\nhttps://www.youtube.com/shorts/..."}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) start(e); }}
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 mt-3">
          <input className="field !w-64" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name for the files (optional)" aria-label="Name for the files" maxLength={60} />
          <button className="btn btn-main" disabled={!now.length || !!progress}>{progress ? <Spinner /> : <Icon name="down" />}{progress ? "Downloading" : now.length ? `Download ${plural(now.length, "video")}` : "Download all"}</button>
          {canPickFolder() && (
            <span className="flex items-center">
              <button type="button" className="btn max-w-72" onClick={choose} title="Choose where the videos are saved"><Icon name="folder" /><span className="truncate">Save in {folder ? folder.name : "Downloads"}</span></button>
              {folder && <button type="button" className="btn btn-plain btn-icon" onClick={() => { setFolder(null); forgetFolder(); }} aria-label="Save in Downloads again" title="Save in Downloads again"><Icon name="close" size={16} /></button>}
            </span>
          )}
          <p className="text-muted w-full">{hint(links.length, others, text)}</p>
        </div>
      </form>

      {batch && (
        <section className="mt-10" aria-label="Downloads">
          <div className="flex items-center justify-between gap-4 mb-3 min-h-11">
            <h2 className="heading">{progress ? `${progress.done} of ${progress.total} done` : `${batch.clips.filter((c) => status[c.id]?.state === "done").length} of ${batch.clips.length} downloaded${batch.folder ? ` to ${batch.folder.name}` : ""}`}</h2>
            {failed.length > 0 && <button className="btn" onClick={() => withFolder(batch.folder, () => downloadMany(batch, batch.clips, failed))}><Icon name="refresh" />Try {plural(failed.length, "failed video")} again</button>}
          </div>
          {progress && <div className="bar bar-big mb-5" role="progressbar" aria-valuenow={Math.round(progress.percent)} aria-label="Downloading all videos"><i style={{ width: `${progress.percent}%` }} /></div>}
          {resting.length > 0 && <p className="note mb-5">YouTube does not hand out videos to your internet connection right now. This can last a few hours. RankFlow tries again by itself, so just keep this page open.</p>}
          <ol className="panel divide-y divide-line overflow-hidden">
            {batch.clips.map((clip, i) => <Row key={clip.id} clip={clip} number={i + 1} status={status[clip.id]} busy={!!progress} onAgain={() => withFolder(batch.folder, () => download(batch, clip, i))} />)}
          </ol>
        </section>
      )}
    </>
  );
}

function hint(count, others, text) {
  const left = others ? ` ${plural(others, "link")} from other sites ${others === 1 ? "is" : "are"} left out.` : "";
  if (count > MOST) return `${count} videos. The first ${MOST} start now, the rest stay in the box.${left}`;
  if (count) return left;
  if (text.trim()) return "No links from TikTok, Instagram, YouTube, Reddit or Facebook in this text.";
  return `Up to ${MOST} links from TikTok, Instagram, YouTube, Reddit and Facebook`;
}

function Row({ clip, number, status, busy, onAgain }) {
  const state = status?.state;
  const until = restsUntil(status);
  const saying = until ? `Next try at ${until}` : { waiting: "Waiting", running: status?.percent == null ? "Finding video" : `${status.percent}%`, ready: "Saving", done: "Downloaded", failed: "Failed" }[state] || "";
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <span className="rank w-9 text-center text-[24px] flex-none">{number}</span>
      <div className="flex-1 min-w-0">
        <p className="flex items-center gap-3 min-w-0"><span className="font-semibold flex-none">{clip.platform}</span><a className="text-muted truncate hover:text-text" href={clip.video_url} target="_blank" rel="noopener noreferrer">{clip.video_url.replace(/^https?:\/\/(www\.)?/, "")}</a></p>
        {isBusy(status) && <div className="bar mt-2" role="progressbar" aria-valuenow={percentOf(status)} aria-label={`Downloading video ${number}`}><i style={{ width: `${percentOf(status)}%` }} /></div>}
        {state === "failed" && <p className="small text-bad mt-1">{status.message}</p>}
      </div>
      <span className={`small font-semibold num flex-none flex items-center gap-1.5 ${state === "done" ? "text-good" : state === "failed" ? "text-bad" : "text-muted"}`}>{state === "done" && <Icon name="check" size={16} />}{saying}</span>
      {(state === "failed" || until) && <CopyLink url={clip.video_url} className="flex-none -my-1" />}
      {state === "failed" && !busy && <button className="btn btn-plain btn-icon -my-2" aria-label={`Try video ${number} again`} title="Try again" onClick={onAgain}><Icon name="refresh" /></button>}
    </li>
  );
}
