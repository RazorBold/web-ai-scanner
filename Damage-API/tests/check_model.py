"""Runs the real rust model and compares it with the training notebook's own results.
The light correction of prepare.py is left out: the original never had it.
docker compose run --rm -v ./tests:/app/tests damage-api python tests/check_model.py
"""
import json
import sys
import time
from pathlib import Path

import cv2
import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from geometry import Region  # noqa: E402
from models import DamageModel  # noqa: E402
from pipeline import analyse  # noqa: E402
from prepare import Photo  # noqa: E402

cfg = yaml.safe_load((HERE.parent / "config.yaml").read_text(encoding="utf-8"))
cfg["models"]["rust"].pop("colour_check", None)   # the notebook's numbers are without it
cfg["models"]["rust"].pop("colour_fill", None)
model = DamageModel("rust", cfg["models"]["rust"])
if model.status != "ready":
    sys.exit(f"Rust model did not load: {model.error}")
ok = True
for name, expected in json.loads((HERE / "reference" / "expected.json").read_text()).items():
    original = cv2.imread(str(HERE / "reference" / name))
    # Enlarged, the answer may move by the model's own average error (REPORT.md: 1.0 point).
    for scale, limit in ((1, 0.3), (2, 1.0)):
        img = original if scale == 1 else cv2.resize(original, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        h, w = img.shape[:2]
        t = time.time()
        _, _, summary = analyse(Photo(img, Region(w, h)), [model], None, cfg["panels"], cfg["billing"])
        got = summary["RUST"]["side_pct"]
        good = abs(got - expected) <= limit
        ok &= good
        print(f"{name} {w}x{h}: rust {got:.2f}%  notebook {expected:.2f}%  {time.time() - t:.1f}s  "
              f"{'OK' if good else 'DIFFERENT'}")
print("PASS" if ok else "FAIL")
sys.exit(not ok)
