"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AuthProvider, { useAuth } from "@/components/AuthProvider";
import Channels from "@/components/Channels";
import ClipFinder from "@/components/ClipFinder";
import Discover from "@/components/Discover";
import Library from "@/components/Library";
import LoginPage from "@/components/LoginPage";
import Plan from "@/components/Plan";
import Settings from "@/components/Settings";
import Today from "@/components/Today";
import TopicSheet from "@/components/TopicSheet";
import { Icon, ToastProvider } from "@/components/ui";
import { useApiKey } from "@/lib/apiKey";
import { AppContext } from "@/lib/app";
import { refreshUploads } from "@/lib/radar";
import { useStore } from "@/lib/useStore";

const PAGES = [
  { id: "today", label: "Today", Page: Today },
  { id: "discover", label: "Discover", Page: Discover },
  { id: "finder", label: "Clip Finder", Page: ClipFinder },
  { id: "library", label: "Library", Page: Library },
  { id: "channels", label: "Channels", Page: Channels },
  { id: "plan", label: "Plan", Page: Plan },
  { id: "settings", label: "Settings", Page: Settings },
];

const REFRESH_AFTER = 3 * 3600e3;

function App() {
  const { user, loading, signOut } = useAuth();
  const [page, setPage] = useState("today");
  const [opened, setOpened] = useState(["today"]); // pages stay open in the background, so going back is instant
  const [topic, setTopic] = useState(null);
  const [links, setLinks] = useState(null); // links handed to the Clip Finder
  const { key: apiKey, loaded: keyLoaded } = useApiKey(user);
  const [channels] = useStore("channels");
  const [uploads] = useStore("uploads");
  const refreshing = useRef(false);

  const go = useCallback((id) => {
    setPage(id);
    setOpened((all) => (all.includes(id) ? all : [...all, id]));
    history.replaceState(null, "", `#${id}`);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const wanted = location.hash.slice(1);
    if (PAGES.some((p) => p.id === wanted)) queueMicrotask(() => go(wanted));
  }, [go]);

  // Watched channels are looked at again every 3 hours. Costs 2 points each.
  useEffect(() => {
    if (!apiKey || !channels?.length || !uploads || refreshing.current) return;
    const old = channels.filter((c) => !(Date.now() - uploads[c.id]?.at < REFRESH_AFTER));
    if (!old.length) return;
    refreshing.current = true;
    refreshUploads(old, apiKey).catch(() => {}).finally(() => { setTimeout(() => { refreshing.current = false; }, 60000); });
  }, [apiKey, channels, uploads]);

  const app = useMemo(() => ({
    user, apiKey, keyLoaded, go, openTopic: setTopic, links,
    findClips: (list) => { setLinks({ list, at: Date.now() }); setTopic(null); go("finder"); },
  }), [user, apiKey, keyLoaded, go, links]);

  if (loading) return <div className="min-h-dvh grid place-items-center"><Logo /></div>;
  if (!user) return <LoginPage />;

  return (
    <AppContext.Provider value={app}>
      <div className="md:grid md:grid-cols-[208px_minmax(0,1fr)] min-h-dvh">
        <nav aria-label="Pages" className="sticky top-0 z-40 bg-bg border-b md:border-b-0 md:border-r border-line md:h-dvh flex md:flex-col gap-1 p-2 md:p-4 overflow-x-auto">
          <div className="hidden md:block px-3 pt-2 pb-6"><Logo /></div>
          {PAGES.map((p) => (
            <button
              key={p.id}
              onClick={() => go(p.id)}
              aria-current={page === p.id ? "page" : undefined}
              className={`flex items-center gap-3 px-3 min-h-10 rounded-[9px] text-[14px] font-semibold whitespace-nowrap transition-colors ${page === p.id ? "bg-raised text-text" : "text-muted hover:text-text"}`}
            >
              <Icon name={p.id} className={page === p.id ? "text-mark" : ""} />
              {p.label}
            </button>
          ))}
          <div className="hidden md:block mt-auto px-3 small text-muted">
            <p className="truncate" title={user.email}>{user.user_metadata?.full_name || user.email}</p>
            <button onClick={signOut} className="hover:text-text underline underline-offset-4 decoration-line">Sign out</button>
          </div>
        </nav>
        <main className="min-w-0 px-5 md:px-10 py-8 md:py-10 max-w-[1320px] w-full">
          {PAGES.filter((p) => opened.includes(p.id)).map(({ id, Page }) => (
            <section key={id} hidden={page !== id}><Page active={page === id} /></section>
          ))}
        </main>
      </div>
      <TopicSheet topic={topic} onClose={() => setTopic(null)} />
    </AppContext.Provider>
  );
}

export function Logo({ size = 22 }) {
  return (
    <span className="inline-flex items-baseline gap-[0.28em]" style={{ fontSize: size }}>
      <span className="rank text-mark" style={{ fontSize: "1.35em" }}>1</span>
      <span className="font-extrabold tracking-tight" style={{ fontStretch: "88%" }}>RankFlow</span>
    </span>
  );
}

export default function Home() {
  return <AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider>;
}
