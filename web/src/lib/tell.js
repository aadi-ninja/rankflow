// Things that happen in the page also show up in the black window
const last = new Map(); // text -> when, so an error that repeats does not fill the window

export function tell(area, text, kind) {
  if (typeof window === "undefined") return globalThis.rankflowTell?.(area, text, kind); // the morning message has no page
  const now = Date.now();
  if (kind === "bad" && now - (last.get(text) || 0) < 5000) return;
  if (last.size > 50) last.clear();
  last.set(text, now);
  fetch("/api/log", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ area, text: String(text).slice(0, 900), kind }) }).catch(() => {});
}

export function watchErrors() {
  const where = (err) => String(err?.stack || "").split("\n").find((l) => /:\d+:\d+/.test(l))?.trim().replace(location.origin, "") || "";
  const onError = (e) => tell("Page error", `${e.message} ${where(e.error)}`, "bad");
  const onRejection = (e) => tell("Page error", `${e.reason?.message || e.reason} ${where(e.reason)}`, "bad");
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
}
