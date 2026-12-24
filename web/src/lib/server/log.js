// What RankFlow is doing, line by line in the black window. Errors are red.
const COLOURS = { good: 32, bad: 31, warn: 33, quiet: 90 };
const paint = (code, text) => (process.env.RANKFLOW_COLOUR || process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text);

// One line each, without colour codes from outside and without anybody's key
const clean = (text) => String(text ?? "")
  .replace(/\x1b\[[\d;]*m/g, "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ")
  .replace(/AIza[\w-]+|([?&](?:key|code)=)[^&\s]+/g, "$1(hidden)").trim();

/** kind: good, bad, warn or quiet */
export function log(area, text, kind) {
  const line = clean(text);
  const short = line.length > 700 ? `${line.slice(0, 700)}...` : line;
  console.log(`${paint(90, new Date().toLocaleTimeString("en-GB"))}  ${clean(area).slice(0, 12).padEnd(12)} ${kind ? paint(COLOURS[kind], short) : short}`);
}

/** Seconds since then, for people */
export const since = (start) => `${((Date.now() - start) / 1000).toFixed(1)}s`;
