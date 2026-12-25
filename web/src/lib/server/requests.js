// One line for every request, like Next.js shows it while developing
import { subscribe } from "diagnostics_channel";
import { log } from "./log";

// These come all the time, or have a line of their own. They show up when something is wrong.
const OFTEN = /^\/(_next\/|favicon|\.well-known\/)|^\/api\/(log|store$|download$|thumbnail|details$|strip|clip-finder\/(picture|video|lens))|[?&](progress|keys)=/;

export function watchRequests() {
  if (globalThis.rankflowWatching) return;
  globalThis.rankflowWatching = true;
  const open = new WeakMap();
  subscribe("http.server.request.start", ({ request }) => open.set(request, { at: Date.now(), url: request.url }));
  subscribe("http.server.response.finish", ({ request, response }) => {
    const { at, url } = open.get(request) || {};
    const status = response.statusCode;
    if (!url || (status < 400 && OFTEN.test(url))) return;
    log("Website", `${request.method} ${url} ${status} in ${Date.now() - at}ms`, status >= 500 ? "bad" : status >= 400 ? "warn" : "quiet");
  });
}
