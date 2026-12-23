import { NextResponse } from "next/server";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * These routes read and write files on this computer, so only pages of RankFlow
 * itself may use them. Returns an error response for everyone else.
 */
export function refuseOthers(request) {
  const host = request.headers.get("host") || "";
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const ok = LOCAL.test(host) && (!origin || origin === `http://${host}`) && (!site || site === "same-origin" || site === "none");
  return ok ? null : NextResponse.json({ error: "Not allowed" }, { status: 403 });
}
