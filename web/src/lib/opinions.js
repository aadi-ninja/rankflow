// Reads what viewers write under a ranking video: which clip a comment is about,
// and what they felt. Works on plain text, without any paid service.

const NOUN = "(?:one|1|clip|video|vid|guy|dude|man|girl|woman|lady|boy|kid|person|part|scene|sound|cat|dog|bird|baby|car)s?\\b";
const VERB = "(?:was|is|are|were|got|had|has|be like|looks?|sounds?|just|did|would|made|really|literally|actually|though|tho|kinda|fits|won|sounded|for sure)\\b";
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const PLACES = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const some = (words) => Object.keys(words).join("|");
const number = (text) => NUMBERS[text] || Number(text);
const place = (text) => PLACES[text] || parseInt(text, 10);

// "number 3", "#3", "no. 3", "number three", and more numbers behind it: "number 5 and 4"
const RANK = new RegExp(`(?:\\b(?:number|numbers|numero|num|nr|no|rank|top)\\b\\s*[.:#]?\\s*|\\bno(?=\\d)|\\bnumber(?=\\d)|#\\s*)(\\d{1,2}|${some(NUMBERS)})(?![\\d/%:]|\\.\\d|\\w)((?:\\s*(?:,|&|and|n)\\s*#?\\d{1,2}(?![\\d/%:\\w]))*)(?!\\s*(?:fan|channel|comment|song|cares|knows|asked|in the world|person|people)\\b)`, "g");
const LEVEL = /\b(?:level|lvl|lv)s?\s*[.:#]?\s*(\d{1,2})(?![\d/%:])/g;
// "3 was so cute", "the 2 one"
const BARE = new RegExp(`(?:^|[\\n.!?,;]\\s*|\\b(?:the|and|but|bro|for|on|in|at|like|love|luv|why)\\s+)(\\d{1,2}|two|three|four|five|six|seven|eight)(?:\\s+(?:one\\b|${VERB})|\\s*(?=:\\s|[-–]\\s))`, "g");
const PLACED = new RegExp(`\\b(\\d{1,2}(?:st|nd|rd|th)|${some(PLACES)})\\s+place\\b`, "g");
const LAST = new RegExp(`\\blast\\s+(?:${NOUN}|${VERB})|\\bthe last\\s*(?:[.!?,:;)\\n]|$)|\\bat the (?:very )?(?:last|end)\\b|\\b(?:final|ending) (?:one|clip|scene|part)\\b|\\b(?:the|this|that|of)\\s+(?:very\\s+)?last\\s+(?:\\w+\\s+)?${NOUN}|\\b(?:last|akh?ri|aakh?ri)\\s+wal[aie]\\b|\\b(?:la|el|lo)\\s+[uú]ltim[oa]\\b`);
const FIRST = new RegExp(`\\b(?:first|1st)\\s+(?:${NOUN}|${VERB})|\\bthe (?:first|1st)\\s*(?:[.!?,:;)\\n]|$)|\\b(?:first|1st|pehl[aie]|pahl[aie])\\s+wal[aie]\\b|\\b(?:la|el|lo)\\s+primer[oa]?\\b`);
const NTH = new RegExp(`\\b(\\d{1,2}(?:nd|rd|th)|${some(PLACES).replace("first|", "")})\\b(?!\\s+(?:place|time|comment|grade|day|week|month|year|view|like|reply|of|\\w+ comment)s?\\b)`, "g");
const TIME = /(?<![\d:])(\d{1,2}):([0-5]\d)(?![\d:])/g;

const FEELINGS = [
  ["cute", /\bcut(?:e|ie|est)+\b|\badorable|\baw+w?\b|\bsweet(?:est)?\b|\bprecious\b|🥰|😍|🥹|😻|\blind[oa]\b|\bkawaii\b/],
  ["funny", /\bfunn|\bhilarious|\blaugh|\blol+\b|\blma?f?ao+|\brofl\b|\bha(?:ha)+|\bja(?:ja)+|\bon the (?:floor|ground)\b|\bgot me\b|\bdying\b|\bkilled me\b|😂|🤣|😹|😆/],
  ["spot on", /\baccurate|\brealistic|\bnailed|\bperfect|\bspot on\b|\bsounds? (?:just |exactly |actually |the most )?(?:like )?(?:a )?real\b/],
  ["best", /\bfav|\bbest\b|\bwinner\b|\bwins?\b|\blov(?:e|ed)\b|\bluv\b|\bgoat(?:ed)?\b|\bdeserves\b|\bpeak\b|\bliked\b|\bi like\b|❤|♥|🏆|💯|💖|💕/],
  ["wow", /\binsane|\bcraz|\bamazing|\bawesome|\bco+l\b|\bsatisfying|\bbeautiful|\bwow+\b|\bomg\b|\bfire\b|\bepic\b|\bincredible|\bmind ?blow|\bimpressive|\bsmooth|\bclean\b|🔥|😮|😱|🤯|😲|😳|🤩/],
  ["scary", /\bscar(?:y|ed|ier|iest)\b|\bcreepy|\bterrify|\bnightmare|😨|😰/],
];
const BAD = /\bcringe|\bworst\b|\bbad\b|\bboring|\bannoying|\btrash\b|\bhate[ds]?\b|\bdisgusting|\bgross\b|\bugly|\bembarrass|\bstupid|\bfake\b|\bterrible|\bawful|\bnot (?:funny|cute|good|that good)\b|👎|🤮|🤢/;
const NOT_BAD = /\b(?:not|isn.?t|wasn.?t|ain.?t|never)\b.{0,14}\bbad\b|\bbad ?ass\b|\bso bad\b.{0,12}(?:😂|🤣)/;
export const FEELING_NAMES = { cute: "Cute", funny: "Funny", "spot on": "Spot on", best: "Loved", wow: "Wow", scary: "Scary" };

// "cuteeee" is "cute"
const plain = (text) => text.toLowerCase().replace(/[’`´]/g, "'").replace(/([a-z])\1{2,}/g, "$1");

const COMMON = new Set(("the a an and or but if so of to in on at for from with by as is are was were be been am do does did done has have had having will would can could should may might must not no yes yeah yep nah it its this that these those there here he she they them his her him their we us our you your i me my mine who whom what when where why how which than then too very just only even also still again ever never always all any both each few more most other some such own same out up down over under off into about after before between through during while because until against "
  + "one ones first second third fourth fifth sixth seventh eighth last number num level lvl clip clips video videos vid short shorts part scene ranking ranked rank ranks list comment comments guy guys dude bro bruh man men girl boy people person thing things everyone someone anyone nobody everybody "
  + "like likes liked love loved loves luv hate best worst better good bad great nice cute cutest cutie adorable funny funniest hilarious crazy insane amazing awesome cool perfect real really actually literally honestly realistic accurate sus cringe fire peak goat favorite favourite fav winner win wins scary weird satisfying beautiful fake "
  + "get got gets getting go goes going gone went come came comes make makes made making say says said saying tell see seen saw look looks looked looking know knows knew think thinks thought want wants need needs let lets give gives gave take takes took put use used try tried feel feels felt start started end ended keep hear heard watch watched watching laugh laughed laughing laughs lol lmao lmfao omg wtf xd haha pov tho though imo ngl fr idk tbh rn "
  + "im ive id ill dont didnt doesnt isnt wasnt cant couldnt wont wouldnt arent aint thats whats hes shes theyre youre were gonna wanna gotta cause cuz bcz bc plz please pls thank thanks hey hello hi oh ah aww wow way well now today time times day days year years minute second seconds old new big little much many lot lots kind sort bit back away around right left every else ur u r n y s t m d re ve ll oml okay ok dead die dying died probably maybe exactly pretty else without part sorry sure god damn hell gay zesty shit fuck fucking ass "
  + "different two three four five six seven eight nine ten babe "
  + "que de la el los las un una es en y por con para como muy mas pero yo tu lo se me mi si no le ke ka ki hai ho ye wo kya bhai aur se mein sound sounds sounded sounding roar roars rawr noise music song voice end ending final world life word words whole reason fact way face side moment moments camera water").split(" "));
const single = (w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

// Different words for the same thing
const SAME = {
  cat: "cats kitten kittens kitty kitties kittie kiten kity 😻 🐱 🐈", dog: "dogs doggy doggo doggie puppy puppies pup 🐶 🐕",
  bird: "birds birdie parrot parrots parot parrat cockatiel 🦜 🐦", baby: "babies infant toddler 👶", mom: "moms mother mothers mum mama momma mommy",
  dad: "dads father daddy", grandpa: "grandfather granddad gramps gramp grampa oldman", grandma: "grandmother granny",
  fart: "farts farted farting fartin", girlfriend: "gf", boyfriend: "bf", plane: "planes airplane aeroplane", bike: "bikes bicycle",
  motorcycle: "motorcycles motorbike motorbikes",
};
const GROUP = new Map(Object.entries(SAME).flatMap(([name, list]) => [name, ...list.split(" ")].map((w) => [w, name])));

/** The things a text is about. "main" are those that stand behind "the" or before "one", or are in the list above. */
function thingsIn(text) {
  const all = new Set(), main = new Set();
  const list = text.replace(/'/g, "").replace(/\bold (?:man|guy|dude)\b/g, "oldman").match(/\p{L}{2,}|[😻🐱🐈🐶🐕🦜🐦👶]/gu) || [];
  list.forEach((w, i) => {
    const word = GROUP.get(w) || single(w);
    if (!GROUP.has(w) && (w.length < 3 || COMMON.has(w) || COMMON.has(word))) return;
    all.add(word);
    if (GROUP.has(w) || THE.has(list[i - 1]) || THE.has(list[i - 2]) || list[i + 1] === "one") main.add(word);
  });
  return { all: [...all], main: [...main] };
}
const THE = new Set(["the", "that", "da"]);

/** What one comment says, before it is known which clips the video has. Done once per comment. */
export function readComment(raw) {
  const text = plain(raw);
  const ranks = new Set(), levels = new Set(), places = new Set(), times = [];
  for (const [, first, more] of text.matchAll(RANK)) {
    ranks.add(number(first));
    for (const n of more.match(/\d+/g) || []) ranks.add(Number(n));
  }
  for (const [, n] of text.matchAll(BARE)) ranks.add(number(n));
  for (const [, n] of text.matchAll(PLACED)) ranks.add(place(n));
  for (const [, n] of text.matchAll(LEVEL)) levels.add(Number(n));
  for (const [, m, s] of text.matchAll(TIME)) times.push(m * 60 + Number(s));
  for (const [, n] of text.matchAll(NTH)) places.add(place(n));
  const { all, main } = thingsIn(text);
  const bad = BAD.test(text) && !NOT_BAD.test(text);
  return {
    ranks: [...ranks], levels: [...levels], places: [...places], times,
    first: FIRST.test(text), last: LAST.test(text),
    words: all, main, feelings: FEELINGS.filter(([, r]) => r.test(text)).map(([name]) => name), bad,
  };
}

// How likely it is that a word stands at least "hits" times out of "all" with one clip by accident
function chance(all, hits, share) {
  let sum = 0, ways = 1;
  for (let k = 0; k <= all; k++) {
    if (k >= hits) sum += ways * share ** k * (1 - share) ** (all - k);
    ways = (ways * (all - k)) / (k + 1);
  }
  return sum;
}

const MANY = 3; // a comment that names more clips than this is about the whole video

/**
 * Finds out which clips of one video the comments are about.
 * "comments" are [{ text, likes, says }], "clips" are [{ start, end, rank }].
 * "known" says which clip a word means, { fart: 1 }.
 * Returns one list of clip numbers for every comment, and the words nobody knows the clip of.
 */
export function assign(comments, clips, { title = "", known = {}, howMany = comments.length } = {}) {
  const count = clips.length;
  const byRank = new Map(clips.map((c, i) => [c.rank, i]));
  byRank.delete(undefined);
  // On many lists the names are "Level 1", "Level 2" ... in the order they are shown
  let withLevel = 0, withRank = 0;
  for (let i = 0; i < howMany; i++) { const { says } = comments[i]; if (says.levels.length) withLevel++; if (says.ranks.length) withRank++; }
  const levels = withLevel >= 3 && withLevel >= withRank * 0.2;

  const about = new Array(howMany);
  const unsure = []; // "the third one" can be number 3, or the third that is shown
  const add = (set, i) => { if (i !== undefined && i >= 0 && i < count) set.add(i); };
  for (let i = 0; i < howMany; i++) {
    const { says } = comments[i];
    const set = new Set();
    for (const n of says.ranks) add(set, byRank.get(n));
    for (const at of says.times) add(set, clips.findIndex((c) => at >= Math.floor(c.start) && at < c.end));
    if (levels) for (const n of says.levels) add(set, n - 1);
    if (!set.size && says.last) add(set, count - 1);
    if (!set.size && says.first) add(set, 0);
    if (!set.size && says.places.length) {
      for (const n of says.places) if (byRank.get(n) === n - 1) add(set, n - 1);
      if (!set.size) unsure.push(i);
    }
    about[i] = set.size > MANY ? [] : [...set];
  }

  // Words that viewers nearly only use together with one clip, like "kitten". They
  // also tell the clip in comments without a number.
  const named = new Array(count).fill(0);
  const uses = new Map(); // word -> how often with each clip
  const often = new Map(); // word -> in how many comments it is what the comment is about
  let total = 0;
  for (let i = 0; i < howMany; i++) {
    for (const w of comments[i].says.main) often.set(w, (often.get(w) || 0) + 1);
    if (about[i].length !== 1) continue;
    named[about[i][0]]++;
    total++;
    for (const w of comments[i].says.words) {
      if (!uses.has(w)) uses.set(w, new Array(count).fill(0));
      uses.get(w)[about[i][0]]++;
    }
  }
  const means = new Map();
  const topic = new Set(thingsIn(plain(title)).all);
  for (const [word, list] of uses) {
    const sum = list.reduce((a, b) => a + b, 0);
    const most = Math.max(...list);
    const clip = list.indexOf(most);
    if (topic.has(word) || most < sum * 0.8) continue;
    if ((most >= 2 && often.get(word) >= 4) || (most >= 3 && chance(sum, most, named[clip] / total) < 0.03)) means.set(word, clip);
  }
  for (const [word, clip] of Object.entries(known)) if (clip >= 0 && clip < count) means.set(word, clip); else means.delete(word);
  for (let i = 0; i < howMany; i++) {
    if (about[i].length) continue;
    const set = new Set(comments[i].says.words.map((w) => means.get(w)).filter((c) => c !== undefined));
    if (set.size === 1) about[i] = [...set];
  }
  const open = [...often].filter(([w, n]) => n >= Math.max(4, howMany * 0.008) && !means.has(w) && !(w in known) && !topic.has(w))
    .sort((a, b) => b[1] - a[1]).slice(0, 4).map(([word, times]) => ({ word, times }));
  return { about, means, open, unsure: unsure.filter((i) => !about[i].length).length };
}

/**
 * What viewers said about every clip card. "videos" are [{ key, title, cuts, comments }], where a
 * cut is { start, end, rank, card, ids } and "card" is the id of the card it is on. "names" are
 * the words the user gave a clip: { key: { fart: id } }.
 */
export function judge(videos, names = {}) {
  const once = videos.map((v) => {
    const mine = Object.entries(names[v.key] || {});
    const known = Object.fromEntries(mine.map(([word, id]) => [word, v.cuts.findIndex((c) => c.ids.includes(id))]));
    return { ...v, known, ...remembered(v, known) };
  });
  // Two videos show the same clip: what a word means in one, it means in the other
  const cards = new Map(); // word -> cards
  for (const v of once) for (const [word, clip] of v.means) cards.set(word, new Set([...(cards.get(word) || []), v.cuts[clip].card]));
  const result = new Map();
  const open = [];
  let found = 0;
  for (const v of once) {
    const more = {};
    for (const { word } of v.open) {
      const clips = v.cuts.map((c, i) => (cards.get(word)?.has(c.card) ? i : -1)).filter((i) => i >= 0);
      if (clips.length === 1) more[word] = clips[0];
    }
    const { about, open: left } = Object.keys(more).length ? remembered(v, { ...v.known, ...more }) : v;
    for (const topic of left) open.push({ key: v.key, ...topic });
    about.forEach((list, i) => {
      if (!list.length) return;
      found++;
      const c = v.comments[i];
      for (const card of new Set(list.map((n) => v.cuts[n].card))) {
        if (!result.has(card)) result.set(card, { card, comments: [], good: 0, bad: 0, feelings: {} });
        const r = result.get(card);
        r.comments.push(c);
        if (list.length === 1 && !c.says.bad && c.text.length > 12 && c.likes > (r.best?.likes ?? -1)) r.best = c;
        // A like means that one more viewer thinks the same
        if (c.says.bad) r.bad += 1 + c.likes; else r.good += 1 + c.likes;
        for (const f of c.says.feelings) r.feelings[f] = (r.feelings[f] || 0) + 1;
      }
    });
  }
  const list = [...result.values()].sort((a, b) => b.good - a.good);
  for (const r of list) {
    r.comments.sort((a, b) => b.likes - a.likes || b.text.length - a.text.length);
    r.feelings = Object.entries(r.feelings).sort((a, b) => b[1] - a[1]).map(([name]) => name);
    r.best ??= r.comments[0];
  }
  return { clips: list, open: open.sort((a, b) => b.times - a.times), found };
}

// While comments come in, only the videos with something new are looked at again
const memory = new Map();
function remembered(v, known) {
  const name = `${v.key} ${Object.keys(known).length}`;
  const same = JSON.stringify([v.comments.length, v.version, known, v.title, v.cuts.map((c) => [c.start, c.end, c.rank])]);
  const old = memory.get(name);
  if (old?.same === same && old.comments === v.comments) return old.answer;
  const answer = assign(v.comments, v.cuts, { title: v.title, known });
  if (memory.size > 40) memory.delete(memory.keys().next().value);
  memory.set(name, { same, comments: v.comments, answer });
  return answer;
}
