// Work that waits in line, so no website gets too many requests at once.
//
// max is how much runs at the same time, gapMs the pause between two starts. TikWM
// allows one request per second. Instagram uses the login in cookies.txt, and too many
// requests at once could get that account blocked. YouTube refuses everything for hours
// when a lot is asked in one moment.
const LANES = {
  TikTok: { max: 8, gapMs: 1200, laterGapMs: 1300 },
  Instagram: { max: 1, gapMs: 1000, laterGapMs: 3000 },
  YouTube: { max: 3, gapMs: 500, laterGapMs: 500 },
  strips: { max: 2, gapMs: 0, laterGapMs: 0 }, // work on this computer, so the page stays quick
  other: { max: 8, gapMs: 0, laterGapMs: 0 },
};

// Kept on globalThis, because Next.js may load this file more than once
const lanes = (globalThis.rankflowLanes ??= new Map());

/** Runs work in the order it came in. With "later" it only runs when nothing else is waiting. */
export function inLine(site, work, { later = false } = {}) {
  const name = LANES[site] ? site : "other";
  if (!lanes.has(name)) lanes.set(name, { queue: [], later: [], running: 0, nextStart: 0, nextLater: 0, timer: null });
  const lane = lanes.get(name);
  (later ? lane.later : lane.queue).push(work);
  startNext(name);
}

function startNext(name) {
  const lane = lanes.get(name);
  const { max, gapMs, laterGapMs } = LANES[name];
  clearTimeout(lane.timer);
  while (lane.running < max) {
    const from = lane.queue.length ? lane.queue : lane.later;
    if (!from.length) return;
    const now = Date.now();
    const at = from === lane.queue ? lane.nextStart : Math.max(lane.nextStart, lane.nextLater);
    if (at > now) {
      lane.timer = setTimeout(startNext, at - now, name);
      return;
    }
    lane.nextStart = now + gapMs;
    if (from === lane.later) lane.nextLater = now + laterGapMs;
    lane.running++;
    from.shift()().finally(() => { lane.running--; startNext(name); });
  }
}
