// Windows runs this every morning at 6:00. It asks RankFlow for the morning
// message. If RankFlow is closed, it is started in the background just for this.
import { spawn } from "child_process";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "web");
const lines = [];
const note = (text) => lines.push(`${new Date().toLocaleString("en-GB")}  ${text}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(port, lastTry) {
  const res = await fetch(`http://localhost:${port}/api/morning`, { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ action: "send", lastTry }), signal: AbortSignal.timeout(180000) });
  const answer = await res.json();
  note(answer.error || `Sent to ${answer.sent.join(" and ")}`);
  return !answer.error;
}
const isRankFlow = (port) => fetch(`http://localhost:${port}/api/morning`, { headers: { Connection: "close" }, signal: AbortSignal.timeout(8000) }).then(async (r) => r.ok && "on" in (await r.json()), () => false);

let server = null;
try {
  // A PC that just woke up may need a moment to get online
  for (let i = 0; i < 24 && !(await fetch("https://www.googleapis.com/generate_204", { signal: AbortSignal.timeout(5000) }).then(() => true, () => false)); i++) await wait(5000);
  let port = Number(process.env.RANKFLOW_PORT) || 3000;
  if (!(await isRankFlow(port))) {
    port = 3187;
    server = spawn(process.execPath, [path.join(WEB, "node_modules", "next", "dist", "bin", "next"), "start", "-p", port, "-H", "localhost"], { cwd: WEB, stdio: "ignore", windowsHide: true });
    for (let i = 0; i < 120 && !(await isRankFlow(port)); i++) await wait(250);
  }
  if (!(await ask(port).catch((err) => note(err.message)))) { await wait(60000); await ask(port, true); }
} catch (err) {
  note(err.message);
} finally {
  server?.kill();
  mkdirSync(path.join(ROOT, "tools"), { recursive: true });
  writeFileSync(path.join(ROOT, "tools", "morning.log"), lines.join("\n") + "\n");
}
process.exit(0);
