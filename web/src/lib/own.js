"use client";

// Asks RankFlow on this computer, and notices when its black window was closed while the
// page stays open.
import { makeShared } from "./shared";

const state = makeShared({ closed: false, unsaved: false });
export const useOwn = state.use;
export const setUnsaved = (unsaved) => { if (state.get().unsaved !== unsaved) state.set({ unsaved }); };

const LOOK_EVERY = 2000;

async function lookAgain() {
  if (await fetch("/api/store?names=").then(() => true, () => false)) state.set({ closed: false });
  else setTimeout(lookAgain, LOOK_EVERY);
}

/** Like fetch. When nobody answers, the page says so until RankFlow is back. */
export async function own(path, options) {
  try {
    return await fetch(path, options);
  } catch (err) {
    if (options?.signal?.aborted) throw err;
    if (!state.get().closed) {
      state.set({ closed: true });
      setTimeout(lookAgain, LOOK_EVERY);
    }
    throw new Error("RankFlow is closed. Start it again, then try once more.");
  }
}
