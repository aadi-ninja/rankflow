"use client";

import { useSyncExternalStore } from "react";

/** A small piece of memory that several pages share. */
export function makeShared(empty) {
  let state = empty;
  const listeners = new Set();
  const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
  return {
    get: () => state,
    set: (change) => { state = { ...state, ...change }; listeners.forEach((l) => l()); },
    use: () => useSyncExternalStore(subscribe, () => state, () => empty),
  };
}
