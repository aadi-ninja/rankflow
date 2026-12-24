"use client";

// Talks to /api/backup, which keeps copies of the library on this computer.
import { own } from "./own";

async function ask(path, options) {
  const res = await own(`/api/backup${path}`, options);
  if (!res.ok) throw new Error("The copy of your library on this PC did not work. The black window says why.");
  return res.json();
}

/** The last whole copy: { day, topics, clips }, or null */
export const lastCopy = (user) => ask(`?user=${user}`);
/** Every topic of the last 30 days, and with each clip the last day it was there */
export const readCopies = (user) => ask(`?user=${user}&all=1`);
export const addToCopy = (user, topics, whole = false) => ask("", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user, whole, topics }) });
