"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AuthProvider, { useAuth } from "@/components/AuthProvider";
import Bulk from "@/components/Bulk";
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
import { useConnect } from "@/lib/extension";
import { openLibrary } from "@/lib/library";
import { useOwn } from "@/lib/own";
import { refreshUploads } from "@/lib/radar";
import { useStore } from "@/lib/useStore";

const PAGES = [
  { id: "today", label: "Today", Page: Today },
  { id: "discover", label: "Discover", Page: Discover },
  { id: "finder", label: "Clip Finder", Page: ClipFinder },
  { id: "library", label: "Library", Page: Library },
  { id: "bulk", label: "Bulk Download", Page: Bulk },
  { id: "channels", label: "Channels", Page: Channels },
  { id: "plan", label: "Plan", Page: Plan },
  { id: "settings", label: "Settings", Page: Settings },
];

const REFRESH_AFTER = 3 * 3600e3;
const LOOK_EVERY = 10 * 60e3;
const LIBRARY_AFTER = 4000; // loads in the background, so it opens at once. This also makes the daily copy

function App() {
  const { user, loading, signOut } = useAuth();
  const [page, setPage] = useState("today");
  const [opened, setOpened] = useState(["today"]); // pages stay open in the background, so going back is instant
  const [topic, setTopic] = useState(null);
  const [links, setLinks] = useState(null); // links handed to the Clip Finder
  const { key: apiKey, loaded: keyLoaded } = useApiKey(user);
  useConnect(user?.id);
  const [channels] = useStore("channels");
  const [uploads] = useStore("uploads");
  const refreshing = useRef(false);
  const [round, setRound] = useState(0);

  const go = useCallback((id, part) => {
    setPage(id);
    setOpened((all) => (all.includes(id) ? all : [...all, id]));
    history.replaceState(null, "", `#${id}${typeof part === "string" ? `/${part}` : ""}`);
    window.dispatchEvent(new PopStateEvent("popstate")); // the Library shows what the address says
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const [wanted, part] = location.hash.slice(1).split("/");
    if (PAGES.some((p) => p.id === wanted)) queueMicrotask(() => go(wanted, part));
  }, [go]);

  // Friends who only collect clips have no YouTube key. They start in the Library.
  useEffect(() => {
    if (keyLoaded && !apiKey && !PAGES.some((p) => p.id === location.hash.slice(1).split("/")[0])) queueMicrotask(() => go("library"));
  }, [keyLoaded, apiKey, go]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const timer = setTimeout(openLibrary, LIBRARY_AFTER, userId);
    return () => clearTimeout(timer);
  }, [userId]);

  // Watched channels are looked at again every 3 hours. Costs 2 points each.
  useEffect(() => {
    const timer = setInterval(() => setRound((n) => n + 1), LOOK_EVERY);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!apiKey || !channels?.length || !uploads || refreshing.current) return;
    const old = channels.filter((c) => !(Date.now() - uploads[c.id]?.at < REFRESH_AFTER));
    if (!old.length) return;
    refreshing.current = true;
    refreshUploads(old, apiKey).catch(() => {}).finally(() => { setTimeout(() => { refreshing.current = false; }, 60000); });
  }, [apiKey, channels, uploads, round]);

  const app = useMemo(() => ({
    user, apiKey, keyLoaded, go, openTopic: setTopic, links,
    findClips: (list) => { setLinks({ list, at: Date.now() }); setTopic(null); go("finder"); },
  }), [user, apiKey, keyLoaded, go, links]);

  if (loading) return <div className="min-h-dvh grid place-items-center"><Logo /></div>;
  if (!user) return <LoginPage />;

  return (
    <AppContext.Provider value={app}>
      <div className="md:grid md:grid-cols-[236px_minmax(0,1fr)] min-h-dvh">
        <nav aria-label="Pages" className="float sticky top-0 md:top-3 z-40 md:m-3 md:mr-0 md:rounded-[26px] md:h-[calc(100dvh-24px)] flex md:flex-col gap-1 p-2 md:p-3.5 overflow-x-auto">
          <div className="hidden md:block px-3 pt-3 pb-6"><Logo /></div>
          {PAGES.map((p) => (
            <button
              key={p.id}
              onClick={() => go(p.id)}
              aria-current={page === p.id ? "page" : undefined}
              className={`flex items-center gap-3 px-3 min-h-11 rounded-[14px] text-[14px] font-semibold whitespace-nowrap transition-colors ${page === p.id ? "nav-on text-text" : "text-muted hover:text-text hover:bg-panel"}`}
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
        <main className="min-w-0 px-5 md:pl-9 md:pr-10 py-8 md:py-11 max-w-[1720px] w-full">
          <Closed />
          {PAGES.filter((p) => opened.includes(p.id)).map(({ id, Page }) => (
            <section key={id} hidden={page !== id}><Page active={page === id} /></section>
          ))}
        </main>
      </div>
      <TopicSheet topic={topic} onClose={() => setTopic(null)} />
    </AppContext.Provider>
  );
}

/** Shows when the black window was closed, or when something could not be saved. */
function Closed() {
  const { closed, unsaved } = useOwn();
  if (!closed && !unsaved) return null;
  return (
    <p className="float sticky top-3 z-30 rounded-[15px] px-4 py-3 mb-6 text-bad font-semibold" role="alert">
      {closed ? "RankFlow is closed. Start it again with the icon on your desktop, and this page goes on by itself." : "Your last changes are not saved yet. The black window says why."}
    </p>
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
