# Rubics

Run the commands below from the `rubics` directory with Node.js 24.15 or later. The default dataset is `../interview-assignment/dataset`. To use another directory, set `DATASET_DIR` to its absolute path.

## Start Rubics

Run `npm start` to run offline sentiment evaluation, print the call analysis, then start [the dashboard](http://127.0.0.1:3000). If either step fails, startup stops. No API key or Ollama service is required. If port 3000 is busy, use `PORT=3011 npm start` and open [Rubics on port 3011](http://127.0.0.1:3011).

Each startup regenerates `.local/sentiment/tfidf/` without review decisions. Save reviewed outputs separately. The dashboard continues to use the supplied sentiment labels.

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

In the Rubics terminal, download the models once and run the analysis.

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
