// Turns titles into topics, so "Ranking The FUNNIEST Cats #shorts" and
// "Top 5 funny cat moments" count as the same one.

const RANKING = /\b(ranking|rankings|ranked|rank|top \d+|part \d+|pt \d+|shorts?|viral|fyp|vs|versus)\b/g;

// Words that do not say what a video is about
const FILLER = new Set(("a an the of in on at to for from with and or is are was were be been this that these those my your his her their our its it i you he she they we what why when how who which will would can could do does did not no " +
  "most best worst funniest funny funnier hilarious cute cutest cool coolest crazy craziest insane scariest scary satisfying impressive greatest biggest smallest strongest fastest smartest amazing epic wild weirdest weird craziest perfect " +
  "ever world time times internet moment moments video videos clip clips caught camera compilation people guy guys things thing got get gets just all every one ones wait end like again").split(" "));

const clean = (title) => String(title || "").toLowerCase().replace(/#\S+/g, " ").replace(/[’']/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(RANKING, " ").replace(/\s+/g, " ").trim();

const single = (word) => word.replace(/ies$/, "y").replace(/(ss|us|is)$/, "$1").replace(/([^su])s$/, "$1");

const known = new Map(); // the pages compare the same titles again and again

/** The words that say what it is about: ["cat"] */
export function topicWords(title) {
  if (!known.has(title)) {
    if (known.size > 10000) known.clear();
    known.set(title, Object.freeze([...new Set(clean(title).split(" ").filter((w) => w.length > 1 && !FILLER.has(w)).map(single))]));
  }
  return known.get(title);
}

/** A readable topic: "Funniest cats" */
export function topicName(title) {
  const words = clean(title).split(" ").filter(Boolean);
  while (words.length && /^(the|a|an|of|my|your)$/.test(words[0])) words.shift();
  const name = words.slice(0, 7).join(" ");
  return name ? name[0].toUpperCase() + name.slice(1) : String(title || "").trim();
}

export function sameTopic(a, b) {
  const x = Array.isArray(a) ? a : topicWords(a);
  const y = Array.isArray(b) ? b : topicWords(b);
  if (!x.length || !y.length) return false;
  const shared = x.filter((w) => y.includes(w)).length;
  // Half of all words, or two words and all of the shorter one
  return shared / (x.length + y.length - shared) >= 0.5 || (shared >= 2 && shared === Math.min(x.length, y.length));
}
