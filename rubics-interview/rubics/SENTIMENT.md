# Utterance sentiment review

Run `npm run sentiment` from the application folder with Node 24.15+. This offline command reads the dashboard dataset (or DATASET_DIR) without modifying it. It leaves the trend charts and topic analysis unchanged.

- A fixed English lexicon checks sentiment cues and nearby negation using text alone. It can miss context, sarcasm and domain language.
- A nearest-centroid classifier learns from labeled training meetings. By default it uses binary term presence weighted by inverse document frequency learned on training data. For local embeddings, start Ollama, run `ollama pull nomic-embed-text`, then `npm run sentiment -- --nomic`.
- Add `--opinions=5` after the npm separator to request up to five local qwen2.5:3b opinions on pending cases. Pull that model first. Opinions never change predictions or approve labels.

The split uses a stable ordering by meeting ID hash within each call type and reserves about 20% of labeled meetings per group. Singleton groups stay in training. Both paths score the same held-out turns. Unlabeled turns also receive candidates but do not enter metrics. Training requires all three classes.

## Inspect and review

Keep outputs private. Each run replaces JSON files under `.local/sentiment/tfidf/` or `.local/sentiment/nomic-embed-text/`. Store decisions separately and pass the full decision history on each rerun.

- candidates.json contains one-based turns, text, supplied labels, both predictions and review status. vectors.json links local model embeddings to candidate turns in Nomic mode.
- examples.json shows the nearest examples to each cosine cluster center for exploration only.
- queue.json prioritizes disagreement or either score below 0.70. Scores are heuristics, not calibrated probabilities. The supervised score is the cosine similarity margin divided by the margin plus 0.012. Text scores reflect cue count and consistency. Review a sample outside the queue too.
- report.json includes reference counts, accuracy, precision, recall, F1 and confusion matrices (reference rows, prediction columns) by path and call type. High confidence requires both scores to clear the threshold and predictions to agree. Reviewed cases include accepted and rejected decisions. Metrics always compare original predictions against supplied labels. Empty slices have null accuracy and undefined class ratios use zero.

Create a private file such as `.local/decisions.json` with candidate IDs from the same mode. Omit label to accept the supervised suggestion unchanged. Supply label to correct it.

```json
[
  {"id":"replace-with-candidate-id","reviewer":"reviewer-1","status":"accepted","label":"neutral"},
  {"id":"replace-with-another-id","reviewer":"reviewer-1","status":"rejected"}
]
```

Run `npm run sentiment -- --reviews=.local/decisions.json` (add `--nomic` for embeddings). Only accepted records enter accepted.json. Use finalLabel for downstream use. No automatic merge occurs. Duplicate and stale IDs fail validation. Archive decisions and outputs before changing models or data.
