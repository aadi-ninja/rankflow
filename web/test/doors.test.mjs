// RankFlow's routes read and write files on this computer, so every one of them has to
// refuse other websites and other computers. New routes are checked by themselves.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "app", "api");
const routes = readdirSync(API, { recursive: true }).filter((f) => path.basename(f) === "route.js");

const STRANGERS = {
  "a script on another website": { host: "localhost:3000", origin: "https://evil.example", "sec-fetch-site": "cross-site" },
  "a picture or a link on another website": { host: "localhost:3000", "sec-fetch-site": "cross-site" },
  "another program on this computer that shows a website": { host: "localhost:3000", origin: "http://localhost:5000", "sec-fetch-site": "same-site" },
  "a website that pretends to be this computer": { host: "evil.example:3000", origin: "http://evil.example:3000", "sec-fetch-site": "same-origin" },
  "another computer": { host: "192.168.1.7:3000" },
};

for (const file of routes) {
  const name = `/api/${path.dirname(file).replaceAll("\\", "/")}`;
  const route = await import(pathToFileURL(path.join(API, file)).href);
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((m) => route[m])) {
    test(`${method} ${name} refuses strangers`, async () => {
      for (const [who, headers] of Object.entries(STRANGERS)) {
        const body = method === "GET" || method === "DELETE" ? undefined : "{}";
        const answer = await route[method](new Request(`http://localhost:3000${name}`, { method, headers, body }), { params: Promise.resolve({}) });
        assert.equal(answer.status, 403, who);
      }
    });
  }
}

test("there are routes to check", () => assert.ok(routes.length >= 9, String(routes.length)));
