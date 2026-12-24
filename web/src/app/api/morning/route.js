import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";
import { newKey, phone, sendMorning, status, turnOff, turnOn } from "@/lib/server/morning";

const isKey = (key) => typeof key === "string" && /^[\w-]{20,80}$/.test(key);
const DO = {
  on: ({ key }) => { if (!isKey(key)) throw new Error("Add your YouTube key first."); return turnOn(key); },
  off: () => turnOff(),
  key: ({ key }) => { if (isKey(key)) return newKey(key); },
  phone: ({ on }) => phone(!!on),
  send: ({ key, lastTry }) => sendMorning(isKey(key) ? key : null, { tellFailure: !!lastTry }), // now, as a test or because it is 6:00
};

/** GET  is it on, and what was sent last.   POST { action, ... }  changes it or sends it now. */
export async function GET(request) {
  return refuseOthers(request) || NextResponse.json(await status());
}

export async function POST(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const body = await request.json().catch(() => ({}));
  if (!Object.hasOwn(DO, body.action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  try {
    const result = await DO[body.action](body);
    return NextResponse.json({ ...(await status()), sent: result?.sent });
  } catch (err) {
    return NextResponse.json({ ...(await status()), error: err.message }, { status: 500 });
  }
}
