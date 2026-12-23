import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  instruction,
  schema,
  payload,
  type Result,
  type Config,
} from "./model.ts";
import type { Call } from "./pipeline.ts";

// Changes to model, source text, instructions or output contract invalidate a result.
export function cacheKey(c: Call, cfg: Config) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        cfg.provider,
        cfg.model,
        instruction,
        schema,
        c.id,
        payload(c),
      ]),
    )
    .digest("hex");
}
export function openCache(
  path = fileURLToPath(new URL("./rubics.sqlite", import.meta.url)),
) {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS results (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  const get = db.prepare("SELECT value FROM results WHERE key=?");
  const put = db.prepare("INSERT OR REPLACE INTO results VALUES (?,?)");
  return {
    readSpeaker(key: string): unknown {
      const row = get.get(key);
      return row && JSON.parse(String(row.value));
    },
    saveSpeaker(key: string, labels: Record<string,string>) {
      put.run(key, JSON.stringify(labels));
    },
    read(key: string): Result | undefined {
      const row = get.get(key);
      return row ? JSON.parse(String(row.value)) : undefined;
    },
    save(key: string, value: Result) {
      put.run(key, JSON.stringify(value));
    },
    close() {
      db.close();
    },
  };
}
