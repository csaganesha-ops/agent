import test from "node:test";
import assert from "node:assert/strict";
import { run, independent, metrics, holdout } from "./sentiment.ts";

const rows = Array.from({ length: 10 }, (_, i) =>
  (["positive", "neutral", "negative"] as const).map((datasetLabel, j) => ({
    meetingId: String(i),
    turn: j + 1,
    type: i < 5 ? "External" : "Support",
    text: ["great improvement", "meeting today", "broken again"][j],
    datasetLabel,
  })),
).flat();

test("negation and mixed evidence", () => {
  assert.equal(independent("not reliable").proposedLabel, "negative");
  assert.equal(independent("no issues").proposedLabel, "positive");
  assert.ok(independent("great but broken").confidence < 0.7);
});
test("stratified meeting split and no held-out labels in either predictor", async () => {
  const ids = holdout(rows);
  assert.equal(ids.size, 2);
  assert.deepEqual(ids, holdout([...rows].reverse()));
  const a = await run(rows);
  const b = await run(
    rows.map((r) =>
      ids.has(r.meetingId) ? { ...r, datasetLabel: "negative" } : r,
    ),
  );
  assert.equal(a.report.trainingTurns, 24);
  assert.equal(a.candidates.length, 6);
  assert.deepEqual(
    a.candidates.map((r) => r.id),
    b.candidates.map((r) => r.id),
  );
  assert.notEqual(
    a.report.supervised.overall.accuracy,
    b.report.supervised.overall.accuracy,
  );
});
test("review gates, corrections, stale IDs and missing references", async () => {
  const data = [
    ...rows,
    { ...rows[0], meetingId: "extra", datasetLabel: null },
  ];
  const a = await run(data);
  assert.equal(a.accepted.length, 0);
  assert.equal(a.report.independent.overall.count, 6);
  assert.equal(a.candidates.length, 7);
  const review = {
    id: a.candidates[0].id,
    status: "accepted" as const,
    reviewer: "test",
    label: "neutral" as const,
  };
  const b = await run(data, false, 0, [
    review,
    { ...review, id: a.candidates[1].id, status: "rejected" },
  ]);
  assert.equal(b.accepted.length, 1);
  assert.equal(b.accepted[0].finalLabel, "neutral");
  assert.equal(b.accepted[0].datasetLabel, "positive");
  await assert.rejects(run(data, false, 0, [review, review]));
  await assert.rejects(run(data, false, 0, [{ ...review, id: "obsolete" }]));
});
test("confusion matrix uses reference rows and excludes missing labels", () => {
  const m = metrics([
    { datasetLabel: "positive", proposedLabel: "negative" },
    { datasetLabel: null, proposedLabel: "negative" },
  ]);
  assert.equal(m.matrix[0][2], 1);
  assert.equal(m.count, 1);
  assert.equal(metrics([]).accuracy, null);
});
test("mocked local embeddings and bounded second opinion", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.ok(!String(init.body).includes("datasetLabel"));
    if (url.endsWith("/embed"))
      return Response.json({ embeddings: body.input.map(() => [1, 0]) });
    calls++;
    return Response.json({ response: '{"label":"neutral"}' });
  });
  const result = await run(rows, true, 1);
  assert.equal(calls, 1);
  assert.equal(result.vectors.length, 6);
  assert.equal(result.accepted.length, 0);
});
