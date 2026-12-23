/** Talks to the Clip Finder on this PC. */
export async function askFinder(path, body) {
  const res = await fetch(`/api/clip-finder${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const answer = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(answer?.error || "RankFlow did not answer. Is it still running?");
  return answer;
}

/** Starts loading videos before the button is pressed, so the clips are there sooner. */
export const loadEarly = (urls) => { if (urls.length) askFinder("", { urls }).catch(() => {}); };
