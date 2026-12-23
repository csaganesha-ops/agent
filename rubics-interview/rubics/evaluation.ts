import type { Call } from "./pipeline.ts";
import type { Result, Tone } from "./model.ts";

export type Labels = { topics: string[]; sentiment: Tone };
export type Comparison = {
  call: Call;
  baseline: Labels;
  llm: Result;
  review?: Labels;
};
export type Report = {
  provider: string;
  model: string;
  speakers?: Record<string, { positive: number; quote: string; labels: Record<string,Tone> }>;
  results: Record<string, Result>;
  reviews: Record<string, Labels>;
  inputRate: number | null;
  outputRate: number | null;
};

// Reduce supplied turn labels to a single comparable class. Prefer neutral
// on ties, then positive. Original sentiment charts retain all three shares.
export function baseline(call: Call): Labels {
  const order: Tone[] = ["neutral", "positive", "negative"];
  return {
    topics: call.tags.map((t) => t.name),
    sentiment: order.sort((a, b) => call[b] - call[a])[0],
  };
}
export function overlap(a: string[], b: string[]) {
  return a.filter((t) => b.includes(t)).length / new Set([...a, ...b]).size;
}
export function pairs(calls: Call[], report: Report): Comparison[] {
  return calls.flatMap((call) => {
    const llm = report.results[call.id];
    return llm
      ? [
          {
            call,
            baseline: baseline(call),
            llm,
            review: report.reviews[call.id],
          },
        ]
      : [];
  });
}
export function scores(
  rows: Comparison[],
  source: "llm" | "baseline",
  target: "llm" | "review",
) {
  const valid = rows.filter((r) => r[target]);
  if (!valid.length) return null;
  let exact = 0,
    sentiment = 0,
    similarity = 0;
  for (const r of valid) {
    const prediction = r[source],
      reference = r[target]!;
    const score = overlap(prediction.topics, reference.topics);
    exact += Number(score === 1);
    similarity += score;
    sentiment += Number(prediction.sentiment === reference.sentiment);
  }
  const n = valid.length;
  return {
    n,
    exact: exact / n,
    similarity: similarity / n,
    sentiment: sentiment / n,
  };
}

// Rates are supplied by the operator per million tokens. Missing usage or
// pricing is unknown. Only successful, cached completions are represented.
export function usage(rows: Comparison[], report: Report) {
  let ms = 0,
    input = 0,
    output = 0,
    known = true;
  for (const { llm } of rows) {
    ms += llm.ms;
    if (llm.input === null || llm.output === null) known = false;
    input += llm.input ?? 0;
    output += llm.output ?? 0;
  }
  const cost =
    report.provider === "ollama"
      ? 0
      : known && report.inputRate !== null && report.outputRate !== null
        ? (input * report.inputRate + output * report.outputRate) / 1e6
        : null;
  return { ms: ms / rows.length, tokens: known ? input + output : null, cost };
}

// Pool customer turns, counting each meeting once regardless of employee count.
export function customerMix(calls: Call[], scores: NonNullable<Report["speakers"]>) {
  const counts = { positive: 0, neutral: 0, negative: 0 };
  let total = 0, scored = 0;
  for (const c of calls) {
    const result = scores[c.id];
    if (!result || !c.participation.total) continue;
    scored++;
    for (const i of c.participation.external) {
      counts[result.labels["c" + (i + 1)]]++;
      total++;
    }
  }
  return {counts, total, scored};
}
