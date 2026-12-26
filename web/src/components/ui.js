"use client";

import { formatViews } from "@/lib/numbers";
import { tell, watchErrors } from "@/lib/tell";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

const PATHS = {
  today: "M12 3v2M12 19v2M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M3 12h2M19 12h2M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  discover: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.5 8.5l-2 5-5 2 2-5 5-2Z",
  finder: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z",
  library: "M4 6h16M4 6v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6M4 6l2-2h12l2 2M12 10v6M9 13.5l3 3 3-3",
  channels: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.9.8 3.1 2.5 3.5 5.2",
  plan: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM4 10h16M8 3v4M16 3v4",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  close: "M6 6l12 12M18 6 6 18", back: "M19 12H5M11 6l-6 6 6 6", check: "M5 12.5l4.5 4.5L19 7.5", plus: "M12 5v14M5 12h14", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l4.5 4.5",
  down: "M12 4v11M7 10.5l5 5 5-5M5 20h14", folder: "M3 7a2 2 0 0 1 2-2h4l2.5 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z", bulk: "M12 3v10M8 9.5l4 4 4-4M4 14v3h16v-3M4 21h16", out: "M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9", refresh: "M20 11a8 8 0 0 0-14.3-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4L20 15M20 20v-5h-5",
  comment: "M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", copy: "M9 9h10v11H9zM5 15V4h10", join: "M8 7H5v10h3M16 7h3v10h-3M9 12h6", text: "M5 6h14M5 12h9M5 18h6", play: "M8 5.5v13l10.5-6.5z",
};

export function Icon({ name, size = 18, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={name === "play" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export const Spinner = () => <span className="spin" role="status" aria-label="Loading" />;

export const formatNumber = (n) => (n == null ? "" : formatViews(n));

export function timeAgo(date) {
  const hours = (Date.now() - new Date(date)) / 36e5;
  if (hours < 1) return "just now";
  if (hours < 24) return `${Math.floor(hours)}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Choices({ options, value, onChange, label }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function PageHead({ title, children, text }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 mb-7">
      <div className="max-w-[60ch]">
        <h1 className="title">{title}</h1>
        {text && <p className="text-muted mt-2">{text}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({ title, text, children }) {
  return (
    <div className="panel px-6 py-16 text-center">
      <h2 className="heading">{title}</h2>
      {text && <p className="text-muted mt-2 max-w-[46ch] mx-auto">{text}</p>}
      {children && <div className="mt-5 flex justify-center gap-2">{children}</div>}
    </div>
  );
}

// YouTube has the same picture four times as large
const larger = (src) => (/^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/hqdefault\.jpg$/.test(src) ? src.replace("hqdefault", "hq720") : null);

/** With "large" the small picture shows at once and the sharp one covers it as soon as it is there. */
export function Picture({ src, alt = "", eager, large }) {
  const [broken, setBroken] = useState(null);
  const [sharp, setSharp] = useState(null);
  if (!src || broken === src) return <span className="absolute inset-0 grid place-items-center text-muted"><Icon name="play" size={26} /></span>;
  const big = large ? larger(src) : null;
  const how = { loading: eager ? "eager" : "lazy", decoding: "async", referrerPolicy: "no-referrer" };
  /* eslint-disable @next/next/no-img-element */
  return (
    <>
      <img src={src} alt={alt} {...how} onError={() => setBroken(src)} />
      {/* YouTube sends a tiny grey picture when it has no large one */}
      {big && <img src={big} alt="" {...how} style={{ opacity: sharp === big ? 1 : 0 }} onLoad={(e) => { if (e.target.naturalWidth > 120) setSharp(big); }} />}
    </>
  );
}

/** The light a picture gives off: the same picture, soft, behind it. Goes next to it in a "relative" box. */
export const Glow = ({ src, className = "" }) => (src ? <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`glow ${className}`} onError={(e) => { e.target.hidden = true; }} /> : null);
/* eslint-enable @next/next/no-img-element */

/** A YouTube video as a card. With onPick the picture selects it instead of opening it. */
export function VideoCard({ video, badge, picked, onPick, children }) {
  const picture = (
    <>
      <Picture src={video.thumbnail} large />
      {/* At the bottom, because ranking videos have their title at the top */}
      {badge && <span className="on-shot left-2 bottom-9 !bg-mark text-ink">{badge}</span>}
      <span className="on-shot left-2 bottom-2">{formatNumber(video.views)} views</span>
      {onPick && (
        <span className={`absolute z-[1] right-2 top-2 grid place-items-center w-7 h-7 rounded-full ${picked ? "bg-mark text-ink" : "bg-[rgb(18_18_20/0.74)] text-text"}`}>
          <Icon name={picked ? "check" : "plus"} size={16} />
        </span>
      )}
    </>
  );
  return (
    <article className="min-w-0">
      <div className="relative">
      <Glow src={video.thumbnail} />
      {onPick
        ? <button type="button" className="shot" aria-pressed={!!picked} aria-label={`Pick ${video.title}`} onClick={onPick} style={picked ? { boxShadow: "0 0 0 3px var(--color-mark), 0 12px 32px -10px rgb(255 217 26 / 0.5)" } : undefined}>{picture}</button>
        : <a className="shot" href={video.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${video.title} on YouTube`}>{picture}</a>}
      </div>
      <h3 className="mt-2.5 text-[14px] font-semibold leading-snug line-clamp-2" title={video.title}>{video.title}</h3>
      <p className="small text-muted mt-0.5 truncate">{[video.channelTitle, timeAgo(video.publishedAt)].filter(Boolean).join(", ")}</p>
      {children}
    </article>
  );
}

/** For a video that RankFlow could not download: its link, to paste into another downloader. */
export function CopyLink({ url, className = "" }) {
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(url.split("#")[0]); // what is behind # is only for RankFlow
      toast("Link copied. Paste it into another downloader.");
    } catch {
      toast("Your browser did not allow copying.", true);
    }
  }
  return <button type="button" className={`btn btn-small ${className}`} onClick={copy}><Icon name="copy" size={16} />Copy link</button>;
}

export function LoadingShots({ count = 10 }) {
  return <div className="grid-shots" aria-hidden="true">{Array.from({ length: count }, (_, i) => <div key={i} className="shot loading" />)}</div>;
}

export function Sheet({ open, onClose, title, children, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet float" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <>
          <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
            <h2 className="title !text-[28px]">{title}</h2>
            <button className="btn btn-plain btn-icon" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-6 pb-8">{children}</div>
          {footer && <div className="border-t border-line bg-black/20 px-6 py-4 flex flex-wrap items-center gap-3 justify-between">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

/** Asks before something is deleted for good. "ask" is { title, text, action, onYes } or null. */
export function Confirm({ ask, onClose }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (ask && !ref.current.open) ref.current.showModal();
    if (!ask && ref.current.open) ref.current.close();
  }, [ask]);
  async function yes() {
    setBusy(true);
    await ask.onYes();
    setBusy(false);
    onClose();
  }
  return (
    <dialog ref={ref} className="ask float" aria-label={ask?.title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {ask && (
        <div className="p-6">
          <h2 className="heading">{ask.title}</h2>
          <p className="text-muted mt-2">{ask.text}</p>
          <div className="flex justify-end gap-2 mt-6">
            <button className="btn" onClick={onClose} disabled={busy}>Keep</button>
            <button className="btn btn-bad" onClick={yes} disabled={busy}>{busy ? <Spinner /> : <Icon name="trash" />}{ask.action}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((text, bad = false) => {
    clearTimeout(timer.current);
    if (bad) tell("Page", text, "bad");
    setToast({ text, bad });
    timer.current = setTimeout(() => setToast(null), bad ? 8000 : 4000);
  }, []);
  useEffect(watchErrors, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="fixed z-[60] bottom-6 left-1/2 -translate-x-1/2 px-4 w-max max-w-[92vw] pointer-events-none">
        {toast && <p className={`float rounded-[15px] px-5 py-3 text-[14px] font-semibold ${toast.bad ? "text-[#ffc2b7]" : ""}`}>{toast.text}</p>}
      </div>
    </ToastContext.Provider>
  );
}
