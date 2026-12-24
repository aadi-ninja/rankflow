// Every download gets a folder of its own in the temp folder of Windows
import { mkdtemp, readdir, rm, stat } from "fs/promises";
import { tmpdir } from "os";
import path from "path";

const DAY = 864e5;

export const makeFolder = () => mkdtemp(path.join(tmpdir(), "rankflow-"));
export const removeFolder = (folder) => rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});

/** Folders that stayed because RankFlow was closed in the middle of a download */
export async function removeOldFolders() {
  for (const name of (await readdir(tmpdir())).filter((n) => /^rankflow-\w{6}$/.test(n))) {
    const folder = path.join(tmpdir(), name);
    const { mtimeMs } = await stat(folder).catch(() => ({}));
    if (Date.now() - mtimeMs > DAY) await removeFolder(folder);
  }
}
