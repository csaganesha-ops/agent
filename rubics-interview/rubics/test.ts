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

test("speaker widget counts external turns and unique attendance", () => {
  const customer = calls.map(c => c.participation).filter(p => p.total && p.staff.length);
  assert.equal(customer.length, 70);
  for (const p of customer) assert.equal(p.staff.length, new Set(p.staff).size);
  function stats(name: string) {
    const rows = customer.filter(p => p.staff.includes(name));
    return [rows.length, rows.reduce((n,p) => n+p.positive,0), rows.reduce((n,p) => n+p.total,0)];
  }
  assert.deepEqual(stats("Maria Santos"), [12,54,257]);
  assert.deepEqual(stats("Kevin O'Brien"), [11,121,236]);
  assert.deepEqual(stats("Mike Romano"), [2,30,38]);
});
