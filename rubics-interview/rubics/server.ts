import { speakerTask, scoreSpeaker } from "./speakers.ts";
import { openCache, cacheKey } from "./cache.ts";
import { config, vocabulary, tones } from "./model.ts";
import type { Labels } from "./evaluation.ts";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { analyze, rules } from "./pipeline.ts";

// Read the application files relative to this module at startup.
const read = (file: string) =>
  readFileSync(new URL(file, import.meta.url), "utf8");

const calls = analyze();
const cfg = config();
const cache = openCache();
const keys = calls.map((c) => [c.id, cacheKey(c, cfg)]);
const speakerKeys = calls.filter(c => c.participation.total && c.participation.staff.length)
  .map(c => ({call: c, key: speakerTask(c, cfg).key}));
function speakerResults() {
  const results: Record<string, ReturnType<typeof scoreSpeaker>> = {};
  for (const {call, key} of speakerKeys) {
    const value = cache.readSpeaker(key);
    if (value) results[call.id] = scoreSpeaker(call, value);
  }
  return results;
}
function rate(name: string) {
  const value = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(value) && value >= 0
    ? value
    : null;
}
// Optional independent annotations are used only for evaluation.
function reviews(): Record<string, Labels> {
  const file = new URL("./reviews.json", import.meta.url);
  if (!existsSync(file)) return {};
  const labels = JSON.parse(readFileSync(file, "utf8"));
  for (const [id, r] of Object.entries(labels) as [string, Labels][]) {
    if (
      !calls.some((c) => c.id === id) ||
      !Array.isArray(r?.topics) ||
      !r.topics.length ||
      new Set(r.topics).size !== r.topics.length ||
      r.topics.some((t) => !vocabulary.includes(t)) ||
      (r.topics.includes("Other") && r.topics.length > 1) ||
      !tones.includes(r.sentiment)
    )
      throw Error("Invalid review for " + id);
  }
  return labels;
}
const annotations = reviews();
// Read cached predictions on demand so a running batch becomes visible on refresh.
function comparison() {
  return JSON.stringify({
    ...cfg,
    speakers: speakerResults(),
    results: Object.fromEntries(keys.map(([id, key]) => [id, cache.read(key)])),
    reviews: annotations,
    inputRate: rate("INPUT_USD_PER_MILLION"),
    outputRate: rate("OUTPUT_USD_PER_MILLION"),
  });
}
// Build the report once and serve only the paths listed here.
// The browser needs plain JavaScript, so strip the client’s TypeScript annotations.
const routes = new Map([
  ["/", ["text/html", read("index.html")]],
  ["/style.css", ["text/css", read("style.css")]],
  [
    "/evaluation.ts",
    ["text/javascript", stripTypeScriptTypes(read("evaluation.ts"))],
  ],
  ["/app.js", ["text/javascript", stripTypeScriptTypes(read("app.ts"))]],
  [
    "/api/report",
    [
      "application/json",
      JSON.stringify({
        calls,
        rules: rules.map(([name, re]) => [name, re.source]),
      }),
    ],
  ],
]);
const port = Number(process.env.PORT || 3000);

// The report includes full transcripts. Keep this local server bound to loopback.
createServer((req, res) => {
  const route =
    req.url === "/api/comparison"
      ? ["application/json", comparison()]
      : routes.get(req.url || "");
  if (!route) {
    res.writeHead(404).end();
    return;
  }
  res
    .writeHead(200, {
      "Content-Type": route[0] + "; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'",
    })
    .end(route[1]);
}).listen(port, "127.0.0.1", () =>
  console.log("Call Analytics running at http://127.0.0.1:" + port),
);
