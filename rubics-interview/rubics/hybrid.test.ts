import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "./pipeline.ts";
import {
  predict,
  validate,
  payload,
  PermanentError,
  type Prediction,
} from "./model.ts";
import { openCache, cacheKey } from "./cache.ts";
import { batch } from "./batch.ts";
import {
  baseline,
  overlap,
  scores,
  usage,
  pairs,
  type Report,
} from "./evaluation.ts";

// Synthetic predictions stay confined to the test suite and in-memory SQLite.
const calls = analyze();
const call = calls[0];
const cfg = { provider: "ollama", model: "fixture" } as const;
const answer: Prediction = {
  topics: ["Billing"],
  sentiment: "neutral",
  signal: "Question about charge",
  action: "Verify invoice",
  evidenceTurn: 1,
};
const result = {
  ...answer,
  quote: call.turns[0].sentence,
  input: 100,
  output: 50,
  ms: 500,
};
const report: Report = {
  ...cfg,
  results: { [call.id]: result },
  reviews: {},
  inputRate: null,
  outputRate: null,
};

test("input excludes baseline annotations and supplied summaries", () => {
  const body = JSON.parse(payload(call));
  assert.deepEqual(Object.keys(body), ["title", "utterances"]);
  assert.deepEqual(
    body.utterances,
    call.turns.map((t, i) => [i + 1, t.sentence]),
  );
});
test("invalid outputs cannot be saved as predictions", () => {
  for (const patch of [
    { topics: [] },
    { topics: ["Billing", "Billing"] },
    { topics: ["Other", "Billing"] },
    { topics: ["unknown"] },
    { sentiment: "unsure" },
    { evidenceTurn: 0 },
    { evidenceTurn: call.turns.length + 1 },
    { action: "" },
    { quote: "fake" },
  ]) {
    assert.throws(() => validate({ ...answer, ...patch }, call));
  }
});
test("both transports request structured output and resolve actual evidence", async () => {
  for (const provider of ["ollama", "openai"] as const) {
    const cloud = provider === "openai";
    const response = await predict(
      call,
      { ...cfg, provider },
      async (url, options) => {
        assert.equal(String(url).includes("api.openai.com"), cloud);
        const body = JSON.parse(String(options?.body));
        assert.equal(
          (cloud ? body.response_format.json_schema.schema : body.format)
            .additionalProperties,
          false,
        );
        const message = { content: JSON.stringify(answer) };
        return Response.json(
          cloud
            ? {
                choices: [{ message }],
                usage: { prompt_tokens: 20, completion_tokens: 10 },
              }
            : { message, prompt_eval_count: 20, eval_count: 10 },
        );
      },
    );
    assert.equal(response.quote, call.turns[0].sentence);
    assert.equal(response.input, 20);
    assert.equal(response.output, 10);
  }
});
test("batch retries transient errors and skips completed rows on resume", async () => {
  const cache = openCache(":memory:");
  try {
    let n = 0;
    const run = async () => {
      if (!n++) throw Error("transient");
      return result;
    };
    assert.equal((await batch([call], cfg, cache, run, 0)).completed, 1);
    assert.equal((await batch([call], cfg, cache, run, 0)).cached, 1);
    assert.equal(n, 2);
    assert.equal(
      cache.read(cacheKey({ ...call, title: "new" }, cfg)),
      undefined,
    );
    assert.equal(
      cache.read(cacheKey(call, { ...cfg, model: "new" })),
      undefined,
    );
  } finally {
    cache.close();
  }
});
test("permanent errors stop the batch immediately", async () => {
  const cache = openCache(":memory:");
  try {
    let attempts = 0;
    await assert.rejects(
      batch(
        [call],
        cfg,
        cache,
        async () => {
          attempts++;
          throw new PermanentError();
        },
        0,
      ),
    );
    assert.equal(attempts, 1);
  } finally {
    cache.close();
  }
});
test("agreement and accuracy use only calls with both required labels", () => {
  assert.equal(overlap(["a", "b"], ["b", "c"]), 1 / 3);
  assert.equal(
    baseline({ ...call, positive: 0.5, neutral: 0.5, negative: 0 }).sentiment,
    "neutral",
  );
  const rows = pairs(calls, report);
  assert.equal(rows.length, 1);
  assert.equal(scores(rows, "baseline", "review"), null);
  rows[0].review = answer;
  assert.deepEqual(scores(rows, "llm", "review"), {
    n: 1,
    exact: 1,
    similarity: 1,
    sentiment: 1,
  });
  assert.equal(scores(rows, "baseline", "llm")!.n, 1);
});
test("API cost estimates require configured prices and known usage", () => {
  const rows = pairs(calls, report);
  const cloud = { ...report, provider: "openai" };
  assert.deepEqual(usage(rows, report), { ms: 500, tokens: 150, cost: 0 });
  assert.equal(usage(rows, cloud).cost, null);
  assert.equal(
    usage(rows, { ...cloud, inputRate: 1, outputRate: 2 }).cost,
    0.0002,
  );
});

import { speakerTask, scoreSpeaker } from "./speakers.ts";
test("speaker scores depend only on model labels for matched external turns", () => {
  const task = speakerTask(call, cfg);
  const keys = task.schema.required;
  assert.ok(keys.length && keys.length < call.turns.length);
  const labels = Object.fromEntries(keys.map(k => [k, "neutral"]));
  assert.equal(scoreSpeaker(call,labels).positive,0);
  labels[keys[0]] = "positive";
  assert.equal(scoreSpeaker(call,labels).positive,1);
  assert.equal(scoreSpeaker(call,labels).quote,call.turns[call.participation.external[0]].sentence);
  assert.throws(() => scoreSpeaker(call,{}));
  assert.throws(() => scoreSpeaker(call,{...labels,x1:"positive"}));
  assert.throws(() => scoreSpeaker(call,{...labels,[keys[0]]:"unknown"}));
  assert.notEqual(task.key,speakerTask(call,{...cfg,model:"other"}).key);
  assert.equal(task.key,speakerTask({...call,turns:call.turns.map(t=>({...t,sentimentType:"negative"}))},cfg).key);
});

import { customerMix } from "./evaluation.ts";
test("customer mix pools external labels once per call and excludes unscored calls", () => {
  const [a,b,c] = calls.filter(x => x.participation.staff.length > 1 && x.participation.total);
  const score = (x: typeof a, tone: string) => scoreSpeaker(x,
    Object.fromEntries(x.participation.external.map(i => ["c"+(i+1), tone])));
  const mix = customerMix([a,b,c], {[a.id]: score(a,"negative"), [b.id]: score(b,"neutral")});
  assert.equal(mix.scored, 2);
  assert.equal(mix.total, a.participation.total + b.participation.total);
  assert.deepEqual(mix.counts, {positive:0, neutral:b.participation.total, negative:a.participation.total});
  assert.equal(customerMix([a],{}).total,0);
});
