"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatNumber(num) {
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(1) + "K";
  return num?.toString() || "—";
}

function platformTag(platform) {
  const p = platform?.toLowerCase() || "";
  if (p.includes("tiktok"))
    return <span className="tag tag-tiktok">TikTok</span>;
  if (p.includes("youtube"))
    return <span className="tag tag-youtube">YouTube</span>;
  if (p.includes("instagram"))
    return <span className="tag tag-instagram">Instagram</span>;
  if (p.includes("reddit"))
    return <span className="tag tag-reddit">Reddit</span>;
  if (p.includes("facebook"))
    return <span className="tag tag-facebook">Facebook</span>;
  return <span className="tag">{platform}</span>;
}

// What the saved number means on each platform
function countLabel(platform) {
  const p = platform?.toLowerCase() || "";
  if (p.includes("instagram")) return "likes";
  if (p.includes("reddit")) return "upvotes";
  return "views";
}

// Every typed word has to appear in the topic name, in any order
function matchesTopic(session, query) {
  const name = (session.topic_name || "").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => name.includes(word));
}

// How many search results open by themselves
const AUTO_OPEN = 5;

// "Download All" gets this many clips at once, and waits this long between starts
const PARALLEL_DOWNLOADS = 3;
const START_GAP_MS = 1500;

async function saveClipToDisk(clip, filename, onProgress) {
  const id = crypto.randomUUID();
  const timer = setInterval(async () => {
    const res = await fetch(`/api/download?progress=${id}`).catch(() => null);
    const percent = res?.ok ? (await res.json()).percent : null;
    if (percent !== null) onProgress(percent);
  }, 700);

  let blob;
  try {
    const res = await fetch(`/api/download?id=${id}&url=${encodeURIComponent(clip.video_url)}`);
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error || `Download failed (HTTP ${res.status})`);
    }
    blob = await res.blob();
  } finally {
    clearInterval(timer);
  }

  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function sanitizeName(str) {
  return (str || "clip")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, "_")
    .substring(0, 40);
}

function Thumbnail({ url, platform }) {
  const [error, setError] = useState(false);

  // Proxy TikTok/Instagram thumbnails to avoid expired CDN signatures (403s)
  const imgSrc = url && !error ? getProxiedUrl(url, platform) : null;

  if (!imgSrc) {
    return (
      <div className="w-16 h-24 rounded flex-shrink-0 bg-[var(--color-surface-lighter)] flex items-center justify-center shadow-inner">
        <span className="text-xl opacity-30">{platform?.toLowerCase().includes("youtube") ? "▶️" : "🎬"}</span>
      </div>
    );
  }

  return (
    <div className="w-16 h-24 rounded overflow-hidden flex-shrink-0 bg-black flex items-center justify-center relative shadow-md">
      <img
        src={imgSrc}
        alt="thumb"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover opacity-90 transition-opacity duration-300"
        onError={() => setError(true)}
      />
    </div>
  );
}

function getProxiedUrl(url, platform) {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  const p = (platform || "").toLowerCase();
  // These sites often refuse to show their images on other websites
  if (p.includes("tiktok") || p.includes("instagram") || url.includes("tiktokcdn") || url.includes("cdninstagram") || /fbcdn\.net|redd\.it|redditmedia\.com/.test(url)) {
    return `/api/thumbnail?url=${encodeURIComponent(url)}`;
  }
  return url;
}

export default function ClipDownloader() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [query, setQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState([]);
  const [clipStatus, setClipStatus] = useState({}); // clip id -> { state: "busy" | "done" | "failed", percent, message }
  const searchTimer = useRef(null);
  const [clips, setClips] = useState({});
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(null);
  const [downloadProgress, setDownloadProgress] = useState({ current: 0, total: 0 });
  const [error, setError] = useState(null);
  const [notification, setNotification] = useState(null);

  const fetchSessions = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (!user) return;
      const { data, error: fetchError } = await supabase
        .from("sessions")
        .select("*, clips(count)")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (fetchError) throw fetchError;
      setSessions(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  async function loadClips(sessionId) {
    try {
      const { data, error: fetchError } = await supabase
        .from("clips")
        .select("*")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true });

      if (fetchError) throw fetchError;
      setClips((prev) => ({ ...prev, [sessionId]: data || [] }));
    } catch (err) {
      setError(err.message);
    }
  }

  function toggleExpand(sessionId) {
    if (expandedIds.includes(sessionId)) {
      setExpandedIds(expandedIds.filter((id) => id !== sessionId));
      return;
    }
    setExpandedIds([...expandedIds, sessionId]);
    if (!clips[sessionId]) loadClips(sessionId);
  }

  // Filters while typing, then opens the first matches so their videos show up
  function handleSearch(value) {
    setQuery(value);
    clearTimeout(searchTimer.current);
    if (!value.trim()) {
      setExpandedIds([]);
      return;
    }
    searchTimer.current = setTimeout(async () => {
      const ids = sessions.filter((s) => matchesTopic(s, value)).slice(0, AUTO_OPEN).map((s) => s.id);
      setExpandedIds(ids);
      for (const id of ids) {
        if (!clips[id]) await loadClips(id);
      }
    }, 350);
  }

  function refresh() {
    setClips({});
    setExpandedIds([]);
    setQuery("");
    fetchSessions();
  }

  async function downloadClip(session, clip, index) {
    setClipStatus((prev) => ({ ...prev, [clip.id]: { state: "busy" } }));
    try {
      const num = String(index + 1).padStart(2, "0");
      await saveClipToDisk(clip, `clip_${num}_${sanitizeName(session.topic_name)}.mp4`, (percent) =>
        setClipStatus((prev) =>
          // A late answer must not bring a finished clip back to "busy"
          prev[clip.id]?.state === "busy" ? { ...prev, [clip.id]: { state: "busy", percent } } : prev
        )
      );
      setClipStatus((prev) => ({ ...prev, [clip.id]: { state: "done" } }));
      return true;
    } catch (err) {
      setClipStatus((prev) => ({ ...prev, [clip.id]: { state: "failed", message: err.message } }));
      return false;
    }
  }

  async function downloadAll(session) {
    const sessionClips = clips[session.id];
    if (!sessionClips?.length) return;

    setDownloading(session.id);
    setNotification(null);
    setDownloadProgress({ current: 0, total: sessionClips.length });
    let successCount = 0;
    let finished = 0;
    let nextStart = 0;

    // Starts are spread out, so neither the browser nor the sites block them
    async function work(queue) {
      while (queue.length) {
        const { clip, i } = queue.shift();
        const wait = nextStart - Date.now();
        nextStart = Math.max(nextStart, Date.now()) + START_GAP_MS;
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        if (await downloadClip(session, clip, i)) successCount++;
        setDownloadProgress({ current: ++finished, total: sessionClips.length });
      }
    }

    // Instagram stays one at a time, because it uses your login and blocks quickly
    const all = sessionClips.map((clip, i) => ({ clip, i }));
    const isInstagram = ({ clip }) => clip.platform === "Instagram";
    const instagram = all.filter(isInstagram);
    const others = all.filter((item) => !isInstagram(item));
    await Promise.all([work(instagram), ...Array.from({ length: PARALLEL_DOWNLOADS }, () => work(others))]);

    setDownloading(null);
    setDownloadProgress({ current: 0, total: 0 });

    const failCount = sessionClips.length - successCount;
    if (failCount === 0) {
      setNotification({ type: "success", message: `✅ All ${successCount} clips downloaded successfully!` });
    } else {
      setNotification({ type: "partial", message: `📥 ${successCount} clips downloaded, ${failCount} failed. The reason is shown on each failed clip.` });
    }

    // Auto-dismiss after 8 seconds
    setTimeout(() => setNotification(null), 8000);
  }

  const visibleSessions = sessions.filter((s) => matchesTopic(s, query));

  if (loading) {
    return (
      <div className="space-y-4 animate-fade-in">
        <div className="glass rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--color-primary)] to-[var(--color-accent)] flex items-center justify-center text-sm">
              📥
            </div>
            <h2 className="text-lg font-bold">Clip Downloader</h2>
          </div>
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="shimmer h-16 rounded-xl mb-3"
              style={{ animationDelay: `${i * 0.2}s` }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="glass rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--color-primary)] to-[var(--color-accent)] flex items-center justify-center text-sm">
              📥
            </div>
            <div>
              <h2 className="text-lg font-bold">Clip Downloader</h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Sessions pushed from the RankFlow Extension
              </p>
            </div>
          </div>
          <button onClick={refresh} className="btn-secondary text-xs">
            ↻ Refresh
          </button>
        </div>

        <div className="relative mt-5">
          <input
            type="text"
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder="Search your topics by name..."
            aria-label="Search topics"
            className="input"
            style={{ paddingRight: "2.5rem" }}
          />
          {query && (
            <button
              onClick={() => handleSearch("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-white cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>
        {query.trim() && (
          <p className="text-xs text-[var(--color-text-muted)] mt-2">
            {visibleSessions.length} of {sessions.length} topics match
          </p>
        )}
      </div>

      {error && (
        <div className="bg-[rgba(255,107,107,0.1)] border border-[var(--color-danger)] rounded-xl p-4 text-sm text-[var(--color-danger)]">
          ⚠️ {error}
        </div>
      )}

      {notification && (
        <div
          className={`rounded-xl p-4 text-sm flex items-center justify-between ${
            notification.type === "success"
              ? "bg-[rgba(85,239,196,0.1)] border border-[#55EFC4] text-[#55EFC4]"
              : "bg-[rgba(253,203,110,0.1)] border border-[#FDCB6E] text-[#FDCB6E]"
          }`}
        >
          <span>{notification.message}</span>
          <button
            onClick={() => setNotification(null)}
            className="ml-4 opacity-60 hover:opacity-100 cursor-pointer transition-opacity"
          >
            ✕
          </button>
        </div>
      )}

      {/* Sessions */}
      {sessions.length === 0 ? (
        <div className="glass rounded-2xl p-12 text-center">
          <div className="text-5xl mb-4">📭</div>
          <h3 className="text-lg font-bold mb-2">No sessions yet</h3>
          <p className="text-[var(--color-text-muted)] text-sm max-w-md mx-auto">
            Use the RankFlow Chrome Extension to create a session, save clips
            while browsing, and end the session. Completed sessions will appear
            here.
          </p>
        </div>
      ) : visibleSessions.length === 0 ? (
        <div className="glass rounded-2xl p-12 text-center">
          <div className="text-5xl mb-4">🔎</div>
          <h3 className="text-lg font-bold mb-2">No topic matches &quot;{query.trim()}&quot;</h3>
          <p className="text-[var(--color-text-muted)] text-sm">Try fewer or different words.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleSessions.map((session, i) => {
            const isExpanded = expandedIds.includes(session.id);
            const isLoaded = !!clips[session.id];
            const sessionClips = clips[session.id] || [];
            const clipCount =
              session.clips?.[0]?.count || sessionClips.length || 0;
            const isDownloading = downloading === session.id;

            return (
              <div
                key={session.id}
                className="glass rounded-xl overflow-hidden card-hover stagger-item"
                style={{ animationDelay: `${Math.min(i, 10) * 0.06}s` }}
              >
                {/* Session Row */}
                <button
                  onClick={() => toggleExpand(session.id)}
                  className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-[var(--color-surface-lighter)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-4">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
                        isExpanded
                          ? "bg-gradient-to-br from-[var(--color-primary)] to-[var(--color-accent)] text-white"
                          : "bg-[var(--color-surface-lighter)] text-[var(--color-text-muted)]"
                      }`}
                    >
                      {isExpanded ? "▼" : "▶"}
                    </div>
                    <div>
                      <h3 className="font-semibold">{session.topic_name}</h3>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {formatDate(session.created_at)} • {clipCount} clip
                        {clipCount !== 1 ? "s" : ""} •{" "}
                        <span className={session.status === "active" ? "text-[var(--color-accent)]" : "text-[var(--color-text-muted)]"}>
                          {session.status === "active" ? "● Active" : "Ended"}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {isDownloading && (
                      <span className="text-xs text-[var(--color-accent)] font-medium">
                        {downloadProgress.current}/{downloadProgress.total}
                      </span>
                    )}
                  </div>
                </button>

                {/* Expanded Clips */}
                {isExpanded && (
                  <div className="border-t border-[var(--color-border)] px-5 py-4 space-y-3 bg-[var(--color-surface)] bg-opacity-30">
                    {/* Download All Button */}
                    <div className="flex justify-end">
                      <button
                        onClick={() => downloadAll(session)}
                        disabled={
                          downloading !== null || !sessionClips.length
                        }
                        className="btn-primary text-sm flex items-center gap-2"
                      >
                        {isDownloading ? (
                          <>
                            <span className="spinner" />
                            Downloading {downloadProgress.current}/
                            {downloadProgress.total}...
                          </>
                        ) : (
                          <>📥 Download All ({sessionClips.length})</>
                        )}
                      </button>
                    </div>

                    {/* Download Progress Bar */}
                    {isDownloading && (
                      <div className="progress-bar">
                        <div
                          className="progress-bar-fill"
                          style={{
                            width: `${
                              (downloadProgress.current /
                                downloadProgress.total) *
                              100
                            }%`,
                          }}
                        />
                      </div>
                    )}

                    {/* Clip List */}
                    {sessionClips.length > 0 ? (
                      <div className="space-y-2">
                        {sessionClips.map((clip, j) => {
                          const status = clipStatus[clip.id];
                          return (
                          <div
                            key={clip.id}
                            className="flex items-center gap-4 bg-[var(--color-surface)] rounded-lg px-4 py-3 stagger-item relative overflow-hidden"
                            style={{ animationDelay: `${j * 0.04}s` }}
                          >
                            <span className="text-xs text-[var(--color-text-muted)] font-mono w-6">
                              {String(j + 1).padStart(2, "0")}
                            </span>
                            
                            <Thumbnail url={clip.thumbnail_url} platform={clip.platform} />

                            {platformTag(clip.platform)}
                            
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate">
                                {clip.title || "Untitled"}
                              </p>
                              <a
                                href={clip.video_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-[var(--color-primary-light)] hover:text-[var(--color-primary)] transition-colors whitespace-nowrap mt-1 inline-block"
                              >
                                View original ↗
                              </a>
                              {status?.state === "failed" && (
                                <p className="text-xs text-[var(--color-danger)] mt-1">{status.message}</p>
                              )}
                            </div>
                            
                            <span className="text-xs text-[var(--color-text-muted)] tabular-nums whitespace-nowrap bg-[var(--color-surface-lighter)] px-2 py-1 rounded-md">
                              {formatNumber(clip.view_count)} {countLabel(clip.platform)}
                            </span>

                            <button
                              onClick={() => downloadClip(session, clip, j)}
                              disabled={status?.state === "busy"}
                              aria-label={`Download ${clip.title || "clip"}`}
                              className="btn-secondary text-xs whitespace-nowrap flex items-center justify-center gap-2 w-36 disabled:opacity-60 disabled:cursor-wait"
                              style={{ padding: "0.5rem 0.75rem", fontSize: "0.75rem" }}
                            >
                              {status?.state === "busy" ? (
                                <><span className="spinner" style={{ width: 14, height: 14 }} />
                                  {status.percent == null ? "Finding video" : status.percent < 100 ? `${status.percent}%` : "Finishing"}</>
                              ) : status?.state === "done" ? (
                                "✅ Downloaded"
                              ) : status?.state === "failed" ? (
                                "↻ Try again"
                              ) : (
                                "⬇ Download"
                              )}
                            </button>
                          </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-[var(--color-text-muted)] text-center py-4">
                        {isLoaded ? "No clips in this topic yet." : "Loading clips..."}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
