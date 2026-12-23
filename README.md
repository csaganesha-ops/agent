# Rubics — Meeting transcript analytics

Rubics is a local dashboard for investigating changes in meeting sentiment. Start with a monthly trend, filter by call type or topic, then read the conversations behind it. The supplied sample contains 100 meetings and 4,313 transcript turns.

- **Overview** shows trends by month, call type and topic.
- **Speakers** ranks employees by customer calls, positive customer turns and positive share.
- **Calls** lets you inspect individual meetings and read full transcripts.
- **Compare** highlights disagreements between the baseline and optional AI predictions.
- **Methodology** explains how the dashboard calculates its metrics.

## Checkout and local setup

Use Node.js 24.15 or later with npm. The commands below use a macOS or Linux shell.

### 1. Get the application

Clone [csaganesha-ops/agent](https://github.com/csaganesha-ops/agent). Run all npm commands from `agent/rubics-interview/rubics`.

```sh
git clone https://github.com/csaganesha-ops/agent.git
cd agent/rubics-interview/rubics
node --version
npm --version
```

### 2. Locate the meeting data

The sample meetings are included in `rubics-interview/interview-assignment/dataset`. The dashboard finds them relative to `pipeline.ts`.

```text
agent/rubics-interview/
├── rubics/
│   ├── package.json
│   └── server.ts
└── interview-assignment/
    └── dataset/
        └── <meeting-id>/
            ├── meeting-info.json
            ├── summary.json
            └── transcript.json
```

For another location, set `DATASET_DIR` to the directory containing all meeting folders. Repeat this in each terminal used for analysis, enrichment or serving.

```sh
export DATASET_DIR="/absolute/path/to/dataset"
```

### 3. Run the dashboard

The baseline uses built-in Node.js modules and requires no package installation, model or API key.

```sh
npm start
```

The npm prestart hook runs `npm run sentiment` and then `npm run analyze`. Both must succeed before the web server starts. The first evaluates individual turns offline. The second prints call counts and sentiment trends. Neither calls Ollama or OpenAI.

**Save reviewed results before restarting.** Startup replaces the JSON reports in `.local/sentiment/tfidf/` without applying review decisions. Keep your decision history separately. See the [sentiment workflow](rubics-interview/rubics/README.md#run-sentiment-analysis-separately) for optional embeddings, Qwen opinions and human review.

With the supplied dataset, expect 27 Support, 43 External and 30 Internal calls. Open [Rubics](http://127.0.0.1:3000/) and select March in **Overview** to investigate the increase in negative sentiment. **Compare** needs cached predictions from [AI enrichment](#hybrid-comparison).

Press **Ctrl+C** to stop the server. Restart it after changing the dataset. If port 3000 is busy, run `PORT=3001 npm start` and open [port 3001](http://127.0.0.1:3001/). For missing-file errors, check the dataset path and all three filenames in each meeting folder.

**Privacy** — Keep the server local. The unauthenticated `/api/report` endpoint returns complete transcripts. Keep additional private meeting data, cached predictions, reviews and credentials out of version control.

### 4. Verify a development setup

```sh
npm ci
npm run typecheck
npm test
```

`npm ci` installs the development dependencies from `package-lock.json`. Git ignores `node_modules/`. Commit changes to the package manifest and lockfile together. Regression tests expect the original sample dataset. AI tests use fixtures and require no running model.

## Explore customer sentiment by speaker

Open [Speakers](http://127.0.0.1:3000/#speakers) and select a column to sort. Expand an employee to see positive quotes and select a call title to read the transcript. Month, call type and topic filters update the rankings.

The sample includes 17 employees who spoke on 70 customer-facing calls.

| Metric | Sample leader | Result |
|---|---|---|
| Calls attended | Maria Santos | 12 calls |
| Positive customer turns | Kevin O’Brien | 121 of 236 turns across 11 calls |
| Positive share | Mike Romano | 30 of 38 turns (78.9%) across 2 calls |

Rubics matches speaker names to attendee email addresses and skips ambiguous or unmatched names. It treats speakers outside `aegiscloud.com` as customers. Each employee who spoke gets one attendance credit per call. Everyone on the same team call shares its external sentiment counts, so adding rows can double-count conversations.

Positive share divides positive external turns by all external turns across the employee’s calls. Long calls can carry more weight here than in the monthly chart. Check the sample size and transcript before interpreting a high share. The labels describe conversation tone and cannot establish who received praise.

## Approach

Rubics runs two independent analyses so reviewers can trace a trend back to the original conversation and assess where AI adds value.

1. **Baseline** — `pipeline.ts` classifies meetings, assigns topics and calculates the percentage of negative turns per call. Each call has equal weight in the monthly average.
2. **Optional AI enrichment** — `batch.ts` and `model.ts` ask a model to interpret the conversation in context, identify topics and dominant sentiment, and suggest follow-ups. `cache.ts` stores validated results in SQLite for reuse.
3. **Review** — `evaluation.ts` compares paired results. `server.ts` serves the dashboard and `app.ts` displays the evidence. Predictions leave the baseline charts unchanged. Agreement measures consistency between methods. Measuring accuracy requires independent human labels.

### Classification rules

pipeline.ts reads meeting metadata, supplied summaries and transcript turns without modifying them. Support Case titles identify support calls. Other calls with only aegiscloud.com attendees are internal. The rest are external, so urgent customer escalations can appear there. Validate against case IDs before comparing teams.

Product names and meeting purposes recur across these 100 calls. Nine overlapping keyword rules are easy to audit and reproduce. A title match qualifies directly. Otherwise require summary evidence and three matching turns to reduce incidental tags. Broad tags still include secondary topics. Inspect each topic in the app and open any example to see the evidence. Before scaling, have two reviewers label a stratified sample and measure precision and recall per tag.

## What changed

Each cell shows the average percentage of turns labeled negative per call, followed by call count. Equal weighting keeps longer calls from dominating. The supplied labels include employees and customers and have not been independently validated.

| Group | February | March | April |
|---|---:|---:|---:|
| Support |22.9% (8)|26.2% (10)|19.8% (9)|
| External |3.1% (10)|27.3% (16)|6.9% (17)|
| Internal |3.4% (8)|32.9% (10)|12.6% (12)|

Support has the highest overall negative share, yet internal and external calls moved most in March. Engineering should review the March 10 war room alongside the March 15 Northstar escalation. Eleven March outage-title calls averaged 47.2% negative. Even the remaining 25 averaged 20.4%, above February’s 9.3%. Titles miss indirect effects, and several calls may cover one incident. Investigate changes in call mix before assigning cause.

## Further analyses to build

- Customer success could link accounts by verified domain and check whether escalations precede renewal objections. Validate against actual renewal outcomes before prioritizing outreach.
- Engineering could group related support cases by account, component and week. Ridgeline’s March 13 data gaps and March 14 latency cases merit review together to avoid double counting failures.
- Product could compare requested features with later rollout discussions and count distinct accounts still asking after launch. This would help separate adoption barriers from missing functionality.

## Hybrid comparison

Opening the dashboard only reads local data and cached results. The server never initiates paid inference.

### Local walkthrough

Install [Ollama](https://ollama.com/download) for local inference. If using the portable executable in this workspace, substitute `.local/ollama` for `ollama` below.

In a separate terminal, start Ollama if it is not already running.

```sh
OLLAMA_NO_CLOUD=1 ollama serve
```

In another terminal in `rubics`, download the model once and enrich six calls.

```sh
ollama pull qwen2.5:3b
npm run enrich -- --limit=6
```

Keep the dashboard running or start it with `npm start` if needed.

Open [Compare](http://127.0.0.1:3000/#comparison). Select a row for its source turn, suggested follow-up and complete transcript. Differences only hides calls whose topic sets and sentiment agree. Use Refresh results after a batch. Cached calls remain available when Ollama stops.

The limit selects a prefix of the newest calls interleaved across Support, External and Internal. Six gives two per group. This is a walkthrough sample and may miss incidents. Run `npm run enrich` for the full dataset. A repeated run skips successful calls, retries missing calls and reports totals. Run one batch at a time. Each request has a 180 second timeout and up to two retries with exponential backoff. Missing local service and permanent provider errors stop the batch.

### Optional OpenAI execution

Only use this option with permission to share meeting titles and full utterances externally. They can include identifiers in free text. Set OPENAI_API_KEY privately in the enrichment process environment. Cloud calls may incur fees. The server needs the same provider and model settings but no key.

```sh
LLM_PROVIDER=openai LLM_MODEL=gpt-4o-mini npm run enrich -- --allow-cloud --limit=3
LLM_PROVIDER=openai LLM_MODEL=gpt-4o-mini npm start
```

To estimate cloud costs set INPUT_USD_PER_MILLION and OUTPUT_USD_PER_MILLION on the server to the relevant rates. Estimates sum successful response usage only and exclude retries, discounts and local hardware costs. Mean latency measures successful requests, including any cold start. Local API cost is zero.

### How to interpret the numbers

- model.ts sends titles and numbered sentences to Ollama or OpenAI. No speaker metadata, baseline tags, supplied summaries or sentiment labels enter the request. Both providers receive the same topic vocabulary and JSON schema. Validation rejects invalid topics, duplicates, invalid sentiment and out-of-range turn references. Evidence quotes are looked up from the transcript. A valid turn number does not guarantee that it supports the model's interpretation. Review the text before acting.
- cache.ts stores each successful response in rubics.sqlite. Cache keys include provider, model name, meeting ID, input, instructions and schema. Use a versioned model name if weights change. Keep the database private because it contains excerpts. It is excluded from source control.
- evaluation.ts compares only calls with a prediction for the active configuration. The original charts include every selected call. Topic overlap is the per-call Jaccard index averaged across paired calls. Exact match requires the same set. The sentiment target is the most frequent supplied turn label across speakers, with ties resolved neutral, positive, then negative. It differs from the negative share shown in the trend chart. Neutral labels can dominate this comparison.
- For accuracy, have a reviewer independently assign topics and dominant sentiment before viewing predictions. Save a reviews.json object keyed by meeting directory ID in rubics and restart the web server. Each value must have the shape `{"topics":["Billing"],"sentiment":"neutral"}`. Use exact topic names from Methodology or Other alone. The comparison table adds two human-reference rows on the paired reviewed subset. Record the review sample size and check rare topics and sentiment classes separately. No human labels are bundled.
