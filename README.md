# Call Analytics

Call Analytics is a local dashboard for investigating changes in meeting sentiment. Start with a monthly trend, filter by call type or topic, then read the conversations behind it. The supplied sample contains 100 meetings and 4,313 transcript turns.

- **Overview** shows trends by month, call type and topic.
- **Speakers** ranks employees by customer calls, positive customer turns and positive share.
- **Calls** lets you inspect individual meetings and read full transcripts.
- **Customers** shows positive, neutral and negative shares by topic and month.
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

### 3. Start the UI in terminal 1

From the application directory, run the following command and leave it running.

```sh
npm start
```

Startup runs `npm run sentiment` and `npm run analyze` before starting the server. Both must succeed. The UI uses built-in Node.js modules. No package installation, model or API key is required for this step.

Open [Call Analytics](http://127.0.0.1:3000/) when the terminal prints the server URL. With filters cleared, **Overview** should show 100 calls (27 Support, 43 External and 30 Internal). Overview uses supplied sentiment labels. **Customers** and **Speakers** need the separate model run below unless results are already cached.

**Save reviewed outputs before restarting.** Startup regenerates `.local/sentiment/tfidf/` without applying review decisions. Keep the decision history separately.

### 4. Start Ollama and download Qwen

Install [Ollama](https://ollama.com/download) and open the Ollama app. If you use the command line instead, run `ollama serve` in a dedicated terminal and leave it running. Skip this if the service is already running.

Open a second shell in the same application directory as terminal 1. Use the same `DATASET_DIR` if you set one. Run these commands once to download Qwen 2.5 3B and confirm it appears in the installed models.

```sh
ollama pull qwen2.5:3b
ollama list
```

### 5. Generate customer sentiment in terminal 2

```sh
npm run speakers
```

This sends each eligible conversation to local Qwen for context and asks for one sentiment label per customer turn. It excludes supplied labels from the prompt. Each completed call is saved to `rubics.sqlite`. Rerun the same command after an interruption to skip cached calls and retry missing ones. A successful sample run ends with `failed: 0` and `total: 70`. The cached count varies.

### 6. Load and verify the results

1. Select **Clear filters**, then open [Customers](http://127.0.0.1:3000/#customers) and click **Refresh scores**. You can refresh during processing without restarting the server.
2. After the sample finishes, verify **70 of 70 customer calls scored** and **1,452 customer turns**. Review the topic bars and monthly sentiment lines.
3. Open [Speakers](http://127.0.0.1:3000/#speakers) to see 17 employees. Expand a row and select a call to compare customer model labels with supplied labels in the transcript.

### 7. Optional — generate meeting insights and follow-ups

For meeting-level topics, sentiment, evidence and suggested actions, run this separate batch in terminal 2.

```sh
npm run enrich -- --limit=6
```

Click **Refresh scores**, then open an enriched meeting in [Calls](http://127.0.0.1:3000/#calls). Run `npm run enrich` without the limit to process all 100 meetings. This batch does not populate the customer charts.

### Retrieve JSON and troubleshoot

The local server exposes the original report and the cached model results. To save private copies while the UI is running, use the following commands from the application directory.

```sh
mkdir -p .local/exports
curl -fsS http://127.0.0.1:3000/api/report -o .local/exports/calls.json
curl -fsS http://127.0.0.1:3000/api/comparison -o .local/exports/predictions.json
```

In `predictions.json`, `speakers` contains customer scores and `results` contains meeting analyses. Both use the meeting ID from `calls.json`. A label key such as `c3` identifies the third turn of the full transcript. Keep these files private because they contain transcripts or excerpts.

- **Empty charts** — Check that the server and batch use the same dataset, provider and model. Run `npm run speakers`, clear filters and refresh scores.
- **Connection refused** — Check that Ollama is running and `ollama list` shows `qwen2.5:3b`.
- **Port 3000 busy** — Use `PORT=3011 npm start` and replace 3000 with 3011 in the browser and export commands.
- **Stop the UI** — Press Ctrl+C in terminal 1. Restart after changing the dataset.

## Verify a development setup

```sh
npm ci
npm run typecheck
npm test
```

`npm ci` installs the development dependencies from `package-lock.json`. Git ignores `node_modules/`. Commit changes to the package manifest and lockfile together. Regression tests expect the original sample dataset. AI tests use fixtures and require no running model.

## Explore customer sentiment by speaker

For optional OpenAI scoring, set `OPENAI_API_KEY` privately and use `LLM_PROVIDER=openai npm run speakers -- --allow-cloud` only if authorized to send full transcript text externally. Charges may apply. Start the dashboard with the same provider and model settings.

Open [Customers](http://127.0.0.1:3000/#customers) for monthly trends and topic breakdowns. Each scored customer turn counts once per month and once per topic assigned to its call. Topics can overlap.

Open [Speakers](http://127.0.0.1:3000/#speakers) and select a column to sort. Expand an employee to see positive quotes and select a call title to read the transcript. Month, call type and topic filters update the rankings.

The sample includes 17 employees who spoke on 70 customer-facing calls.

Call Analytics matches speaker names to attendee email addresses and skips ambiguous or unmatched names. It treats speakers outside `aegiscloud.com` as customers. Each employee who spoke gets one attendance credit per call. Everyone on the same team call shares its external sentiment counts, so adding rows can double-count conversations.

Positive share divides LLM-positive customer turns by all customer turns in scored calls across the employee’s calls. Long calls carry more weight in both customer views than in the call-weighted Overview. Check the sample size and transcript before interpreting a high share. The labels describe conversation tone and cannot establish who received praise.

## Approach

Call Analytics runs two independent analyses so reviewers can trace a trend back to the original conversation and assess where AI adds value.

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

### Resuming meeting analysis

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
- For accuracy, have a reviewer independently assign topics and dominant sentiment before viewing predictions. Save a reviews.json object keyed by meeting directory ID in rubics and restart the web server. Each value must have the shape `{"topics":["Billing"],"sentiment":"neutral"}`. Use exact topic names from Methodology or Other alone. The evaluation utilities support scoring the paired reviewed subset. Record the review sample size and check rare topics and sentiment classes separately. No human labels are bundled.
