# Damage API (port 4446)

One service, several damage models. Rust and dent work now; hole and scratch are trials.

## Not in this repository
- **Weights**: put `rust.pt`, `dent_0.pt`, `dent_1.pt`, `dent_2.pt`, `hole.pt`, `scratch.pt` and `wall.pt` in `models/`. Checksums and where to get them:
  [docs/PANDUAN-DETEKSI-KERUSAKAN.md](../docs/PANDUAN-DETEKSI-KERUSAKAN.md) (Indonesian).
- **Test photos**: `check_model.py` and `check_dent.py` need `1.png` to `4.png` in `tests/reference/`. Without them
  `check_model.py` stops with an error, and `check_dent.py` prints PASS without having checked anything.

## Add a model
1. Copy the weights to `models/<name>.pt`.
2. In `config.yaml`, check that model's `classes`, `conf`, `imgsz` and `tile` match how it was trained.
3. `docker compose restart`, then open `/models`: it should say `ready`.

A completely new damage type also needs an entry under `billing`.

## Run on the server
```
cd ~/kontainer-api/Damage-API
docker compose up -d --build
docker compose run --rm -v ./tests:/app/tests damage-api python tests/check_model.py
```
The last command compares the rust model with the training notebook's results and should end in PASS.
Replace `check_model.py` with `check_dent.py` to compare the dent model with `dent_v3`.
Try the API in a browser at `http://<server>:4446/docs`.

## What happens to a photo
1. **Prepared once** (`prepare.py`): quality check, light correction if it is far off, container cut out, shrunk to the
   training size, wall found. The limits are under `prepare` in `config.yaml`.
2. **Every model works from that same result**, each on its own, so one spot can be rust and a dent at the same time.
   What only one model needs (tiles, voting, colour of rust) stays with that model.
3. The findings are measured and put on the 2 x 2 panels.

`/detect` returns `photo.retake` (reasons to take the photo again) and `photo.corrected` (what was changed).

## Endpoints
- `GET /health`, `GET /models`: which models are ready
- `POST /detect` (form): `file`, `side`, `iso_code`, `corners`, `models`, `include_image`.
  Send it once per side. To show one damage type, filter `detections` by `defect_type`; no new request needed.
- `POST /billing` (JSON): `{"entry": [...], "exit": [...], "rates": {"RUST": 95}}`, where the lists hold
  `/detect` responses, one per side. `annotated_image` can be left out.

## Billing rules
- Rust: each side is cut 2 x 2 (1 top left, 2 top right, 3 bottom left, 4 bottom right). A panel over `threshold_pct` is billed for its full area.
- Rust spots that are mostly not rust-coloured are dropped first (`colour_check` in `config.yaml`). Skipped on red containers.
- Large rust-coloured patches on the wall that the model left out are added (`colour_fill`, `wall.py`), without the bottom rail.
- Dents: `area x rate x severity factor`, severity from the area. Depth is estimated from the shading in the photo
  (`depth.py`); from `deep_mm` up the dent counts as one severity worse. It is an estimate until there is a LiDAR sensor.
- Scratches: priced by length, from the list under `billing: SCRATCH` (the web app uses its own list on Repair rates).
  The model draws the scratch and `scratch.py` measures along its middle, so slanted and curved ones come out right.
  `/detect` returns `length_cm` (needs `iso_code`) and `line`, the measured line in photo pixels. Its width is too few pixels to measure.
- Other types: each finding is billed for its own area.
- Only new damage of severity Moderate or Major is billed. If the entry scan is missing, or that model did
  not exist yet at entry, the line gets status `review` and costs nothing until a person decides.
- Values marked PLACEHOLDER in `config.yaml` still need a decision.

## Tests
`python -m pytest tests` checks the rules and needs no model.
