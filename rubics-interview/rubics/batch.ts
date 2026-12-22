import { setTimeout as sleep } from "node:timers/promises";
import { analyze, type Call } from "./pipeline.ts";
import { openCache, cacheKey } from "./cache.ts";
import {
  config,
  predict,
  PermanentError,
  type Config,
  type Result,
} from "./model.ts";

// Serial requests keep local memory use bounded. Commit after each call so
// an interrupted batch can resume without paying for successful calls again.
export async function batch(
  calls: Call[],
  cfg: Config,
  cache: ReturnType<typeof openCache>,
  run = predict,
  delay = 1000,
) {
  let failed = 0,
    completed = 0,
    cached = 0;
  for (const c of calls) {
    const key = cacheKey(c, cfg);
    if (cache.read(key)) {
      cached++;
      continue;
    }
    let result: Result | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await run(c, cfg, fetch, attempt);
        break;
      } catch (error) {
        if (
          error instanceof PermanentError ||
          (error as any)?.cause?.code === "ECONNREFUSED"
        )
          throw error;
        if (attempt === 2) {
          console.error(c.id, "failed after 3 attempts");
          failed++;
        } else await sleep(delay * 2 ** attempt);
      }
    }
    if (result) {
      cache.save(key, result);
      console.log(
        c.id,
        c.type,
        result.topics,
        result.sentiment,
        result.ms + "ms",
      );
      completed++;
    }
  }
  return { completed, cached, failed };
}

if (import.meta.main) {
  const cfg = config();
  if (
    cfg.provider === "openai" &&
    (!process.env.OPENAI_API_KEY || !process.argv.includes("--allow-cloud"))
  )
    throw Error(
      "OpenAI requires OPENAI_API_KEY and --allow-cloud to transmit titles and transcripts.",
    );
  const calls = analyze();
  // Round-robin across call types to avoid a sample dominated by one group.
  const groups = ["Support", "External", "Internal"].map((type) =>
    calls.filter((c) => c.type === type),
  );
  const ordered = calls.flatMap((_, i) =>
    groups.flatMap((g) => g.slice(i, i + 1)),
  );
  const limit = Number(
    process.argv.find((s) => s.startsWith("--limit="))?.slice(8) ??
      calls.length,
  );
  if (!Number.isInteger(limit) || limit < 1)
    throw Error("Expected --limit=positive_integer");
  const cache = openCache();
  try {
    const stats = await batch(ordered.slice(0, limit), cfg, cache);
    console.log(stats);
    if (stats.failed) process.exitCode = 1;
  } finally {
    cache.close();
  }
}
