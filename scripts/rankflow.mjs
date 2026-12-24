// Sets up, updates and starts RankFlow. Start-RankFlow.bat and
// Install-RankFlow.bat both run this file.
//   node scripts/rankflow.mjs start    updates and starts it
//   node scripts/rankflow.mjs setup    the same, and puts an icon on the desktop
import { spawn, spawnSync } from "child_process";
import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "fs";
import { connect } from "net";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "web");
const TOOLS = path.join(ROOT, "tools");
const NOTES = path.join(TOOLS, "rankflow.json"); // what was installed and built last
const PORT = Number(process.env.RANKFLOW_PORT) || 3000; // Google sign-in is set up for 3000
const ADDRESS = `http://localhost:${PORT}`;
const DAY = 20 * 60 * 60 * 1000;

const say = (text) => console.log(`  ${text}`);
class Stopped extends Error {}
const stop = (text) => { console.log(`\n  ${text}\n`); throw new Stopped(); };
process.on("uncaughtException", (err) => { if (!(err instanceof Stopped)) console.error(err); process.exitCode = 1; });
const readNotes = () => { try { return JSON.parse(readFileSync(NOTES, "utf8")); } catch { return {}; } };
const notes = readNotes();
const note = (change) => { mkdirSync(TOOLS, { recursive: true }); writeFileSync(NOTES, JSON.stringify(Object.assign(notes, readNotes(), change), null, 2)); };
const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** Runs a program. Returns what it wrote, or null if it failed. "explain" shows why it failed. */
function run(program, args, { cwd = ROOT, show = false, explain = false, seconds = 600 } = {}) {
  const done = spawnSync(program, args, { cwd, encoding: "utf8", windowsHide: true, timeout: seconds * 1000, stdio: show ? "inherit" : ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  if (explain && done.status !== 0) console.error(`\n${`${done.stdout || ""}\n${done.stderr || ""}\n${done.error?.message || ""}`.trim().split("\n").slice(-25).join("\n")}\n`);
  return done.status === 0 ? (done.stdout ?? "").trim() || true : null;
}
// npm comes with Node.js, next to node.exe
const npmFile = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
const npm = (args) => (existsSync(npmFile) ? run(process.execPath, [npmFile, ...args], { cwd: WEB, show: true }) : run("cmd", ["/c", "npm", ...args], { cwd: WEB, show: true }));

// ── New versions of RankFlow ──

/** Gets the newest version. Returns the version from before, if it changed. */
function getUpdate() {
  if (!existsSync(path.join(ROOT, ".git")) || !run("git", ["rev-parse", "@{u}"])) return null;
  if (run("git", ["status", "--porcelain", "--untracked-files=no"]) !== true) return null; // somebody works on the files here
  say("Looking for a new version");
  if (!run("git", ["fetch", "--quiet"], { seconds: 15 })) return null; // no internet: start what is here
  const before = run("git", ["rev-parse", "HEAD"]);
  const newest = run("git", ["rev-parse", "@{u}"]);
  if (before === newest || newest === notes.badVersion) return null;
  return run("git", ["merge", "--ff-only", "--quiet", "@{u}"]) ? before : null;
}

// ── What RankFlow needs ──

function settings() {
  const file = path.join(WEB, ".env.local");
  if (existsSync(file)) return;
  // The extension already holds the same public address and key
  const text = readFileSync(path.join(ROOT, "extension", "background.js"), "utf8");
  const url = text.match(/https:\/\/[\w-]+\.supabase\.co/)?.[0];
  const key = text.match(/["'](eyJ[\w-]+\.[\w-]+\.[\w-]+|sb_publishable_[\w-]+)["']/)?.[1];
  if (!url || !key) stop("The database address is missing in extension/background.js.");
  writeFileSync(file, `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${key}\n`);
}

function packages() {
  const wanted = hash(readFileSync(path.join(WEB, "package-lock.json")));
  if (notes.packages === wanted && existsSync(path.join(WEB, "node_modules"))) return true;
  say("Installing parts, this takes a minute");
  if (!npm(["ci", "--no-audit", "--no-fund", "--loglevel=error"])) return false;
  note({ packages: wanted });
  return true;
}

// Changes when any file of the website changes
function websiteVersion() {
  const files = [];
  const look = (folder) => readdirSync(folder, { withFileTypes: true }).forEach((f) => (f.isDirectory() ? look(path.join(folder, f.name)) : files.push(path.join(folder, f.name))));
  for (const folder of ["src", "public"]) if (existsSync(path.join(WEB, folder))) look(path.join(WEB, folder));
  for (const name of ["package-lock.json", "next.config.mjs", "postcss.config.mjs", ".env.local"]) files.push(path.join(WEB, name));
  return hash(files.filter(existsSync).map((f) => path.relative(WEB, f) + hash(readFileSync(f))).sort().join());
}

function website() {
  const wanted = websiteVersion();
  if (notes.website === wanted && existsSync(path.join(WEB, ".next", "BUILD_ID"))) return true;
  say("Building RankFlow, this takes a moment");
  note({ website: null });
  if (!run(process.execPath, [path.join(WEB, "node_modules", "next", "dist", "bin", "next"), "build"], { cwd: WEB, explain: true })) return false;
  note({ website: wanted });
  return true;
}

// yt-dlp has to stay new, because the video sites change all the time.
// RankFlow has its own copy, so other programs keep theirs.
function ytDlp() {
  const folder = path.join(TOOLS, "yt-dlp");
  const python = path.join(folder, "Scripts", "python.exe");
  const works = () => existsSync(python) && run(python, ["-c", "import yt_dlp"], { seconds: 60 });
  const install = (seconds) => run(python, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--upgrade", "yt-dlp[default]"], { seconds, explain: true });
  if (existsSync(python) && Date.now() - (notes.ytDlpChecked || 0) < DAY) return;
  if (existsSync(python)) {
    say("Updating the video downloader");
    note({ ytDlpChecked: Date.now() });
    install(90);
    if (works()) return;
  }
  // Newest yt-dlp versions need Python 3.11 or newer
  const isNew = ["-c", "import sys; sys.exit(sys.version_info < (3, 11))"];
  const base = [["py", "-3.13"], ["py", "-3.14"], ["py", "-3.12"], ["py", "-3.11"], ["python"], ["py", "-3"]].find(([p, ...a]) => run(p, [...a, ...isNew], { seconds: 20 }));
  if (!base) { say("Python 3.11 or newer was not found, so the downloader of this PC is used."); return; }
  say("Setting up the video downloader");
  rmSync(folder, { recursive: true, force: true });
  const [program, ...args] = base;
  if (run(program, [...args, "-m", "venv", folder]) && install(300) && works()) note({ ytDlpChecked: Date.now() });
  else {
    rmSync(folder, { recursive: true, force: true }); // RankFlow uses the one of this PC then
    say("The video downloader could not be set up now. RankFlow tries again next time.");
  }
}

function prepare() {
  settings();
  ytDlp();
  return packages() && website();
}

/** Runs this file again, so that after an update the new one does the work. */
const again = (what) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), what], { stdio: "inherit", env: { ...process.env, RANKFLOW_UPDATED: "1" } }).status === 0;

/** Returns true if a new version came in and everything is ready. */
function update() {
  const before = process.env.RANKFLOW_UPDATED ? null : getUpdate();
  if (!before) return false;
  if (again("prepare")) { say("Updated to the newest version."); return true; }
  // The new version does not work here: go back to the one that did
  say("The new version has a problem. Going back to the one before.");
  note({ badVersion: run("git", ["rev-parse", "HEAD"]) });
  return !!run("git", ["reset", "--keep", "--quiet", before]) && again("prepare");
}

// ── Start ──

// Two clicks on the icon must not prepare everything twice at the same time
const LOCK = path.join(TOOLS, "starting");
const isAlive = (id) => { try { process.kill(id, 0); return true; } catch { return false; } };
function lock() {
  mkdirSync(TOOLS, { recursive: true });
  const other = existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs < 20 * 60 * 1000 ? Number(readFileSync(LOCK, "utf8")) : 0;
  if (other && other !== process.pid && other !== process.ppid && isAlive(other)) return false;
  writeFileSync(LOCK, String(process.pid));
  process.on("exit", unlock);
  return true;
}
const unlock = () => { try { if (Number(readFileSync(LOCK, "utf8")) === process.pid) rmSync(LOCK); } catch { /* already gone */ } };

const answers = (page) => fetch(ADDRESS + page, { headers: { Connection: "close" }, signal: AbortSignal.timeout(20000) }).then((r) => r.text(), () => null);
// Windows lets two programs share a port in some cases, so look before starting
const isTaken = (host) => new Promise((resolve) => {
  const line = connect({ port: PORT, host, timeout: 1500 });
  const end = (taken) => () => { line.destroy(); resolve(taken); };
  line.on("connect", end(true)).on("error", end(false)).on("timeout", end(false));
});
const openBrowser = () => { if (!process.env.RANKFLOW_QUIET) spawn("cmd", ["/c", "start", "", ADDRESS], { windowsHide: true }); };

async function start(what) {
  if ((await Promise.all(["127.0.0.1", "::1"].map(isTaken))).includes(true)) {
    if ((await answers("/api/store?names=plan"))?.startsWith('{"')) { say("RankFlow is already open."); openBrowser(); return true; }
    stop(`Another program uses ${ADDRESS}. If that is the old RankFlow, close its\n  black window (or press Ctrl+C in it) and start this one again.`);
  }
  if (!lock()) { say("RankFlow is already starting in another window."); return false; }
  if (update()) { again(what); return false; } // the new version did the rest
  if (!prepare()) stop("RankFlow could not be prepared. Check your internet connection and start it again.");
  const server = spawn(process.execPath, [path.join(WEB, "node_modules", "next", "dist", "bin", "next"), "start", "-p", PORT, "-H", "localhost"], { cwd: WEB, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...(process.stdout.isTTY && { RANKFLOW_COLOUR: "1" }) } });
  // Through a pipe, because marking text in the window would otherwise pause the whole website
  server.stdout.pipe(process.stdout);
  server.stderr.pipe(process.stderr);
  server.on("exit", (code) => stop(`RankFlow stopped${code ? ` (${code})` : ""}.`));
  for (let i = 0; i < 120 && !(await answers("/")); i++) await new Promise((r) => setTimeout(r, 250));
  unlock();
  say(`RankFlow is open at ${ADDRESS}`);
  say("Keep this window open. Close it to stop RankFlow.");
  say("Below you see everything RankFlow does. Errors are red.\n");
  openBrowser();
  return true;
}

function desktopIcon() {
  const quote = (text) => `'${text.replace(/'/g, "''")}'`;
  const made = run("powershell", ["-NoProfile", "-Command", `
    $desktop = ${process.env.RANKFLOW_DESKTOP ? quote(process.env.RANKFLOW_DESKTOP) : "[Environment]::GetFolderPath('Desktop')"}
    $icon = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop 'RankFlow.lnk'))
    $icon.TargetPath = ${quote(path.join(ROOT, "Start-RankFlow.bat"))}
    $icon.WorkingDirectory = ${quote(ROOT)}
    $icon.IconLocation = ${quote(path.join(ROOT, "scripts", "rankflow.ico"))}
    $icon.Save()`]);
  say(made ? "There is a RankFlow icon on your desktop now." : "No desktop icon could be made. Use Start-RankFlow.bat in the RankFlow folder.");
}

const what = process.argv[2] || "start";
if (what === "prepare") process.exit(prepare() ? 0 : 1);
if (!process.env.RANKFLOW_UPDATED) console.log("\n  RankFlow\n");
if ((await start(what)) && what === "setup") {
  desktopIcon();
  console.log(`
  One last step, only once, for the save buttons:
    1. Open chrome://extensions in Chrome
    2. Turn on Developer mode, at the top right, and leave it on
    3. Click Load unpacked and choose this folder:
       ${path.join(ROOT, "extension")}
    4. Load the RankFlow page again. The buttons connect by themselves
`);
}
