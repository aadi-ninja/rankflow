// What a clip tells: its numbers, its name, and texts that could stand on its label.
// "known" is what the site told about it, see server/details.js. Works without a browser.
import { formatViews } from "./numbers";

// ── Numbers ──

// The extension saves one number with every clip. These sites only show likes.
const SAVED = { Instagram: "likes", Reddit: "likes" };

// Older versions of the extension guessed the views of a TikTok from its likes
const GUESSED_UNTIL = "2026-12-26";

/**
 * { views, likes, comments, shares, guessed }. What nobody knows is null. Likes stay as they were
 * saved, so a clip does not change its place when its download brings a newer number.
 */
export function numbersOf({ view_count, platform, created_at }, known) {
  const saved = { [SAVED[platform] || "views"]: view_count || null };
  return {
    views: known?.views ?? saved.views ?? null,
    likes: saved.likes ?? known?.likes ?? null,
    comments: known?.comments ?? null,
    shares: known?.shares ?? null,
    guessed: known?.views == null && platform === "TikTok" && created_at < GUESSED_UNTIL,
  };
}

/** "16%": how many of those who saw it liked it. "" if one of the two is not known. */
export function likedBy({ views, likes, guessed }) {
  if (!views || likes == null || guessed || likes > views) return "";
  const percent = (100 * likes) / views;
  return percent < 1 ? "under 1%" : `${percent < 9.95 ? percent.toFixed(1).replace(".0", "") : Math.round(percent)}%`;
}

const likesName = (platform) => (platform === "Reddit" ? "upvotes" : "likes");

/** ["3.9M views", "641K likes", "5.6K comments", "1.2K shares"], without those that nobody knows */
export function numberTexts(clip, known) {
  const n = numbersOf(clip, known);
  return [["views", "views"], ["likes", likesName(clip.platform)], ["comments", "comments"], ["shares", "shares"]]
    .filter(([kind]) => n[kind]).map(([kind, name]) => `${kind === "views" && n.guessed ? "about " : ""}${formatViews(n[kind])} ${n[kind] === 1 ? name.slice(0, -1) : name}`);
}

export const ORDERS = [{ value: "likes", label: "Most liked" }, { value: "views", label: "Most viewed" }, { value: "saved", label: "Order saved" }];

/** The clips in this order. Where the number is not known the clip goes to the end, sorted by its other number. */
export function inOrder(clips, by, knownOf) {
  if (by === "saved") return clips;
  const other = by === "views" ? "likes" : "views";
  const numbers = new Map(clips.map((c) => [c, numbersOf(c, knownOf(c))]));
  const more = (a, b, kind) => (numbers.get(b)[kind] ?? -1) - (numbers.get(a)[kind] ?? -1);
  return [...clips].sort((a, b) => more(a, b, by) || more(a, b, other));
}

/** clip_01_funny_dogs_3.9M_views.mp4: its place, the topic, and the number the clips are sorted by. */
export function fileName(topic, index, clip, known, by) {
  const name = (topic || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").trim().replace(/\s+/g, "_").slice(0, 40) || "clip";
  const n = numbersOf(clip, known);
  const kind = (by === "likes" ? ["likes", "views"] : ["views", "likes"]).find((k) => n[k]);
  const count = kind ? `_${formatViews(n[kind])}_${kind === "likes" ? likesName(clip.platform) : kind}` : "";
  return `clip_${String(index + 1).padStart(2, "0")}_${name}${count}.mp4`;
}

// ── Texts ──

const letters = (text) => text.match(/\p{L}/gu)?.length || 0;

function cut(text, most) {
  if (text.length <= most) return text;
  const words = text.slice(0, most);
  return `${words.slice(0, words.lastIndexOf(" ") > most / 2 ? words.lastIndexOf(" ") : most).replace(/[\s,;:.-]+$/, "")}…`;
}

// "Credit: @name", "Follow for more" and the like say nothing about the clip
const AROUND = /(?:^|[\s(|·•-])(?:(?:all )?(?:credits?|cr|creds|courtesy|via|repost(?:ed)?(?: from)?|source|video by|vid by|by|from|ib|dc|tag|follow|dm)\b(?: (?:to|of|goes to|for|us|me|the|owner|credit|removal|more|daily|content|videos?|and))*)[^\p{L}\p{N}]*$/iu;

/** The clip's own words, without hashtags, names and links. "" if nothing is left. */
export function ownText(text, most = 80) {
  const plain = (text || "").replace(/^Reply to @[\w.]+/i, "").replace(/(?:https?:\/\/|www\.)\S+/gi, " ").replace(/[#＃][^\s#＃]*/g, " ").replace(/(^|[^\w.])@[\w.]+/g, "$1 ").replace(/[([][^\p{L}\p{N})\]]*[)\]]/gu, " ");
  for (const line of plain.split(/[\r\n]+/)) {
    let words = line.replace(/\s+/g, " ").trim();
    for (let before; before !== words;) { before = words; words = words.replace(AROUND, "").replace(/^[\s,;:.|·•-]+|[\s,;:|·•-]+$/g, "").replace(/^(["“”'‘])([^"“”]*)["“”'’]$/, "$2"); }
    if (letters(words) < 2) continue;
    const sentence = words.length > most ? words.match(/^.{12,}?[.!?…](?=\s)/)?.[0] || words : words;
    return cut(sentence, most);
  }
  return "";
}

// Titles that the extension wrote itself, or took from the page instead of the video
const NO_TITLE = /^(?:Post|TikTok) by \S+$|^\w+ video$|TikTok Search$|\) \| TikTok$| on TikTok(?: \| TikTok)?$|^TikTok - |^Untitled TikTok$/;

/** What to call a clip on the page: { text, own }. "own" means that these are the words of the clip. */
export function nameOf({ title: saved, platform, video_url }, known) {
  const title = saved || "";
  // The extension puts "· name" behind the text of a post on Instagram
  const words = ownText(known?.text) || (NO_TITLE.test(title) ? "" : ownText(title.replace(/ · [\w.]+$| \| TikTok$/, "")));
  if (words) return { text: words, own: true };
  const by = known?.by || title.match(/^(?:Post|TikTok) by @?([\w.-]+)$/)?.[1] || video_url.match(/@([\w.-]+)/)?.[1];
  return { text: by ? `By ${/^@| /.test(by) ? by : `@${by}`}` : `${platform} clip`, own: false };
}

const LONGEST_LABEL = 48;
// About something else than the clip, about one of many clips in it, or only for one person
const NOT_A_LABEL = /^(?:the|that) \w+ (?:one|clip|part)\b|\bthank(?:s| you)\b|^(?:first|second|third|1st|2nd|early|late|fyp|same|yes+|no+|ok(?:ay)?|wow|cute|nice|lol+|lmf?ao+|omg|real|fr|this|me|bro|ikr|w|l)[\s.!?]*$|\b(?:song|sound name|part ?(?:2|two)|pt\.? ?2|follow (?:me|back|for)|sub to|check (?:my|out)|my (?:page|bio|profile)|link in|who(?:'s| is)? (?:here|watching)|here (?:before|from)|notif|algorithm|views|likes?|comments? section|replies|pinned?|repost|creator|username|gift(?:ed)?|sticker)\b/i;
// Common words of languages that also use our letters
const FOREIGN = /[ñãõçğışßøåæœżźłęąćśěřůőű¿¡]|(?:^|\s)(?:que|como|pero|por|para|una|los|las|está|esta|del|muy|yo|mi|jaja\w*|yang|aku|gak|nya|itu|kok|ada|não|nao|você|voce|uma|isso|und|ich|nicht|das|ist|der|est|les|pas|mais|avec|je|bir|ne|bu|için|ve|ako|ang|ng|sa|ba|hai|ka|ki|ko|kya|bhai|nhi|wo)(?=\s|[!?.,]|$)/i;

const tidyComment = (raw) => raw.replace(/\[[a-z]+\]/gi, " ").replace(/@[\w.]+/g, " ").replace(/\s+/g, " ").trim();
const inEnglish = (text) => (text.match(/[a-z]/gi)?.length || 0) === letters(text) && !FOREIGN.test(text);

/** The most liked comments that could stand on a label: [{ text, likes }] */
export function labelComments(comments, { most = 5, fewestLikes = 10 } = {}) {
  const found = new Map();
  for (const { text: raw, likes } of comments) {
    if (likes < fewestLikes) continue;
    const text = tidyComment(raw);
    if (letters(text) < 3 || text.length > LONGEST_LABEL || !inEnglish(text) || NOT_A_LABEL.test(text)) continue;
    const key = text.toLowerCase().replace(/[^a-z]/g, "");
    if ((found.get(key)?.likes || 0) < likes) found.set(key, { text, likes });
  }
  return [...found.values()].sort((a, b) => b.likes - a.likes).slice(0, most);
}

const LONGEST_STORY = 150;
const WHO = /\b(?:he|she|his|her|him|they|their|them|bro|dude|homie|the (?:\w+ )?(?:dog|cat|bird|goat|horse|cow|animal|guy|man|woman|lady|girl|boy|kid|baby|dad|mom|friend|one)|it(?:'s)?)\b/i;
const WHAT_HAPPENS = /\b(?:when|after|before|then|until|at the (?:end|start|beginning)|thought|turned|reali[sz]\w*|still|almost|started|suddenly|instead|while|just did|tried|forgot|scared|way (?:he|she|they|it))\b|\b\d:\d\d\b/i;
const TO_SOMEBODY = /^(?:i|i'?m|i'?ve|i'?d|my|me|we|you|your|sorry|please|forgive|did (?:you|anyone)|anyone|who else|love)\b/i;

/** Comments that tell what happens in the clip, for texts that build its story: [{ text, likes }]. "without" are already used. */
export function storyComments(comments, { most = 4, fewestLikes = 5, without = [] } = {}) {
  const used = new Set(without.map((c) => c.text));
  const found = [];
  for (const { text: raw, likes } of comments) {
    if (likes < fewestLikes || (raw.match(/\n/g)?.length || 0) > 1) continue;
    const text = tidyComment(raw);
    if (used.has(text) || text.length > LONGEST_STORY || text.split(" ").length < 5 || !inEnglish(text) || NOT_A_LABEL.test(text)) continue;
    const plain = text.replace(/[’`]/g, "'");
    if (!WHO.test(plain) && !WHAT_HAPPENS.test(plain)) continue;
    used.add(text);
    // A comment that tells more is worth as much as one with ten times the likes
    found.push({ text, likes, worth: Math.log10(likes + 1) + (WHO.test(plain) ? 0.8 : 0) + (WHAT_HAPPENS.test(plain) ? 1 : 0) - (TO_SOMEBODY.test(plain) ? 1.5 : 0) });
  }
  return found.sort((a, b) => b.worth - a.worth).slice(0, most).map(({ text, likes }) => ({ text, likes }));
}
