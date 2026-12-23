import { readdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";

type Turn = {
  sentence: string;
  speaker_name: string;
  sentimentType: "positive" | "neutral" | "negative";
  time: number;
};

// Rules can overlap. Each match records its evidence for the transcript detail view.
export const rules = [
  [
    "Detect & reliability",
    /\b(detect|outage|threat|incident|latency|alerts?|visibility|reliability)\b/i,
  ],
  [
    "Compliance",
    /\b(comply|compliance|audit|hipaa|iso 27001|soc 2|pci dss|custom report)\b/i,
  ],
  ["Identity & access", /\b(identity|saml|scim|ldap|mfa|sso|group policy)\b/i],
  ["Backup & recovery", /\b(protect|backup|restore)\b/i],
  ["Billing", /\b(invoice|overage|billing|charges)\b/i],
  ["Integrations", /\b(integration|api|connector|siem)\b/i],
  [
    "Commercial strategy",
    /\b(renewal|contract|competitive|competitor|vendor|win\/loss|expansion)\b/i,
  ],
  [
    "Adoption & feedback",
    /\b(onboarding|adoption|feedback|deployment|kickoff|demo)\b/i,
  ],
  [
    "Planning & reviews",
    /\b(planning|review|standup|all hands|retro|roadmap)\b/i,
  ],
] as const;

// Each meeting directory supplies metadata, a summary and labeled transcript turns.
// Resolve the default path relative to this module so the working directory can vary.
export function analyze(
  root = process.env.DATASET_DIR ||
    resolve(
      import.meta.dirname,
      "../interview-assignment/dataset",
    ),
) {
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map(({ name: id }) => {
      const read = (key: string) =>
        JSON.parse(readFileSync(join(root, id, key + ".json"), "utf8"));
      const {
        title,
        startTime,
        allEmails,
      }: { title: string; startTime: string; allEmails: string[] } =
        read("meeting-info");
      const turns: Turn[] = read("transcript").data;

      // Reject incomplete labels before computing shares to keep the denominator consistent.
      if (
        !turns.length ||
        turns.some(
          (t) => !["negative", "neutral", "positive"].includes(t.sentimentType),
        )
      )
        throw Error("Invalid sentiment data in " + id);

      // Support cases often include external attendees, so check the title first.
      const type = /^Support Case/i.test(title)
        ? "Support"
        : allEmails.every((email) => /@aegiscloud\.com$/i.test(email))
          ? "Internal"
          : "External";
      const summary = String(read("summary").summary);

      // For topics absent from the title, require a summary match and three distinct turns.
      // Multiple mentions within one turn count once.
      const tags: { name: string; reason: string }[] = rules.flatMap(
        ([name, re]) => {
          const hit = title.match(re)?.[0],
            count = turns.filter((t) => re.test(t.sentence)).length;
          return hit || (count >= 3 && re.test(summary))
            ? [
                {
                  name,
                  reason: hit
                    ? "Title matches “" + hit + "”"
                    : count + " matching turns",
                },
              ]
            : [];
        },
      );
      if (!tags.length)
        tags.push({ name: "Other", reason: "No matching rule" });

      // Keep full precision through aggregation. Round only for display.
      const share = (s: Turn["sentimentType"]) =>
        turns.filter((t) => t.sentimentType === s).length / turns.length;
      return {
        id,
        title,
        date: startTime.slice(0, 10) as string,
        type,
        tags,
        turns,
        participation: participation(turns, allEmails),
        summary,
        negative: share("negative"),
        positive: share("positive"),
        neutral: share("neutral"),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
export type Call = ReturnType<typeof analyze>[number];

// Each row represents one call, regardless of how many turns it contains.
export const mean = (
  rows: Call[],
  key: "negative" | "positive" | "neutral" = "negative",
) => rows.reduce((sum, c) => sum + c[key], 0) / rows.length;
export const tagged = (c: Call, name: string) =>
  c.tags.some((t) => t.name === name);

// Print the sample breakdown only when running the pipeline directly.
if (import.meta.main) {
  const calls = analyze();
  for (const key of [
    "Support",
    "External",
    "Internal",
    ...rules.map((r) => r[0]),
    "Other",
  ]) {
    const group = calls.filter((c) => c.type === key || tagged(c, key));
    if (group.length)
      console.log(key, group.length, (mean(group) * 100).toFixed(1));
  }
  for (const m of ["02", "03", "04"]) {
    // For each month, compare the full sample, each call type and the subset
    // that excludes calls tagged with the broad reliability topic.
    const group = calls.filter((c) => c.date.slice(5, 7) === m);
    for (const rows of [
      group,
      ...["Support", "External", "Internal"].map((t) =>
        group.filter((c) => c.type === t),
      ),
      group.filter((c) => !tagged(c, rules[0][0])),
    ])
      console.log(m, rows.length, (mean(rows) * 100).toFixed(1));
  }
}
// Resolve only unique attendee matches. Do not expose attendee emails to the browser.
function participation(turns: Turn[], emails: string[]) {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const staff = new Set<string>();
  let positive = 0, total = 0, quote = "";
  for (const t of turns) {
    const name = t.speaker_name.replace(/^Dr\. /, "").trim();
    if (!name) continue;
    const parts = name.split(/\s+/);
    const aliases = [name, name[0] + parts.at(-1), name[0] + parts.slice(1).join("")].map(clean);
    const matches = emails.filter(e => aliases.includes(clean(e.split("@")[0])));
    if (matches.length !== 1) continue;
    if (/@aegiscloud\.com$/i.test(matches[0])) {
      staff.add(name);
      continue;
    }
    total++;
    if (t.sentimentType === "positive") {
      positive++;
      if (t.sentence.length > quote.length) quote = t.sentence;
    }
  }
  return { staff: [...staff], positive, total, quote };
}
