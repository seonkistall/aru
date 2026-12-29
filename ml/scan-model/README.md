# The scan model's trainer

Teaches and re-teaches the model in [`lib/scan-model`](../../lib/scan-model). What it
is for, what it measured and what it cannot do are in
[`docs/scan-model.md`](../../docs/scan-model.md).

```bash
npm run scan-model:improve                          # one round, keeps the winner
npm run scan-model:improve -- --dry-run             # the same, changes no file
npm run scan-model:improve -- --labels export.jsonl # with answers from real people
npm run scan-model:improve -- --labels export.jsonl --measurements lab.csv # with an instrument's numbers
npm run scan-model:poc -- --rehearse 60 --out x.md  # a partner's report, on drawn people
```

Node only: no Python, no framework, no download. A round uses every core; set
`SCAN_MODEL_CORES` to leave some free. How a study with a clinic or a cosmetics company is
run is in [`docs/poc/README.md`](../../docs/poc/README.md).

| File | What it does |
|---|---|
| `loop.mjs` | One round: draw faces, teach a challenger, judge it, keep it or not, write it down |
| `render.mjs` | Draws a face whose oil, redness and texture are known |
| `faces.mjs` | Draws many, one worker per core, and reads them with the app's own code |
| `train.mjs` | Fits the weights: ridge least squares, solved exactly. Also picks the round's recipe |
| `evaluate.mjs` | Scores a reader on people it has not met, and decides whether a gain is luck |
| `labels.mjs` | Real answers from `/ops` and `/scan` exports, split by person for good |
| `instruments.mjs` | A partner's measurements, joined to the photos of the same visit |
| `validity.mjs` | Repeatability, agreement and tone tables, and the verdicts of a study |
| `poc.mjs` | Writes the report of a study |
| `history.jsonl` | One line per round, kept or not |
| `app-modules.mjs` | Lets Node import the app's modules |

`canonical_face_model.obj` is MediaPipe's canonical face mesh, unchanged
(`mediapipe/modules/face_geometry/data/canonical_face_model.obj` in
[google-ai-edge/mediapipe](https://github.com/google-ai-edge/mediapipe), Apache License 2.0,
sha256 `8bac80443397e113f41a8b565ea72c59390bc031d9defab289dba7bc0c54e618`). It is a generic
head and not a scan of a person.
