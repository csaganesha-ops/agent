import test from "node:test";
import assert from "node:assert/strict";
import { analyze, mean } from "./pipeline.ts";

// These regression checks use the original assignment dataset.
const calls = analyze();

test("sample coverage and call type inference", () => {
  assert.equal(calls.length, 100);
  assert.equal(calls.flatMap((c) => c.turns).length, 4313);

  assert.deepEqual(
    ["Support", "External", "Internal"].map(
      (t) => calls.filter((c) => c.type === t).length,
    ),
    [27, 43, 30],
  );
  for (const c of calls) {
    assert.ok(c.tags.length);
    // Sentiment shares should sum to one within floating-point tolerance.
    assert.ok(Math.abs(c.positive + c.neutral + c.negative - 1) < 1e-10);
  }
});

test("monthly call weighted negative share", () => {
  // Compare tenths of a percentage point to match the dashboard precision.
  assert.deepEqual(
    ["02", "03", "04"].map((m) =>
      Math.round(1000 * mean(calls.filter((c) => c.date.slice(5, 7) === m))),
    ),
    [93, 286, 118],
  );
});

test("outage cohort", () => {
  // Use the outage title filter independently of the broader reliability tag.
  const outageCalls = calls.filter(
    (c) =>
      c.date.startsWith("2026-03") &&
      /outage|pipeline failure|loss of threat|dashboard down/i.test(c.title),
  );
  assert.equal(outageCalls.length, 11);
  assert.equal(Math.round(mean(outageCalls) * 1000), 472);
});
