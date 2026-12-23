import {
  baseline,
  customerMix,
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
  renderCustomer();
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
          (t, index) =>
            "<p><b>" +
            esc(t.speaker_name) +
            " · " +
            Math.floor(t.time / 60) +
            ":" +
            String(Math.floor(t.time % 60)).padStart(2, "0") +
            " · " +
            "Supplied: " + t.sentimentType +
            (report?.speakers?.[c.id]?.labels["c" + (index + 1)]
              ? " · Customer LLM: " + esc(report.speakers[c.id].labels["c" + (index + 1)]) : "") +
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
    renderSpeakers(selected);
    renderCustomer();
  } catch {
    el("#ranking").textContent = "Could not load speaker scores. Retry refresh.";
    el("#customerCharts").textContent =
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

function renderCustomer() {
  const panel = el("#customerCharts");
  const eligible = selected.filter(c => c.participation.total && c.participation.staff.length);
  const scores = report?.speakers ?? {};
  const mix = (rows: Call[]) => customerMix(rows, scores);
  const overall = mix(eligible);
  if (!overall.total) {
    panel.textContent = !eligible.length ? "No customer calls match these filters."
      : !report ? "Loading customer sentiment…" : "No scored calls in this selection. Run npm run speakers and refresh scores.";
    return;
  }
  const byTopic = topics.map(name => ({
    name, ...mix(eligible.filter(c => has(c,name)))
  })).filter(r => r.total).sort((a,b) => b.scored-a.scored || b.total-a.total);
  const timeline = (month.value ? [month.value] : months).map(m => ({
    name: label(m), ...mix(eligible.filter(c => c.date.startsWith(m)))
  }));
  const colors = ["#087865","#586da0","#c44a32"];
  const legend = tones.map((tone,i) =>
    `<span style="color:${colors[i]}">● ${tone}</span>`).join("");
  const x = (i:number) => timeline.length === 1 ? 260 : 62 + i*396/(timeline.length-1);
  const y = (ratio:number) => 218 - 196*ratio;
  const grid = [0,.25,.5,.75,1].map(v =>
    `<path stroke="#dfe6ef" d="M48 ${y(v)}H478"/><text x="40" y="${y(v)+5}" text-anchor="end">${v*100}%</text>`).join("");
  const lines = tones.map((tone,j) => {
    let pen = false, path = "", points = "";
    timeline.forEach((r,i) => {
      if (!r.total) { pen = false; return; }
      const share = r.counts[tone]/r.total;
      path += (pen ? "L" : "M") + x(i) + " " + y(share);
      pen = true;
      points += `<circle cx="${x(i)}" cy="${y(share)}" r="5" stroke="white" stroke-width="2" fill="${colors[j]}"><title>${r.name} · ${tone} · ${pct(share)} (${r.counts[tone]}/${r.total})</title></circle>`;
    });
    return `<path d="${path}" fill="none" stroke="${colors[j]}" stroke-width="3"/>${points}`;
  }).join("");
  panel.innerHTML = `
    <p>${esc(report!.model)} · ${overall.total.toLocaleString()} customer turns · ${overall.scored} of ${eligible.length} customer calls scored</p>
    <div class="customerLegend">${legend}</div>
    <div class="customerGrid">
      <div><h3>Customer sentiment by topic</h3>
      ${byTopic.map(r => `<div class="topicMix"><b>${esc(r.name)}</b> · ${r.scored} calls · ${r.total} turns
        <div class="bar">${tones.map((t,i) => `<span style="width:${100*r.counts[t]/r.total}%;background:${colors[i]}"></span>`).join("")}</div>
        <div class="mixValues">${tones.map((t,i) => `<span style="color:${colors[i]}">${t} ${pct(r.counts[t]/r.total)}</span>`).join("")}</div></div>`).join("")}
      <p>Each topic includes all customer turns in calls tagged with that topic. A call can appear under several topics.</p></div>
      <div><h3>Customer sentiment over time</h3>
      <svg viewBox="0 0 510 262" role="img" aria-label="Monthly sentiment shares. Exact percentages in the table below.">
      ${grid}${lines}${timeline.map((r,i) => `<text text-anchor="middle" x="${x(i)}" y="247">${esc(r.name)}</text>`).join("")}</svg>
      ${timeline.filter(r=>r.total).length===1 ? "<p>Only one month has scores. Broaden the filters to see change over time.</p>" : ""}
      <div class="scroll"><table><thead><tr><th>Month</th><th>Turns</th><th>Positive</th><th>Neutral</th><th>Negative</th></tr></thead>
      <tbody>${timeline.map(r => `<tr><td>${esc(r.name)}</td><td>${r.total}</td>${tones.map(t=>`<td>${r.total?pct(r.counts[t]/r.total):"—"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <p>Each scored customer turn counts once per month, even when multiple employees attended. Months without scores show a gap.</p></div>
    </div>`;
}

el("#refresh").onclick = refresh;
el("#refreshSpeakers").onclick = refresh;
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
  const scores = report?.speakers ?? {};
  const covered = customer.filter(c => scores[c.id]).length;
  const groups = new Map<string, Call[]>();
  for (const c of customer) {
    for (const name of c.participation.staff) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(c);
    }
  }
  const rows = Array.from(groups, ([name, meetings]) => {
    const analyzed = meetings.filter(c => scores[c.id]);
    const positive = analyzed.reduce((n,c) => n + scores[c.id].positive, 0);
    const total = analyzed.reduce((n,c) => n + c.participation.total, 0);
    return { name, meetings, total, analyzed: analyzed.length,
      values: [meetings.length, total ? positive : -1, total ? positive / total : -1] };
  });
  const labels = ["Calls attended", "Positive turns", "Positive share"];
  const max = labels.map((_, i) => Math.max(...rows.map(r => r.values[i])));
  const format = (v: number, i: number) => v < 0 ? "—" : i === 2 ? pct(v) : String(v);
  rows.sort((a, b) => b.values[speakerSort] - a.values[speakerSort]
    || b.values[1] - a.values[1] || a.name.localeCompare(b.name));
  panel.innerHTML = `
    <p><b>${report ? esc(report.provider + " / " + report.model) : "Loading model results…"}</b> · ${covered} of ${customer.length} customer calls scored · ${rows.length} employees</p>
    <p>Attendance includes all selected customer calls. Positive share uses only customer turns scored by the model. Employees on the same call share its results. The model can overstate positive sentiment. Check the transcript before interpreting a ranking as customer praise.</p>
    ${covered < customer.length ? '<p>Incomplete coverage. Run <code>npm run speakers</code> with the server’s model settings, then refresh scores. Unscored calls are excluded from sentiment rankings.</p>' : ""}
    <div class="leaders">${labels.map((label, i) => {
      if (max[i] < 0) return `<div>${label}<strong>—</strong>Awaiting scores</div>`;
      const winners = rows.filter(r => r.values[i] === max[i]);
      return `<div>Highest · ${label}<strong>${format(max[i], i)}</strong>
        ${winners.length > 2 ? winners.length + " tied" : winners.map(r => esc(r.name)).join(" & ")}
        ${winners.length === 1 && winners[0].total ? `<div>${winners[0].values[1]} of ${winners[0].total} positive turns across ${winners[0].analyzed} scored calls</div>` : ""}</div>`;
    }).join("")}</div>
    <p>Sort by column or expand a speaker to review calls and positive quotes.</p>
    <div class="rank"><b>Speaker</b>${labels.map((l,i) =>
      `<button data-sort="${i}" aria-pressed="${i === speakerSort}">${l}${i === speakerSort ? " ↓" : ""}</button>`).join("")}</div>
    ${rows.map(r => `<details><summary class="rank"><b>${esc(r.name)}<br><small>${r.analyzed}/${r.meetings.length} scored</small></b>
      ${r.values.map((v,i) => `<span><em style="--width:${100*Math.max(0,v)/(i===2 ? 1 : Math.max(1,max[i]))}%"></em>${format(v,i)}</span>`).join("")}
      </summary>
      ${r.meetings.map(c => `<div class="evidence">
        <button data-call="${calls.indexOf(c)}">${c.date} · ${esc(c.title)}</button>
        · ${scores[c.id] ? scores[c.id].positive + "/" + c.participation.total + " LLM positive" : "Unscored"}
        ${scores[c.id]?.quote ? `<div>“${esc(scores[c.id]?.quote)}”</div>` : ""}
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
