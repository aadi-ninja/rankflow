import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { refuseOthers } from "@/lib/server/local";

const FOLDER = path.join(/* turbopackIgnore: true */ process.cwd(), "..", "extension");

/** GET { folder, version }  where the Chrome extension is on this computer, and its newest version */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { version } = JSON.parse(await readFile(path.join(FOLDER, "manifest.json"), "utf8"));
  return NextResponse.json({ folder: path.normalize(FOLDER), version });
}
