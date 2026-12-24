// Small lists that stay on this computer: channels, plans, saved searches.
import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";
import { log } from "./log";

export const DATA = process.env.RANKFLOW_DATA || path.join(/* turbopackIgnore: true */ process.cwd(), "data");

const fileOf = (name) => path.join(DATA, `${name}.json`);

/** Windows says no for a moment while something else has the file open, like a virus scanner. */
export async function patiently(work) {
  for (let left = 40; ; left--) {
    try {
      return await work();
    } catch (err) {
      if (!left || !["EPERM", "EBUSY", "EACCES"].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 25));
    }
  }
}

const turns = (globalThis.rankflowTurns ??= new Map());

/** Work on the same thing is done one after the other. */
export function inTurn(name, work) {
  const next = (turns.get(name) || Promise.resolve()).catch(() => {}).then(work);
  turns.set(name, next);
  return next;
}

/** A list is never read while it is being saved. */
export const readStore = (name, fallback = null) => inTurn(name, async () => {
  const text = await patiently(() => readFile(fileOf(name), "utf8")).catch((err) => { if (err.code === "ENOENT") return "null"; throw err; });
  try {
    return JSON.parse(text) ?? fallback;
  } catch {
    log("Saved", `The list "${name}" is damaged, so it starts empty. The damaged file is now ${name}.broken.json in ${DATA}`, "bad");
    await patiently(() => rename(fileOf(name), fileOf(`${name}.broken`)));
    return fallback;
  }
});

/** Written to a second file first, so a crash or a power cut cannot leave half a file behind. */
export async function writeSafely(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.new`, text, { flush: true });
  await patiently(() => rename(`${file}.new`, file));
}

export const writeStore = (name, value) => inTurn(name, () => writeSafely(fileOf(name), JSON.stringify(value)));
