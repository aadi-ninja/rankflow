// Talks to /api/download: starts downloads on the server and follows them.
import { saveInto } from "./folder";
import { own } from "./own";

const POLL_MS = 250;
const PATIENCE_MS = 10000; // without any answer
const active = new Map(); // download id -> { onUpdate, resolve, reject }
let answeredAt = 0;

// One request asks about every running download
async function poll() {
  const jobs = await own(`/api/download?progress=${[...active.keys()].join(",")}`).then((res) => (res.ok ? res.json() : null)).catch(() => null);
  if (jobs) answeredAt = Date.now();
  for (const [id, job] of Object.entries(jobs || {})) {
    const download = active.get(id);
    if (!download) continue;
    if (job && job.state !== "ready" && job.state !== "failed") {
      download.onUpdate(job);
      continue;
    }
    active.delete(id);
    if (job?.state === "ready") download.resolve(job.details);
    else download.reject(Object.assign(new Error(job?.error || "RankFlow was restarted during this download. Try it again."), { again: job?.again }));
  }
  if (Date.now() - answeredAt > PATIENCE_MS) {
    active.forEach((download) => download.reject(new Error("RankFlow was closed during this download. Start it, then try again.")));
    active.clear();
  }
  if (active.size) setTimeout(poll, POLL_MS);
}

/**
 * Starts a download and resolves with { id, details } once the server has the video. With "strip"
 * it also keeps small pictures of the clip for Claude, and with "only" it keeps nothing else.
 */
export async function prepareDownload(url, onUpdate, strip) {
  const id = crypto.randomUUID();
  const res = await own("/api/download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, url, strip }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `Download failed (HTTP ${res.status})`);
  }
  const details = await new Promise((resolve, reject) => {
    active.set(id, { onUpdate, resolve, reject });
    if (active.size > 1) return;
    answeredAt = Date.now();
    setTimeout(poll, POLL_MS);
  });
  return { id, details };
}

/** Puts a prepared video into the chosen folder, or into Downloads. */
export async function saveDownload(id, filename, folder) {
  const res = await own(`/api/download?file=${id}`);
  if (!res.ok) throw new Error(res.status === 404 ? "This download waited too long. Try it again." : `Download failed (HTTP ${res.status})`);
  if (folder) return saveInto(folder, filename, res.body);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await res.blob());
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
