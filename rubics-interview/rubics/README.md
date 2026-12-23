# Call Analytics

## Run the dashboard and local model

### 1. Open the application directory

Use Node.js 24.15 or later with npm. From the repository root, run `cd rubics-interview/rubics`. If you need the repository, follow the [checkout instructions](../../README.md#checkout-and-local-setup).

### 2. Check the data

The sample is in `../interview-assignment/dataset`. For a different dataset, set `DATASET_DIR` to its absolute path in both shells.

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

## Optional OpenAI scoring

For optional OpenAI scoring, set `OPENAI_API_KEY` privately and use `LLM_PROVIDER=openai npm run speakers -- --allow-cloud` only if authorized to send full transcript text externally. Charges may apply. Start the dashboard with the same provider and model settings.

Open [Speakers](http://127.0.0.1:3000/#speakers) to compare attendance and customer sentiment. See the [project guide](../../README.md#explore-customer-sentiment-by-speaker) for calculation details and [AI enrichment](../../README.md#hybrid-comparison) for SQLite caching, resumable batches and OpenAI settings.

To print call counts and monthly trends without starting the server, run `npm run analyze`.

## Run sentiment analysis separately

```sh
npm run sentiment
```

This runs offline without an API key, Ollama or a running dashboard. It compares a rule-based classifier with a supervised TF-IDF classifier on the same held-out meetings. The terminal shows the output directory, pending review count and evaluation metrics.

Open `.local/sentiment/tfidf/report.json` for accuracy, precision, recall, F1 and confusion matrices. Start with `queue.json` to review uncertain predictions and disagreements. Use `candidates.json` for the underlying transcript text and predictions.

**Keep these files private.** Each run replaces the outputs for the selected mode. Save review decisions separately. The command leaves the source transcripts and dashboard sentiment labels unchanged.

## Optional local models

Start Ollama in another terminal if it is not already running. If you use the portable executable in this workspace, replace `ollama` with `.local/ollama`.

```sh
ollama serve
```

In the Call Analytics terminal, download the models once and run the analysis.

```sh
ollama pull nomic-embed-text
ollama pull qwen2.5:3b
npm run sentiment -- --nomic --opinions=5
```

- `--nomic` uses local embeddings and writes results to `.local/sentiment/nomic-embed-text/`.
- `--opinions=5` requests Qwen opinions on up to five pending cases. Opinions do not approve or change predictions. You can use either flag independently.

## Apply human reviews

Follow [the review guide](SENTIMENT.md#inspect-and-review) to create `.local/decisions.json`. Rerun with the complete decision history and the same model mode.

```sh
npm run sentiment -- --reviews=.local/decisions.json
```

Add `--nomic` if you reviewed embedding results. Accepted labels appear in `accepted.json` under `finalLabel`.
