// Reads the ranking list on the screen ("1. 2. 3." with a name behind each
// number). A clip often has several camera shots. The list tells which ones
// belong together: a new name appears when a new clip starts.
//
// Nothing is read as letters. A name is a pattern that stays in the same place
// while the picture behind it changes.

const W = 180;
const H = 320;
const FPS = 10;
const NAME = 66; // how wide a name can be
const NUMBER = 16;

const WIDE = 150; // the list stands on the left

// Every point compared with the 9 x 9 points around it, from -1 to 1. This keeps
// text and takes away how bright the picture behind it is.
function edges(frame, top = 0, bottom = H) {
  const out = new Float32Array(WIDE * H);
  const columns = new Int32Array(WIDE + 4);
  const from = Math.max(4, top), to = Math.min(H - 4, bottom);
  for (let y = from - 4; y < from + 4; y++) for (let x = 0; x < columns.length; x++) columns[x] += frame[y * W + x];
  for (let y = from; y < to; y++) {
    const next = (y + 4) * W, old = (y - 5) * W, row = y * W;
    for (let x = 0; x < columns.length; x++) columns[x] += frame[next + x] - (y > from ? frame[old + x] : 0);
    let sum = 0;
    for (let x = 0; x < 4; x++) sum += columns[x];
    for (let x = 0; x < WIDE; x++) {
      sum += columns[x + 4];
      if (x > 4) sum -= columns[x - 5];
      const v = (frame[row + x] - sum / (9 * Math.min(9, x + 5))) / 14;
      out[y * WIDE + x] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  }
  return out;
}

/** Where the numbers stand, or null. "steady" marks points that look the same in nearly every shot. */
function findList(steady) {
  let best = null;
  const lefts = Array.from({ length: 32 }, (_, i) => i * 2);
  const steps = Array.from({ length: 36 }, (_, i) => 11 + i);
  const search = (lefts, steps) => { for (const left of lefts) {
    const numbers = new Int32Array(H + 1);
    const names = new Int32Array(H + 1);
    for (let y = 0; y < H; y++) {
      let a = 0, b = 0;
      for (let x = left; x < left + NUMBER; x++) a += steady[y * WIDE + x];
      for (let x = left + NUMBER + 2; x < Math.min(WIDE, left + NUMBER + NAME); x++) b += steady[y * WIDE + x];
      numbers[y + 1] = numbers[y] + a;
      names[y + 1] = names[y] + b;
    }
    const filled = (sums, from, to, wide) => (sums[Math.min(H, to)] - sums[Math.max(0, from)]) / (Math.max(1, to - from) * wide);
    for (const half of [3, 4, 6, 8, 10]) for (let first = 36; first < H - 28; first++) {
      if (filled(numbers, first - half, first + half + 1, NUMBER) < 0.12) continue;
      for (const step of steps) {
        if (half * 2 + 3 > step || first + 2 * step >= H - 6) continue;
        let score = 0, rows = 0, titles = 0;
        for (; rows < 10; rows++) {
          const y = Math.round(first + rows * step);
          if (y + half >= H) break;
          const inside = filled(numbers, y - half, y + half + 1, NUMBER);
          if (inside < 0.12) break;
          const between = rows ? filled(numbers, Math.round(first + (rows - 1) * step) + half + 1, y - half, NUMBER) : 0;
          if (between > inside * 0.45) break;
          score += Math.min(inside, 0.5) - between * 1.5;
          if (filled(names, y - half, y + half + 1, NAME - 2) > 0.35) titles++;
          if (rows >= 2 && titles <= (rows + 1) * 0.34 && score > (best?.score ?? 0)) best = { score, left, first, step, half, rows: rows + 1 };
        }
      }
    }
  } };
  search(lefts, steps);
  if (best) search([best.left - 2, best.left, best.left + 2].filter((v) => v >= 0), [best.step - 0.5, best.step + 0.5]);
  return best;
}

/**
 * For every cut between two shots: 1 the same clip goes on, -1 a new clip starts, 0 not sure.
 * "frames" are grey pictures of 180 x 320, 10 per second. distance(a, b) tells how
 * different the colours of two shots are. "late" holds the moments a name came
 * long after the cut, where a cut may have been missed.
 */
export function readRanks(frames, shots, distance) {
  const answer = new Array(Math.max(0, shots.length - 1)).fill(0);
  const count = shots.length;
  if (count < 3) return { answer, late: [] };
  const kept = new Map();
  const at = (i) => { if (!kept.has(i)) kept.set(i, edges(frames[i])); return kept.get(i); };
  // The second half of a shot, because some names come a moment after the cut
  const looks = shots.map((s) => {
    const from = Math.round(s.start * FPS) + 1;
    const to = Math.max(from + 1, Math.min(frames.length, Math.round(s.end * FPS) - 1));
    const start = Math.floor(from + (to - from) * 0.5);
    const step = Math.max(1, (to - start) / 5);
    const mean = new Float32Array(WIDE * H);
    let n = 0;
    for (let i = start; i < to; i += step) {
      const e = at(Math.floor(i));
      for (let p = 0; p < mean.length; p++) mean[p] += e[p];
      n++;
    }
    if (n) for (let p = 0; p < mean.length; p++) mean[p] /= n;
    return mean;
  });
  const steady = new Uint8Array(WIDE * H);
  for (let p = 0; p < steady.length; p++) {
    let light = 0, dark = 0;
    for (const look of looks) if (look[p] > 0.3) light++; else if (look[p] < -0.3) dark++;
    if (Math.max(light, dark) >= count * 0.8) steady[p] = 1;
  }
  const list = findList(steady);
  if (!list) return { answer, late: [] };

  // The title right above the list can look like its first row. It is much longer than a name, and always there
  const always = Array.from({ length: list.rows }, (_, row) => {
    const middle = Math.round(list.first + row * list.step);
    let n = 0;
    for (let y = middle - 5; y <= Math.min(H - 1, middle + 5); y++) for (let x = list.left + NUMBER + 1; x < WIDE; x++) n += steady[y * WIDE + x];
    return n;
  });
  let titles = 0;
  while (always[titles] > 400) titles++;

  // Above 1: the same name in both. Longer names count more, short ones have to fit better.
  const alike = (a, b, row) => {
    const middle = Math.round(list.first + row * list.step);
    const x0 = list.left + NUMBER + 1;
    let best = -1;
    for (const [wide, need] of [[26, 0.6], [44, 0.5], [NAME, 0.42]]) {
      let aa = 0, bb = 0, ab = 0;
      for (let y = Math.max(0, middle - 5); y <= Math.min(H - 1, middle + 5); y++) {
        for (let x = x0; x < Math.min(WIDE, x0 + wide); x++) {
          const u = a[y * WIDE + x], v = b[y * WIDE + x];
          aa += u * u; bb += v * v; ab += u * v;
        }
      }
      if (aa > 1 && bb > 1) best = Math.max(best, ab / Math.sqrt(aa * bb) / need);
    }
    return best;
  };

  const average = (list) => {
    const mean = new Float32Array(WIDE * H);
    for (const s of list) for (let p = 0; p < mean.length; p++) mean[p] += looks[s][p] / list.length;
    return mean;
  };
  // Runs of shots that show the same name in a row
  const runsOf = (row) => {
    const runs = [];
    for (let from = 0; from < count;) {
      let to = from;
      while (to + 1 < count) {
        const fits = [];
        for (let s = Math.max(from, to - 3); s <= to; s++) fits.push(alike(looks[s], looks[to + 1], row));
        if (Math.max(fits.reduce((s, v) => s + v, 0) / fits.length, fits[fits.length - 1]) < 0.8) break;
        to++;
      }
      if (to > from) runs.push({ from, to });
      from = to + 1;
    }
    return runs;
  };

  // In most videos a name stays until the end. "since" is the shot it appears in.
  const all = Array.from({ length: list.rows }, (_, row) => ({ row, runs: runsOf(row), since: null }));
  for (const r of all) {
    const links = looks.map(() => []);
    for (let a = 0; a < count; a++) for (let b = a + 1; b < count; b++) if (alike(looks[a], looks[b], r.row) >= 0.8) { links[a].push(b); links[b].push(a); }
    // Shots at the end can hide the name, for example white text on a white shirt
    const tail = [count - 1, count - 2, count - 3].find((s, i) => s > 0 && links[s].length > i);
    if (tail === undefined) continue;
    const found = new Set([tail]);
    for (const s of found) for (const next of links[s]) found.add(next);
    r.name = average([...found]);
    const members = [...found].filter((s) => alike(looks[s], r.name, r.row) >= 0.9).sort((a, b) => a - b);
    if (members.length < 2) continue;
    r.name = average(members);
    r.shows = looks.map((look) => alike(look, r.name, r.row));
    // From its first shot on it has to be in nearly every shot
    const steady = (s) => r.shows.slice(s).filter((v) => v >= 0.65).length >= (count - s) * 0.6;
    r.since = r.shows.findIndex((v, s) => s < count - 1 && (v >= 0.9 || (v >= 0.75 && r.shows[s + 1] >= 0.9)) && steady(s));
    if (r.since < 0) r.since = null;
  }
  // Does a shot have some text in this row? Text stands still, a picture moves.
  const ink = (row, s) => {
    const middle = Math.round(list.first + row * list.step);
    let n = 0;
    for (let y = middle - 4; y <= Math.min(H - 1, middle + 4); y++) for (let x = list.left + NUMBER + 1; x < list.left + NUMBER + 15; x++) if (Math.abs(looks[s][y * WIDE + x]) > 0.5) n++;
    return n;
  };
  const staying = all.filter((r) => r.since !== null);
  const starts = new Set(staying.map((r) => r.since).filter((s) => s > 0));

  if (starts.size < 2) {
    // Names that stay but turn darker: the brightest one goes from row to row, one step per clip
    const bright = shots.map((_, s) => all.map(({ row }) => ({ row, much: ink(row, s) })).sort((a, b) => b.much - a.much)[0]);
    const steps = bright.slice(1).map((b, i) => b.row - bright[i].row);
    const way = steps.find(Boolean);
    if (steps.filter(Boolean).length >= 3 && steps.every((s) => !s || s === way) && Math.abs(way) === 1 && bright.every((b) => b.much >= 60)) {
      return {
        answer: steps.map((s) => (s ? -1 : 1)), list, late: [], own: true, titles,
        names: bright.flatMap((b, s) => (s && !steps[s - 1] ? [] : [{ row: b.row, at: shots[s].start }])),
      };
    }

    // The name is only there while its clip plays, or there are no names
    for (let i = 0; i + 1 < count; i++) {
      const inside = all.some(({ runs }) => runs.some((r) => r.from <= i && r.to > i && !(r.from === 0 && r.to === count - 1)));
      const changes = all.some(({ runs }) => runs.some((r) => r.from === i + 1 || r.to === i));
      if (inside && !changes) answer[i] = 1;
    }
    // The row with text in a shot is the one of its clip
    const names = shots.flatMap((shot, s) => {
      const [first, second] = all.map(({ row }) => ({ row, much: ink(row, s) })).sort((a, b) => b.much - a.much);
      return first.much >= 14 && first.much > second.much * 1.6 ? [{ row: first.row, at: shot.start }] : [];
    });
    if (!titles && always[0] > 40 && always[0] > 1.5 * Math.max(...always.slice(1))) titles = 1; // its lower edge
    return { answer, list, late: [], own: true, names, titles };
  }

  // Can the names that must be there be read in this shot?
  const readable = looks.map((_, s) => {
    const there = staying.filter((r) => r.since <= s);
    return there.length === 0 || there.filter((r) => r.shows[s] >= 0.65).length >= there.length * 0.6;
  });
  const usual = staying.map((r) => ink(r.row, count - 1)).sort((a, b) => a - b)[staying.length >> 1];
  answer.fill(1);
  const unsure = (cut) => { if (answer[cut] === 1) answer[cut] = 0; };
  // Does a shot look more like the one after it (above 1) or before it (below 1)?
  const pull = (s) => distance(s - 1, s) / Math.max(0.01, distance(s, s + 1));
  const order = [...starts].sort((a, b) => a - b);
  const empty = all.filter((r) => r.since === null);

  // The second in which a name appears inside its first shot. "sure" is when it clearly was not there before.
  const appears = (r) => {
    const shot = shots[r.since];
    const from = Math.round(shot.start * FPS) + 1;
    const to = Math.min(frames.length, Math.round(shot.end * FPS) - 1);
    const middle = Math.round(list.first + r.row * list.step);
    const seen = [];
    for (let i = from; i + 4 < to; i += 3) {
      const parts = [i, i + 2, i + 4].map((j) => kept.get(j) ?? edges(frames[j], middle - 6, middle + 7));
      const look = new Float32Array(WIDE * H);
      for (let p = (middle - 6) * WIDE; p < (middle + 7) * WIDE; p++) look[p] = (parts[0][p] + parts[1][p] + parts[2][p]) / 3;
      seen.push(alike(look, r.name, r.row));
      const n = seen.length;
      if (n > 1 && seen[n - 1] >= 0.65 && seen[n - 2] >= 0.65) {
        const before = seen.slice(0, n - 2);
        return { at: before.length ? (i - 3) / FPS : shot.start, sure: before.filter((v) => v > 0.45).length <= before.length * 0.2 };
      }
    }
    return { at: shot.start, sure: false };
  };
  const late = [];
  const names = []; // which row gets its name when
  const clear = readable.filter(Boolean).length >= count * 0.7;
  for (const since of [0, ...order]) {
    const shot = shots[since];
    const moments = staying.filter((r) => r.since === since).map((r) => ({ row: r.row, ...appears(r) })).sort((a, b) => a.at - b.at);
    names.push(...moments);
    // The title and names that are there from the first moment on say nothing
    const news = since ? moments : moments.filter((m) => m.at > 0.4);
    if (!news.length) continue;
    // Two names in one shot: there was one more cut in it
    for (const m of news.slice(1)) if (m.sure && m.at - news[0].at > 1) late.push({ shot: since, at: m.at, second: true });
    if (!since) continue;
    const before = order.filter((s) => s < since).pop() ?? 0;
    const delay = news[0].at - shot.start;
    answer[since - 1] = -1;
    if (news.length === 1 && news[0].sure && delay > 0.8 && clear) late.push({ shot: since, at: news[0].at, second: false });
    // One of the names was hidden before: it came at the biggest change
    if (news.length > 1 && since - before > 1) {
      let best = before;
      for (let s = before; s < since - 1; s++) if (distance(s, s + 1) > distance(best, best + 1)) best = s;
      if (best < since - 1) answer[best] = news.some((m) => m.sure && m.at > shot.start) ? 0 : -1;
    }
    // The name came late, so the shot before may be the start of this clip already
    const s = since - 1;
    if (s > before && answer[s] === -1) {
      const slow = delay > 0.6 ? news[0].at - shots[s].start < 2.5 : shots[s].end - shots[s].start < 1;
      if (slow && pull(s) > (delay > 0.6 ? 0.8 : 1.2) && empty.length < 2) { answer[s - 1] = -1; answer[s] = 1; }
    }
  }
  // A row that has text at the end, but it could not be compared: the last clip starts somewhere there
  const lastStart = order[order.length - 1];
  for (const { row } of empty) {
    let s = count;
    while (s - 1 > lastStart && ink(row, s - 1) > usual * 0.5) s--;
    for (; s < count; s++) unsure(s - 1);
  }
  return { answer, list, late, names, titles };
}

/** Writes the number on the list into every clip, as "rank". Clips without a sure one get none. */
export function rankClips(clips, { names = [], rows = 0, titles = 0 } = {}) {
  const count = clips.length;
  if (count < 3 || !names.length) return;
  const of = clips.map(({ start, end }) => [...new Set(names.filter((n) => n.at >= start - 0.35 && n.at < end - 0.3).map((n) => n.row + 1))]);
  for (const list of of) list.splice(0, list.length, ...list.filter((r) => r > titles).map((r) => r - titles));
  rows -= titles;
  // Most videos count down or up without leaving a number out
  let best = null;
  for (const step of [-1, 1]) for (let first = 1; first <= rows + 1; first++) {
    const last = first + step * (count - 1);
    if (last < 1 || last > rows) continue;
    const fits = of.filter((list, i) => list.includes(first + step * i)).length;
    const against = of.filter((list, i) => list.length && !list.includes(first + step * i)).length;
    if (fits >= 3 && !against && fits >= count * 0.5 && !(best?.fits >= fits)) best = { fits, first, step };
  }
  if (best) {
    if (best.first > rows) best.first--; // the names come at the end of their clip, together with the next one
    return void clips.forEach((clip, i) => { clip.rank = best.first + best.step * i; });
  }
  if (of.filter((list) => list.length === 1).length < count * 0.6) return;

  const taken = (r) => of.filter((list) => list.length === 1 && list[0] === r).length;
  clips.forEach((clip, i) => { if (of[i].length === 1 && taken(of[i][0]) === 1) clip.rank = of[i][0]; });
  // Only one clip and one number are left
  const without = clips.filter((c) => !c.rank);
  const free = Array.from({ length: rows }, (_, i) => i + 1).filter((r) => !clips.some((c) => c.rank === r));
  if (without.length === 1 && free.length === 1) [without[0].rank] = free;
}
