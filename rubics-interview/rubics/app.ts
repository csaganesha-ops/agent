import {
  baseline,
  pairs,
  overlap,
  scores,
  usage,
  type Labels,
  type Report,
} from "./evaluation.ts";
let report: Report | undefined;
import type { Call } from "./pipeline.ts";
const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;

// Fetch one report so all filters and searches can run locally.
const { calls, rules }: { calls: Call[]; rules: string[][] } = await (
  await fetch("/api/report")
).json();

// Escape dataset text before inserting it into HTML text nodes.
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const pct = (n: number) => (100 * n).toFixed(1) + "%";
const tones = ["positive", "neutral", "negative"] as const;

// Average per-call shares so a long meeting has the same weight as a short one.
const avg = (a: Call[], tone: (typeof tones)[number] = "negative") =>
  a.reduce((s, c) => s + c[tone], 0) / a.length;
const types = ["Support", "External", "Internal"];
const months = [...new Set(calls.map((c) => c.date.slice(0, 7)))].sort();
const label = (m: string) =>
  new Date(m + "-01T00:00Z").toLocaleString("en", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const topics = [...new Set(calls.flatMap((c) => c.tags.map((t) => t.name)))];

// The March comparison uses a narrower title search than the reliability topic.
const incident = (c: Call) =>
  /outage|pipeline failure|loss of threat|dashboard down/i.test(c.title);
const special = "Outage titles";

// Build the filter options from the full report so they stay available after filtering.
const month = el<HTMLSelectElement>("#month"),
  kind = el<HTMLSelectElement>("#kind"),
  topic = el<HTMLSelectElement>("#topic"),
  sort = el<HTMLSelectElement>("#sort"),
  search = el<HTMLInputElement>("input");
months.forEach((m) => month.add(new Option(label(m), m)));
types.forEach((t) => kind.add(new Option(t)));
[special, ...topics].forEach((t) => topic.add(new Option(t)));
const has = (c: Call, t: string) =>
  t === special ? incident(c) : c.tags.some((tag) => tag.name === t);

// The charts and explorer share this selection. Free-text search only narrows the explorer.
let selected: Call[] = [];
function render() {
  selected = calls.filter(
    (c) =>
      (!month.value || c.date.startsWith(month.value)) &&
      (!kind.value || kind.value === c.type) &&
      (!topic.value || has(c, topic.value)),
  );
  const a = selected;
  renderSpeakers(selected);

  // Count each topic independently because one call may cover several topics.
  const groups = topics
    .map((t) => ({ t, n: a.filter((c) => has(c, t)).length }))
    .filter((g) => g.n)
    .sort((x, y) => y.n - x.n);
  const bar = (rows: Call[]) =>
    '<div class="bar">' +
    tones
      .map(
        (t) =>
          '<span class="' +
          t +
          '" style="width:' +
          avg(rows, t) * 100 +
          '%"></span>',
      )
      .join("") +
    "</div>";
  const split = (name: string, rows: Call[]) =>
    rows.length
      ? '<div class="split"><b>' +
        name +
        " · " +
        rows.length +
        "</b>" +
        bar(rows) +
        '<div class="numbers">' +
        tones.map((t) => "<span>" + pct(avg(rows, t)) + "</span>").join("") +
        "</div></div>"
      : "";

  // The written finding describes the original March sample. Hide it for filtered views.
  const march = calls.filter((c) => c.date.startsWith("2026-03"));
  el("#charts").innerHTML = !a.length
    ? "<section>No matching calls. Clear filters to start again.</section>"
    : '<div class="metrics">' +
      ["Calls", "Positive", "Neutral", "Negative"]
        .map(
          (name, i) =>
            "<section><small>" +
            name +
            "</small><strong>" +
            (i ? pct(avg(a, tones[i - 1])) : a.length) +
            "</strong></section>",
        )
        .join("") +
      "</div>" +
      (a.length === calls.length && march.length === 36
        ? '<aside><small>KEY FINDING &nbsp; / &nbsp; MARCH 2026</small><h2>Negative sentiment peaked in March</h2>Negative turns averaged 28.6% per call, up from 9.3% in February and back to 11.8% in April. The 11 March calls with outage-related titles averaged 47.2% versus 20.4% for the other 25. Review those calls before attributing the spike to support quality.<br><button id="focus">Explore outage calls →</button></aside>'
        : "") +
      '<div class="grid"><section><h2>Sentiment by call type</h2><p>Average share of turns per call</p><div class="legend">● Positive　 <span>● Neutral</span>　 <em>● Negative</em></div>' +
      types
        .map((t) =>
          split(
            t,
            a.filter((c) => c.type === t),
          ),
        )
        .join("") +
      "</section><section><h2>Negative sentiment over time</h2><p>Mean negative share · all selected call types</p>" +
      months
        .map((m) => {
          const rows = a.filter((c) => c.date.startsWith(m));
          return rows.length
            ? '<div class="trend">' +
                label(m) +
                " · " +
                rows.length +
                " calls<b>" +
                pct(avg(rows)) +
                '</b><div class="bar"><span class="negative" style="width:' +
                100 * avg(rows) +
                '%"></span></div></div>'
            : "";
        })
        .join("") +
      '</section></div><section><h2>Topics</h2><p>Calls can cover several topics. Select a topic to see examples.</p><div class="topics">' +
      groups
        .map(
          ({ t, n }) =>
            '<button data-topic="' +
            topics.indexOf(t) +
            '">' +
            esc(t) +
            "<b>" +
            n +
            '</b><div class="bar"><span style="width:' +
            (100 * n) / a.length +
            '%"></span></div></button>',
        )
        .join("") +
      "</div></section>";

  // Rendering replaces the chart buttons, so attach handlers to the new elements.
  document.querySelectorAll<HTMLButtonElement>("[data-topic]").forEach(
    (btn) =>
      (btn.onclick = () => {
        topic.value = topics[Number(btn.dataset.topic)];
        render();
        el("#calls").scrollIntoView();
      }),
  );
  const focus = document.querySelector<HTMLButtonElement>("#focus");
  if (focus)
    focus.onclick = () => {
      month.value = "2026-03";
      topic.value = special;
      search.value = "";
      render();
      el("#calls").scrollIntoView();
    };
  list();
  compare();
}

// Filter into a new array before sorting to preserve the original call order and IDs.
function list() {
  const q = search.value.trim().toLowerCase();
  const rows = selected.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      c.turns.some((t) => t.sentence.toLowerCase().includes(q)),
  );
  if (sort.selectedIndex)
    rows.sort((a, b) =>
      sort.selectedIndex === 1
        ? b.negative - a.negative
        : b.positive - a.positive,
    );
  el("#rows").innerHTML =
    "<p>" +
    rows.length +
    " results · percentages show negative turns</p>" +
    rows
      .map(
        (c) =>
          '<button class="row" data-id="' +
          calls.indexOf(c) +
          '"><span>' +
          c.date +
          " · " +
          c.type +
          "</span><div>" +
          esc(c.title) +
          "<small>" +
          esc(c.tags.map((t) => t.name).join(" · ")) +
          "</small></div><em>" +
          pct(c.negative) +
          " ›</em></button>",
      )
      .join("");
}
const dialog = el<HTMLDialogElement>("dialog");
function show(html: string) {
  el("article").innerHTML = html;
  dialog.showModal();
  dialog.scrollTop = 0;
}

// Delegate clicks to the container because search rebuilds the rows.
// Each button stores the index in the full report, even when the list is sorted.
el("#rows").onclick = (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>("[data-id]");
  if (!btn) return;
  openCall(calls[Number(btn.dataset.id)]);
};
function openCall(c: Call) {
  show(
    "<small>" +
      c.date +
      " · " +
      c.type +
      " · " +
      esc(c.id) +
      "</small><h2>" +
      esc(c.title) +
      "</h2>" +
      esc(c.summary) +
      insight(c) +
      "<h3>Baseline topic evidence</h3>" +
      c.tags.map((t) => esc(t.name + " — " + t.reason)).join("<br>") +
      "<h3>Transcript</h3>" +
      tones.map((t) => t + " " + pct(c[t])).join(" · ") +
      c.turns
        .map(
          (t) =>
            "<p><b>" +
            esc(t.speaker_name) +
            " · " +
            Math.floor(t.time / 60) +
            ":" +
            String(Math.floor(t.time % 60)).padStart(2, "0") +
            " · " +
            t.sentimentType +
            "</b><br>" +
            esc(t.sentence) +
            "</p>",
        )
        .join(""),
  );
}

// Show the same keyword patterns that the server used to classify calls.
el("#method").onclick = () =>
  show(
    "<h2>How to read this report</h2>Support Case titles take priority. Remaining meetings with only aegiscloud.com addresses are internal. Other calls are external, including escalations.<p>Each call carries equal weight. We average the fraction of turns with each supplied label across calls. All speakers count. These labels are unverified and cannot establish customer satisfaction or causation. Months use UTC start dates.</p><h3>Topic rules</h3>We chose transparent rules because product names recur in this small sample. A title match qualifies, or the summary and at least three distinct turns must match the same rule. Synonyms can be missed and incidental mentions can count. Outage titles use a separate title-only filter matching outage, pipeline failure, loss of threat or dashboard down." +
      rules
        .map(
          ([name, re]) =>
            "<p><b>" +
            esc(name) +
            "</b><br>" +
            esc(re.replaceAll("\\b", "").replaceAll("|", ", ")) +
            "</p>",
        )
        .join(""),
  );

// Only changes to the shared filters require redrawing the charts.
for (const s of [month, kind, topic]) s.onchange = render;
sort.onchange = search.oninput = list;
el("#reset").onclick = () => {
  month.value = kind.value = topic.value = search.value = "";
  sort.selectedIndex = 0;
  render();
};

// The baseline remains usable when the comparison endpoint is unavailable.
async function refresh() {
  const button = el<HTMLButtonElement>("#refresh");
  button.disabled = true;
  try {
    const response = await fetch("/api/comparison");
    if (!response.ok) throw Error();
    report = await response.json();
    compare();
  } catch {
    el("#analysis").textContent =
      "Could not refresh predictions. Check the server and retry.";
  } finally {
    button.disabled = false;
  }
}

function describe(prediction: Labels) {
  return (
    "<strong>" +
    esc(prediction.sentiment) +
    "</strong><br>" +
    esc(prediction.topics.join(" · "))
  );
}

function insight(c: Call) {
  const result = report?.results[c.id];
  if (!result)
    return "<h3>LLM analysis</h3>No cached prediction for this call.";
  return (
    "<h3>Baseline</h3>" +
    describe(baseline(c)) +
    "<h3>LLM · " +
    esc(report!.model) +
    "</h3>" +
    describe(result) +
    "<p><b>Model interpretation</b> " +
    esc(result.signal) +
    "</p>" +
    "<blockquote>“" +
    esc(result.quote) +
    "”<br>Turn " +
    result.evidenceTurn +
    " · " +
    esc(c.turns[result.evidenceTurn - 1].speaker_name) +
    "</blockquote>" +
    "<p><b>Suggested follow-up</b> " +
    esc(result.action) +
    "</p>"
  );
}

function compare() {
  if (!report) return;
  const box = el("#analysis");
  const rows = pairs(selected, report);
  const header =
    "<p>" +
    esc(report.provider) +
    " / " +
    esc(report.model) +
    " · " +
    rows.length +
    " of " +
    selected.length +
    " selected calls analyzed · " +
    Object.keys(report.results).length +
    " of " +
    calls.length +
    " total</p>";
  if (!rows.length) {
    box.innerHTML =
      header +
      (Object.keys(report.results).length
        ? "Clear filters to see analyzed calls."
        : "No predictions yet. Run <code>npm run enrich -- --limit=3</code> with a configured local model, then refresh results.");
    return;
  }
  const agreement = scores(rows, "baseline", "llm")!;
  const stats = usage(rows, report);
  const evaluation = (name: string, score: typeof agreement) =>
    "<tr><td>" +
    name +
    " (" +
    score.n +
    ")</td><td>" +
    pct(score.exact) +
    "</td><td>" +
    pct(score.similarity) +
    "</td><td>" +
    pct(score.sentiment) +
    "</td></tr>";
  const manual = scores(rows, "baseline", "review");
  box.innerHTML =
    header +
    '<div class="scroll"><table><thead><tr><th>Comparison (calls)</th><th>Exact topic set</th><th>Mean topic overlap</th><th>Sentiment match</th></tr></thead><tbody>' +
    evaluation("Baseline vs LLM", agreement) +
    (manual
      ? evaluation("Baseline vs human", manual) +
        evaluation("LLM vs human", scores(rows, "llm", "review")!)
      : "") +
    "</tbody></table></div><p>Overlap is shared topics divided by all distinct topics per call. Sentiment compares the most frequent turn label with the model’s estimate. " +
    (manual
      ? "Human rows measure accuracy on reviewed calls only."
      : "No human labels for these calls. Agreement alone cannot establish accuracy.") +
    "</p>" +
    "<p>Mean response " +
    (stats.ms / 1000).toFixed(2) +
    " s · " +
    (stats.tokens === null
      ? "Token count unavailable"
      : stats.tokens.toLocaleString() + " tokens") +
    " · " +
    (stats.cost === null
      ? "Pricing unavailable"
      : "Estimated API cost $" + stats.cost.toFixed(5)) +
    " · successful responses only</p>" +
    '<div class="line"><h3>Review predictions</h3><label><input type="checkbox" id="diff"> Differences only</label></div><p>Month and call type apply to both columns. Topic filters use baseline tags. Select a call to inspect evidence.</p><div id="pairs"></div>';
  const toggle = el<HTMLInputElement>("#diff");
  function display() {
    const visible = rows.filter(
      (r) =>
        !toggle.checked ||
        r.baseline.sentiment !== r.llm.sentiment ||
        overlap(r.baseline.topics, r.llm.topics) < 1,
    );
    el("#pairs").innerHTML =
      visible
        .map(
          (r) =>
            '<button class="pair" data-call="' +
            calls.indexOf(r.call) +
            '"><span>' +
            esc(r.call.title) +
            "</span><span><small>Baseline</small>" +
            describe(r.baseline) +
            "</span><span><small>LLM</small>" +
            describe(r.llm) +
            "</span></button>",
        )
        .join("") || "No differences in this selection.";
  }
  toggle.onchange = display;
  display();
}
el("#comparison").onclick = (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>(
    "[data-call]",
  );
  if (button) openCall(calls[Number(button.dataset.call)]);
};
el("#refresh").onclick = refresh;
let speakerSort = 0;
render();
void refresh();

function renderSpeakers(selection: Call[]) {
  const panel = el("#ranking");
  const customer = selection.filter(c => c.participation.total && c.participation.staff.length);
  if (!customer.length) {
    panel.textContent = "No customer conversations with identified employees match these filters.";
    return;
  }
  const groups = new Map<string, Call[]>();
  for (const c of customer) {
    for (const name of c.participation.staff) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(c);
    }
  }
  const rows = Array.from(groups, ([name, meetings]) => {
    const sum = (key: "positive" | "total") =>
      meetings.reduce((s, c) => s + c.participation[key], 0);
    const positive = sum("positive"), total = sum("total");
    return { name, meetings, total, values: [meetings.length, positive, positive / total] };
  });
  const labels = ["Calls attended", "Positive turns", "Positive share"];
  const max = labels.map((_, i) => Math.max(...rows.map(r => r.values[i])));
  const format = (v: number, i: number) => i === 2 ? pct(v) : String(v);
  rows.sort((a, b) => b.values[speakerSort] - a.values[speakerSort]
    || b.values[1] - a.values[1] || a.name.localeCompare(b.name));
  panel.innerHTML = `
    <p>${customer.length} customer calls · ${rows.length} employees. Each speaker shares the call’s external sentiment. Positive share measures positive external turns across all their calls, not individual ratings.</p>
    <div class="leaders">${labels.map((label, i) => {
      const winners = rows.filter(r => r.values[i] === max[i]);
      return `<div>Highest · ${label}<strong>${format(max[i], i)}</strong>
        ${winners.length > 2 ? winners.length + " tied" : winners.map(r => esc(r.name)).join(" & ")}
        ${winners.length === 1 ? `<div>${winners[0].values[1]} of ${winners[0].total} positive turns across ${winners[0].values[0]} calls</div>` : ""}</div>`;
    }).join("")}</div>
    <p>Sort by column or expand a speaker to review calls and positive quotes.</p>
    <div class="rank"><b>Speaker</b>${labels.map((l,i) =>
      `<button data-sort="${i}" aria-pressed="${i === speakerSort}">${l}${i === speakerSort ? " ↓" : ""}</button>`).join("")}</div>
    ${rows.map(r => `<details><summary class="rank"><b>${esc(r.name)}</b>
      ${r.values.map((v,i) => `<span><em style="--width:${100*v/(i===2 ? 1 : max[i] || 1)}%"></em>${format(v,i)}</span>`).join("")}
      </summary>
      ${r.meetings.map(c => `<div class="evidence">
        <button data-call="${calls.indexOf(c)}">${c.date} · ${esc(c.title)}</button>
        · ${c.participation.positive}/${c.participation.total} positive
        ${c.participation.quote ? `<div>“${esc(c.participation.quote)}”</div>` : ""}
      </div>`).join("")}</details>`).join("")}`;
  panel.onclick = event => {
    const data = (event.target as Element).closest("button")?.dataset;
    if (data?.call !== undefined) openCall(calls[Number(data.call)]);
    if (data?.sort !== undefined) {
      speakerSort = Number(data.sort);
      renderSpeakers(selection);
      panel.querySelector<HTMLButtonElement>(`[data-sort="${speakerSort}"]`)?.focus();
    }
  };
}
