// Talks to /api/download: starts downloads on the server and follows them.

const POLL_MS = 600;
const active = new Map(); // download id -> { onUpdate, resolve, reject }

// One request asks about every running download
async function poll() {
  const res = await fetch(`/api/download?progress=${[...active.keys()].join(",")}`).catch(() => null);
  const jobs = res?.ok ? await res.json().catch(() => null) : null;
  if (jobs) {
    for (const [id, job] of Object.entries(jobs)) {
      const download = active.get(id);
      if (!download) continue;
      if (job && job.state !== "ready" && job.state !== "failed") {
        download.onUpdate(job);
        continue;
      }
      active.delete(id);
      if (job?.state === "ready") download.resolve();
      else download.reject(new Error(job?.error || "RankFlow was restarted during this download."));
    }
  }
  if (active.size) setTimeout(poll, POLL_MS);
}

/** Starts a download and resolves with its id once the server has the video. */
export async function prepareDownload(url, onUpdate) {
  const id = crypto.randomUUID();
  const res = await fetch("/api/download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, url }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `Download failed (HTTP ${res.status})`);
  }
  await new Promise((resolve, reject) => {
    active.set(id, { onUpdate, resolve, reject });
    if (active.size === 1) setTimeout(poll, POLL_MS);
  });
  return id;
}

/** Puts a prepared video into the Downloads folder. */
export async function saveDownload(id, filename) {
  const res = await fetch(`/api/download?file=${id}`);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await res.blob());
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
