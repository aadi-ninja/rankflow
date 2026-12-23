// Small lists that stay on this computer: channels, plans, saved searches.
import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";

export const DATA = process.env.RANKFLOW_DATA || path.join(/* turbopackIgnore: true */ process.cwd(), "data");

export async function readStore(name, fallback = null) {
  try {
    return JSON.parse(await readFile(path.join(DATA, `${name}.json`), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

const writes = (globalThis.rankflowWrites ??= new Map());

// Written to a second file first, so a crash cannot leave half a list behind
export function writeStore(name, value) {
  const next = (writes.get(name) || Promise.resolve()).catch(() => {}).then(async () => {
    await mkdir(DATA, { recursive: true });
    const file = path.join(DATA, `${name}.json`);
    await writeFile(`${file}.new`, JSON.stringify(value));
    await rename(`${file}.new`, file);
  });
  writes.set(name, next);
  return next;
}
