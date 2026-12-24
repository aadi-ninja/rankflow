// Lets plain Node read the source files the way Next.js does, and gives the tests a data
// folder of their own. Used by "npm test".
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

registerHooks({
  resolve(name, context, next) {
    if (name === "next/server") return next("next/server.js", context);
    if (name.startsWith("@/")) name = pathToFileURL(path.join(SRC, name.slice(2))).href;
    else if (/^\.\.?\//.test(name) && context.parentURL?.startsWith(pathToFileURL(SRC).href)) name = new URL(name, context.parentURL).href;
    if (name.startsWith("file:") && !path.extname(name) && existsSync(fileURLToPath(`${name}.js`))) name += ".js";
    return next(name, context);
  },
});

process.env.RANKFLOW_DATA = mkdtempSync(path.join(tmpdir(), "rankflow-test-"));
process.on("exit", () => rmSync(process.env.RANKFLOW_DATA, { recursive: true, force: true }));
