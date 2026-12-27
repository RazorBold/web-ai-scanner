"""Runs the real dent models and compares them with the original dent_v3 script.
The light correction of prepare.py is left out: the original never had it.
docker compose run --rm -v ./tests:/app/tests damage-api python tests/check_dent.py
"""
import importlib.util
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from dent import DentModel  # noqa: E402
from geometry import Region  # noqa: E402
from pipeline import analyse  # noqa: E402
from prepare import Photo, load_wall_net  # noqa: E402

cfg = yaml.safe_load((HERE.parent / "config.yaml").read_text(encoding="utf-8"))
model = DentModel("dent", cfg["models"]["dent"])
if model.status != "ready":
    sys.exit(f"Dent model did not load: {model.error}")
wall = load_wall_net(str(HERE.parent / "models" / cfg["prepare"]["wall_weights"]))
spec = importlib.util.spec_from_file_location("deteksi_penyok", HERE / "reference" / "deteksi_penyok.py")
v3 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v3)
original = v3.DentDetector(HERE.parent / "models")
ok = True
for f in sorted((HERE / "reference").glob("*.png")):
    img = cv2.imread(str(f))
    h, w = img.shape[:2]
    want = original(img, cfg["models"]["dent"]["conf"])[0]
    t = time.time()
    photo = Photo(img, Region(w, h), None, wall)
    found, _, _ = analyse(photo, [model], (605.8, 259.1), cfg["panels"], cfg["billing"])
    took = time.time() - t
    got = np.array([d[2:6] for d in model.run(photo)]).reshape(-1, 4)
    same = len(got) == len(want) and np.allclose(got, want, atol=0.5)
    ok &= same
    print(f"{f.name} {w}x{h}: {len(found)} dents  dent_v3 {len(want)}  {took:.1f}s  "
          f"depths {[d['depth_mm'] for d in found]} mm  {'OK' if same else 'DIFFERENT'}")
print("PASS" if ok else "FAIL")
sys.exit(not ok)
