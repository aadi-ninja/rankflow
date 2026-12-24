// Reads a channel's own numbers and says what to do. It only speaks when the
// numbers are clear: every comparison is checked against pure chance, and Shorts
// are compared with the ones posted around the same time, so a channel that is
// growing or shrinking does not make a topic look better or worse than it is.
import { DAY, daysOld, madeBefore, viewsPerHour } from "./numbers";
import { sameTopic, topicName, topicWords } from "./topics";

const LEAST = 12; // settled Shorts needed to say anything
const CHANCE = 0.05; // how often luck alone may give the same result

const middle = (numbers) => {
  const s = [...numbers].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0;
};
const log = (views) => Math.log10(Math.max(1, views));

/** How often a difference this large comes up when the Shorts are shuffled. Stops early when it is clearly luck. */
function luck(a, b) {
  const all = [...a, ...b];
  const found = Math.abs(middle(a) - middle(b));
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let as = 0;
  const TRIES = 1000;
  for (let n = 0; n < TRIES && as <= TRIES * CHANCE; n++) {
    for (let i = 0; i < a.length; i++) {
      const j = i + Math.floor(random() * (all.length - i));
      [all[i], all[j]] = [all[j], all[i]];
    }
    if (Math.abs(middle(all.slice(0, a.length)) - middle(all.slice(a.length))) >= found - 1e-9) as++;
  }
  return as / TRIES;
}

// ── Series: "Part 2", "P3" ──
const partOf = (title) => Number(title.match(/\b(?:part|pt|p)[\s.-]*(\d{1,2})\b/i)?.[1]) || 1;
const seriesName = (title) => {
  const name = topicName(title.replace(/\b(?:part|pt|p)[\s.-]*\d{1,2}\b/gi, " "));
  const short = name.replace(/^(best|funniest|funny|most|craziest|cutest)( of)? (?=\S+ \S)/i, "");
  return short[0].toUpperCase() + short.slice(1);
};
const seriesWords = (title) => topicWords(title.replace(/\b(?:part|pt|p)[\s.-]*\d{1,2}\b/gi, " "));

function sameSeries(a, b) {
  const [small, large] = a.length <= b.length ? [a, b] : [b, a];
  return small.length > 0 && small.every((w) => large.includes(w)) && (small.length === large.length || small.length >= 2);
}

/** Shorts with the same idea, oldest first. */
function findSeries(videos) {
  const list = [];
  for (const v of [...videos].sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt))) {
    const words = seriesWords(v.title);
    if (!words.length) continue;
    const known = list.find((s) => sameSeries(s.words, words));
    if (known) known.videos.push(v);
    else list.push({ name: seriesName(v.title), words, videos: [v] });
  }
  return list;
}

/** Everything the Channels page shows about one channel. Null when there are too few Shorts. */
export function insightsOf(videos = []) {
  const shorts = videos.filter((v) => v.seconds > 0).sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt));
  // The first two days say little: YouTube is still trying a Short out
  const settled = shorts.filter((v) => daysOld(v.publishedAt) > 2);
  if (settled.length < LEAST) return null;
  const usual = middle(settled.map((v) => v.views));

  // How much better a Short did than the 12 posted around it
  const nearby = new Map(settled.map((v, i) => {
    const from = Math.max(0, Math.min(i - 6, settled.length - 13));
    return [v, log(v.views) - middle(settled.slice(from, from + 13).filter((o) => o !== v).map((o) => log(o.views)))];
  }));
  const compare = (test) => {
    const a = settled.filter(test), b = settled.filter((v) => !test(v));
    if (a.length < 4 || b.length < 4) return null;
    const x = a.map((v) => nearby.get(v)), y = b.map((v) => nearby.get(v));
    return { times: 10 ** (middle(x) - middle(y)), luck: luck(x, y), videos: a, usual: middle(a.map((v) => v.views)), others: middle(b.map((v) => v.views)) };
  };
  // The plain numbers have to say the same thing
  const clear = (c) => c && c.luck < CHANCE && ((c.times >= 1.6 && c.usual >= c.others * 1.3) || (c.times <= 0.625 && c.others >= c.usual * 1.3));

  const series = findSeries(shorts);
  const advice = [];

  // ── Is the channel going up or down? ──
  const recent = settled.filter((v) => daysOld(v.publishedAt) <= 16);
  const before = settled.filter((v) => daysOld(v.publishedAt) > 16 && daysOld(v.publishedAt) <= 60);
  let trend = null;
  if (recent.length >= 4 && before.length >= 4) {
    const now = middle(recent.map((v) => v.views)), then = middle(before.map((v) => v.views));
    // New Shorts still collect views, so a fall has to be a large one
    if (luck(recent.map((v) => log(v.views)), before.map((v) => log(v.views))) < CHANCE && (now >= then * 1.5 || now <= then * 0.5)) trend = { now, then, up: now > then, below: recent.filter((v) => v.views < then).length, count: recent.length };
  }

  // ── Parts ──
  // A title that is on nearly every Short is a habit, not a series
  const parts = series.filter((s) => s.videos.length >= 2 && s.videos.length <= Math.max(8, shorts.length * 0.3));
  const second = parts.filter((s) => s.videos[0].views >= usual * 2 && nearby.has(s.videos[1]));
  // What the second try of a hit usually does, compared with a normal Short
  const followUp = second.length >= 3 ? { views: middle(second.map((s) => s.videos[1].views)), share: middle(second.map((s) => s.videos[1].views / s.videos[0].views)), count: second.length } : null;

  for (const s of parts) {
    const done = s.videos.filter((v) => nearby.has(v));
    if (done.length < 3) continue;
    const views = done.map((v) => v.views);
    const last = views.at(-1), best = Math.max(...views);
    const age = daysOld(done.at(-1).publishedAt);
    if (age > 45) continue;
    if (last < usual * 0.8 && last < best * 0.35) advice.push({ kind: "stop", weight: 3 + log(best / last), title: s.name, videos: done, topic: s.name });
    else if (last >= usual && views.at(-1) > views.at(-2) && views.at(-2) > views.at(-3)) advice.push({ kind: "next", weight: 5 + log(last / usual), title: s.name, part: Math.max(...s.videos.map((v) => partOf(v.title))) + 1, videos: done, topic: s.name });
  }

  // Hits that were never tried again
  if (!followUp || followUp.views > usual * 1.3) {
    series.filter((s) => s.videos.length === 1 && nearby.has(s.videos[0]) && s.videos[0].views >= usual * 4 && daysOld(s.videos[0].publishedAt) < 60)
      .sort((a, b) => b.videos[0].views - a.videos[0].views).slice(0, 3)
      .forEach((s) => advice.push({ kind: "again", weight: 4 + log(s.videos[0].views / usual), title: s.name, videos: s.videos, topic: s.name }));
  }

  // ── Words, length, time of day, number of uploads ──
  const checked = [];
  const words = new Map();
  for (const v of settled) for (const w of topicWords(v.title)) words.set(w, (words.get(w) || 0) + 1);
  const wordResults = [...words].filter(([, n]) => n >= 5).map(([word]) => ({ word, ...compare((v) => topicWords(v.title).includes(word)) })).filter((r) => r.videos);
  // More words means more chances to be fooled, so each one has to be clearer
  for (const r of wordResults.filter((r) => clear(r) && r.luck < CHANCE / Math.max(1, wordResults.length / 2))) {
    const inTitle = r.videos[0].title.match(new RegExp(`\\b${r.word}\\p{L}*`, "iu"))?.[0] || r.word;
    advice.push({ kind: r.times > 1 ? "wordUp" : "wordDown", weight: 2 + Math.abs(Math.log10(r.times)), title: inTitle, ...r });
  }

  const half = middle(settled.map((v) => v.seconds));
  const length = compare((v) => v.seconds <= half);
  if (clear(length)) advice.push({ kind: "length", weight: 4.5, seconds: Math.round(half), ...length });
  else checked.push("video length");

  const slots = [[5, 12, "in the morning"], [12, 17, "in the afternoon"], [17, 22, "in the evening"], [22, 29, "at night"]];
  const hour = (v) => { const h = new Date(v.publishedAt).getHours(); return h < 5 ? h + 24 : h; };
  const times = slots.map(([from, to, name]) => ({ name, from, to: to % 24, ...compare((v) => hour(v) >= from && hour(v) < to) })).filter((s) => s.videos);
  const slot = times.filter((s) => clear(s) && s.luck < CHANCE / Math.max(1, times.length / 2)).sort((a, b) => Math.abs(Math.log(b.times)) - Math.abs(Math.log(a.times)))[0];
  if (slot) advice.push({ kind: "time", weight: 2, title: slot.name, ...slot });
  else if (times.length > 1) checked.push("time of day");

  const dayOf = (v) => new Date(v.publishedAt).toDateString();
  const perDay = new Map();
  for (const v of shorts) perDay.set(dayOf(v), (perDay.get(dayOf(v)) || 0) + 1);
  const busy = compare((v) => perDay.get(dayOf(v)) >= 3);
  if (clear(busy)) advice.push({ kind: "busy", weight: 2, ...busy });
  else if (busy) checked.push("number of uploads a day");

  advice.sort((a, b) => b.weight - a.weight);
  return { usual, trend, followUp, advice, checked, shorts, hits: settled.filter((v) => v.views >= usual * 3).length, settled: settled.length };
}

/** Shorts with the most new views in the last day, best first. "at" is when the views were read. */
export function risingOf(videos = [], at = Date.now()) {
  return videos.map((v) => {
    // Every Short starts at 0. Of all notes, the one closest to a day ago counts.
    const notes = [[new Date(v.publishedAt).getTime(), 0], ...(v.seen || [])].filter(([t]) => at - t >= 3 * 36e5 && at - t <= 3 * DAY);
    const note = notes.sort((a, b) => Math.abs(at - a[0] - DAY) - Math.abs(at - b[0] - DAY))[0];
    return note && { ...v, perDay: Math.round(((v.views - note[1]) / (at - note[0])) * DAY) };
  }).filter((v) => v?.perDay > 0).sort((a, b) => b.perDay - a.perDay);
}

/** Keeps earlier view counts of each Short, at most one every 6 hours, so its speed can be seen. */
export function withNotes(videos, before) {
  const old = new Map((before?.videos || []).map((v) => [v.id, v]));
  return videos.map((v) => {
    const last = old.get(v.id);
    if (!last) return v;
    const seen = last.seen || [];
    return { ...v, seen: (seen.length && before.at - seen.at(-1)[0] < 6 * 36e5 ? seen : [...seen, [before.at, last.views]]).slice(-10) };
  });
}

const isRanking = (title) => /\brank|\btop ?\d/i.test(title);

/** For the morning message: up to 3 Shorts of rivals and 3 of others that take off right now. */
export function pickMorning({ channels, uploads, search }) {
  const items = [];
  const add = (list, most, about) => {
    let n = 0;
    for (const v of list) {
      if (n >= most) break;
      if (!seriesWords(v.title).length) continue; // "Part 2" does not say what it is about
      const topic = seriesName(v.title);
      // One line for each topic, and not three times the same channel
      if (items.some((i) => sameTopic(i.topic, topic)) || items.filter((i) => i.channelId === v.channelId).length >= 2) continue;
      const last = madeBefore(topic, channels, uploads);
      const made = last && daysOld(last.publishedAt) < 45 ? Math.max(1, Math.round(daysOld(last.publishedAt))) : null;
      items.push({ topic, channelId: v.channelId, channel: (channels.find((c) => c.id === v.channelId)?.title || v.channelTitle || "").trim(), url: v.url, views: v.views, days: Math.max(1, Math.round(daysOld(v.publishedAt))), made, ...about(v) });
      n++;
    }
  };
  const rivals = channels.filter((c) => !c.mine).flatMap((c) => risingOf(uploads[c.id]?.videos, uploads[c.id]?.at)).filter((v) => daysOld(v.publishedAt) < 30 && v.perDay >= 50000);
  add(rivals.sort((a, b) => b.perDay - a.perDay), 3, (v) => ({ rival: true, perDay: v.perDay }));
  const watched = new Set(channels.map((c) => c.id));
  const others = (search?.videos || []).filter((v) => !watched.has(v.channelId) && isRanking(v.title) && daysOld(v.publishedAt) < 4 && v.views >= 100000);
  add(others.sort((a, b) => viewsPerHour(b) - viewsPerHour(a)), 3, () => ({ rival: false }));
  return items;
}
