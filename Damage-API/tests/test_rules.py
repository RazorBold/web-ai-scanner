"""Rules only, no model needed:  python -m pytest tests"""
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from billing import compare  # noqa: E402
from geometry import Region, side_size_cm  # noqa: E402
from pipeline import analyse  # noqa: E402
from prepare import Photo

CFG = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))


class Fake:
    """Stands in for a model: returns fixed findings, in pixels of the cropped photo."""
    def __init__(self, task, kind, found):
        self.cfg, self.types, self.found = {"task": task}, {0: kind}, found

    def run(self, photo):
        return self.found


def scan(models, corners=None, iso="22G1", shape=(100, 400)):
    from api import SideScan
    region = Region(shape[1], shape[0], corners)
    size = side_size_cm(iso, "LEFT") if iso else None
    det, panels, summary = analyse(Photo(np.zeros((*shape, 3), np.uint8), region), models, size, CFG["panels"], CFG["billing"])
    kinds = sorted({k for m in models for k in m.types.values()})
    return SideScan(side="LEFT", damage_types_checked=kinds, panels=panels, detections=det), panels, det, summary


def rust(x, w, h=50):
    return Fake("segment", "RUST", [("RUST", .8, x, 0, x + w, h, np.ones((h, w), bool))])


def dent(*box):
    return Fake("detect", "DENT", [("DENT", .9, *box, None)])


def scratch(*lines):
    """Lines (x1, y1, x2, y2), drawn 3 px thick, as the scratch model returns them."""
    class FakeScratch(Fake):
        def _search(self, image, photo):
            out = []
            for a, b, c, d in lines:
                m = np.zeros(image.shape[:2], np.uint8)
                cv2.line(m, (a, b), (c, d), 1, 3)
                out.append(("SCRATCH", .7, 0, 0, m.shape[1], m.shape[0], m.astype(bool)))
            return out
    m = FakeScratch("segment", "SCRATCH", [])
    m.cfg = {**CFG["models"]["scratch"]}
    return m


def test_scratch_length_follows_the_line():
    shape = (566, 1324)                     # 22G1 side: 605.8 x 259.1 cm
    cm = 605.8 / 1324
    for line in ((100, 100, 400, 100), (100, 100, 100, 400), (100, 100, 340, 420)):
        _, _, (d,), summary = scan([scratch(line)], shape=shape)
        true = np.hypot((line[2] - line[0]) * cm, (line[3] - line[1]) * 259.1 / 566)
        assert d["length_cm"] == pytest.approx(true, rel=.03) and d["polygon"] is None
        assert summary["SCRATCH"]["length_cm"] == d["length_cm"]
    near, far = (100, 100, 250, 100, 260, 100, 400, 100), (100, 100, 250, 100, 300, 100, 400, 100)
    assert len(scan([scratch(near[:4], near[4:])], shape=shape)[2]) == 1      # small gap: one scratch
    assert len(scan([scratch(far[:4], far[4:])], shape=shape)[2]) == 2
    assert scan([scratch((100, 100, 400, 100))], iso=None, shape=shape)[2][0]["length_cm"] is None


def test_scratch_length_does_not_depend_on_resolution():
    found = []
    for z in (1, 3):
        img = np.zeros((566 * z, 1324 * z, 3), np.uint8)
        photo = Photo(img, Region(1324 * z, 566 * z))
        det = analyse(photo, [scratch((200, 200, 500, 300))], (605.8, 259.1), CFG["panels"], CFG["billing"])[0]
        found.append(det[0])
    assert found[0]["length_cm"] == pytest.approx(found[1]["length_cm"], rel=.01)
    assert found[1]["x2"] == pytest.approx(3 * found[0]["x2"], abs=6)


def test_scratch_is_billed_by_length():
    from billing import length_price
    rule = CFG["billing"]["SCRATCH"]
    assert [length_price(v, rule) for v in (9.9, 30, 30.1, 100, 200)] == [
        ("SLIGHTLY", 0), ("MINOR", 0), ("MODERATE", 75000), ("MODERATE", 75000), ("MAJOR", 300000)]
    shape = (566, 1324)
    old = scan([scratch((100, 100, 500, 100))], shape=shape)[0]
    now = scan([scratch((104, 104, 504, 104), (700, 300, 1137, 300))], shape=shape)[0]
    lines = sorted(compare([old], [now], CFG, {"SCRATCH": 999})["lines"], key=lambda l: l["cost_idr"])
    assert {l["status"] for l in lines} == {"existing", "billed"}            # the first one moved 4 px: same scratch
    new = next(l for l in lines if l["status"] == "billed")
    assert new["length_cm"] == pytest.approx(200, rel=.03) and new["cost_idr"] == round(new["length_cm"] * 1500)


def test_container_sizes():
    assert side_size_cm("22G1", "LEFT") == (605.8, 259.1)
    assert side_size_cm("45g1", "TOP") == (1219.2, 243.8)
    assert side_size_cm("42G1", "REAR") == (243.8, 259.1)
    for bad in ("", "22G", "X2G1", "2ZG1"):
        with pytest.raises(ValueError):
            side_size_cm(bad, "LEFT")


def test_panel_percent_and_area():
    _, panels, _, summary = scan([rust(200, 100)])          # half of panel 2, the top right
    assert [p["damage"]["RUST"]["pct"] for p in panels] == [0, 50, 0, 0]
    assert panels[1]["area_cm2"] == pytest.approx(39240.7, abs=.1)
    assert summary["RUST"]["area_cm2"] == pytest.approx(39240.7 / 2, abs=.1)


def test_overlapping_masks_count_once():
    m = rust(200, 100)
    m.found = m.found * 2
    assert scan([m])[1][1]["damage"]["RUST"]["pct"] == 50


def test_corners_exclude_background():
    # Container fills the middle half; rust covers half of its left panels and half the background.
    m = Fake("segment", "RUST", [("RUST", .8, 0, 0, 50, 100, np.ones((100, 50), bool))])
    _, panels, _, _ = scan([m], corners=[[100, 0], [300, 0], [300, 100], [100, 100]])
    assert [round(p["damage"]["RUST"]["pct"]) for p in panels] == [50, 0, 50, 0]


def test_panels_are_two_by_two():
    m = Fake("segment", "RUST", [("RUST", .8, 0, 50, 200, 100, np.ones((50, 200), bool))])
    scan_, panels, det, _ = scan([m, dent(300, 60, 340, 90)])
    assert [p["damage"]["RUST"]["pct"] for p in panels] == [0, 0, 100, 0]
    assert panels[2]["box"] == [0, .5, .5, 1]
    assert {d["defect_type"]: d["panel"] for d in det} == {"RUST": 3, "DENT": 4}


def test_corners_validated():
    for bad in ([[0, 0]], [[0, 0], [0, 9], [9, 9], [9, 0]], [[0, 0], [900, 0], [900, 9], [0, 9]]):
        with pytest.raises(ValueError):
            Region(100, 100, bad)


def test_new_rust_panel_bills_whole_panel():
    r = compare([scan([rust(200, 4)])[0]], [scan([rust(200, 30)])[0]], CFG)
    line, = r["lines"]
    assert (line["status"], line["panel"], line["severity"]) == ("billed", 2, "MODERATE")
    assert r["total_billed_idr"] == round(39240.7 * 95 * 1.45)


def test_rust_already_there_is_not_billed():
    r = compare([scan([rust(200, 30)])[0]], [scan([rust(200, 60)])[0]], CFG)
    assert r["total_billed_idr"] == 0 and r["lines"][0]["status"] == "existing"


def test_small_rise_over_threshold_needs_review():
    r = compare([scan([rust(200, 20)])[0]], [scan([rust(200, 22)])[0]], CFG)
    assert r["total_billed_idr"] == 0 and r["needs_review"]


def test_no_entry_scan_is_never_billed():
    r = compare([], [scan([rust(200, 100)])[0]], CFG)
    assert r["total_billed_idr"] == 0 and r["needs_review"]


def test_model_added_after_entry_is_not_new_damage():
    entry, exit_ = scan([rust(0, 1)])[0], scan([rust(0, 1), dent(200, 20, 260, 80)])[0]
    line, = compare([entry], [exit_], CFG)["lines"]
    assert line["defect_type"] == "DENT" and line["status"] == "review"


def test_dent_new_existing_and_small():
    big, moved, far = dent(200, 20, 260, 80), dent(203, 21, 262, 80), dent(10, 20, 70, 80)
    assert compare([scan([big])[0]], [scan([moved])[0]], CFG)["lines"][0]["status"] == "existing"
    r = compare([scan([big])[0]], [scan([far])[0]], CFG)
    line, = r["lines"]
    assert line["status"] == "billed" and r["total_billed_idr"] == round(line["area_cm2"] * 135 * 2.1)
    small = compare([scan([big])[0]], [scan([dent(10, 20, 13, 24)])[0]], CFG)["lines"][0]
    assert small["status"] == "normal_wear"


def test_rates_from_web_app_and_missing_iso():
    e, x = scan([rust(200, 4)])[0], scan([rust(200, 30)])[0]
    assert compare([e], [x], CFG, {"RUST": 190})["total_billed_idr"] == round(39240.7 * 190 * 1.45)
    with pytest.raises(ValueError):
        compare([e], [scan([rust(200, 30)], iso=None)[0]], CFG)


def test_tall_photo_is_shrunk_and_scaled_back():
    from models import DamageModel
    m = DamageModel.__new__(DamageModel)
    m.cfg = {"task": "segment", "train_height": 100}
    seen = []

    def fake(image):
        seen.append(image.shape[:2])
        return [("RUST", .5, 10, 20, 30, 60, np.ones((40, 20), bool))]
    m._run = fake
    (_, _, *box, mask), = m.run(Photo(np.zeros((300, 900, 3), np.uint8), Region(900, 300)))
    assert seen == [(100, 300)] and box == [30, 60, 90, 180] and mask.shape == (120, 60)


@pytest.mark.parametrize("body,spot_px,corners,kept", [
    ("blue", 0, None, False),     # no rust colour in the spot
    ("blue", 25, None, False),    # a quarter
    ("blue", 40, None, True),
    ("red", 0, None, True),       # red container: check skipped
    ("red", 0, [[200, 0], [400, 0], [400, 100], [200, 100]], False),   # only the background is red
])
def test_colour_check(body, spot_px, corners, kept):
    rust_bgr, blue = (20, 70, 150), (150, 80, 20)
    image = np.full((100, 400, 3), blue, np.uint8)
    if body == "red":
        image[:, :200] = rust_bgr
    image[:50, 250:250 + spot_px] = rust_bgr
    m = rust(50 if corners else 250, 100)   # findings are relative to the cropped container
    m.cfg["colour_check"] = CFG["models"]["rust"]["colour_check"]
    det, panels, summary = analyse(Photo(image, Region(400, 100, corners)), [m], None, CFG["panels"], CFG["billing"])
    assert (len(det) == 1) == kept and (summary["RUST"]["side_pct"] > 0) == kept
    assert any(p["damage"]["RUST"]["pct"] > 0 for p in panels) == kept


class Array(np.ndarray):
    """A numpy array that answers like a torch tensor."""
    cpu = lambda self: self  # noqa: E731
    numpy = lambda self: np.asarray(self)  # noqa: E731


class FakeYolo:
    """Finds the same boxes for the same tile every time; wall: also returns a mask."""
    def __init__(self, seed, wall=None):
        self.seed, self.wall = seed, wall

    def predict(self, img, **kw):
        from types import SimpleNamespace as N
        h, w = img.shape[:2]
        if kw.get("retina_masks"):
            m = np.zeros((1, h, w), np.float32)
            if self.wall:
                a, b, c, d = self.wall
                m[0, int(b * h):int(d * h), int(a * w):int(c * w)] = 1
            return [N(masks=N(data=m.view(Array)) if self.wall else None, boxes=N(conf=np.ones(1).view(Array)))]
        shared = np.random.default_rng(int(img[0, 0, 0]) * 256 + int(img[0, 0, 1]))
        own = np.random.default_rng(self.seed)
        n = 25
        xy = shared.uniform(0, 1, (n, 2)) * [w - 20, h - 20]
        size = shared.uniform(15, 170, (n, 2))
        b = np.concatenate([xy, xy + size], 1) + own.normal(0, 4, (n, 4))
        b = np.clip(b, 0, [w, h, w, h])
        good = (b[:, 2] - b[:, 0] > 5) & (b[:, 3] - b[:, 1] > 5)
        return [N(boxes=N(xyxy=b[good].view(Array), conf=np.clip(shared.uniform(.02, .8, n) + own.normal(0, .1, n), .02, 1)[good].view(Array)))]


@pytest.mark.parametrize("size", [(566, 1400), (600, 640), (900, 3000)])
@pytest.mark.parametrize("wall", [None, (.1, .1, .9, .8), (.0, .0, .2, .3)])
def test_dent_steps_match_dent_v3(monkeypatch, size, wall):
    import importlib.util
    import threading
    from types import ModuleType, SimpleNamespace
    from dent import DentModel
    torch, ultra = ModuleType("torch"), ModuleType("ultralytics")
    torch.cuda, ultra.YOLO = SimpleNamespace(is_available=lambda: False), None
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "ultralytics", ultra)
    spec = importlib.util.spec_from_file_location("v3", ROOT / "tests" / "reference" / "deteksi_penyok.py")
    v3 = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(v3)
    nets = [FakeYolo(i) for i in range(3)]
    old = v3.DentDetector.__new__(v3.DentDetector)
    old.dent, old.wall = nets, FakeYolo(9, wall)
    new = DentModel.__new__(DentModel)
    new.cfg, new.net, new.lock = {**CFG["models"]["dent"], "train_height": None}, nets, threading.Lock()
    img = np.random.default_rng(1).integers(0, 255, (*size, 3), np.uint8)
    boxes, scores, _ = old(img, CFG["models"]["dent"]["conf"])
    got = new.run(Photo(img, Region(size[1], size[0]), None, old.wall))
    assert len(got) == len(boxes) > 0
    assert np.allclose([g[2:6] for g in got], boxes) and np.allclose([g[1] for g in got], scores)


def test_deep_dent_is_one_level_worse():
    before = scan([dent(10, 20, 12, 22)])[0]
    small = dent(200, 20, 215, 35)          # about 880 cm2 = MODERATE by area
    now = scan([small])[0]
    line, = compare([before], [now], CFG)["lines"]
    assert line["severity"] == "MODERATE"
    now.detections[0].depth_mm = 35
    deep, = compare([before], [now], CFG)["lines"]
    assert deep["severity"] == "MAJOR" and deep["cost_idr"] == round(line["area_cm2"] * 135 * 2.1)


def test_depth_from_shading():
    from depth import dent_relief
    wall = np.full((200, 400, 3), (150, 100, 60), np.uint8)
    wall[:, ::40] = wall[:, ::40] // 2      # upright corrugation lines are not a dent
    box = (100, 50, 220, 130)
    assert dent_relief(wall, box) == 0
    reliefs = []
    for strength in (.1, .3):
        img = wall.astype(float)
        img[50:90, 100:220] *= 1 + strength
        img[90:130, 100:220] *= 1 - strength
        reliefs.append(dent_relief(img.clip(0, 255).astype(np.uint8), box))
        assert dent_relief((img * .5).clip(0, 255).astype(np.uint8), box) == pytest.approx(reliefs[-1], abs=.02)
    assert 0.05 < reliefs[0] < reliefs[1] <= .25
    rusty = wall.copy()
    rusty[70:110, 120:200] = (20, 70, 150)  # a rust patch is not a dent
    assert dent_relief(rusty, box) < .05


@pytest.mark.parametrize("scale", [1, 2])
def test_colour_adds_big_patches_on_the_wall_only(scale):
    from wall import rust_patches
    rust_bgr, blue = (30, 60, 150), (150, 90, 40)
    img = np.full((566, 1400, 3), blue, np.uint8)
    img[200:300, 300:500] = rust_bgr        # big patch
    img[100:105, 900:905] = rust_bgr        # speck: left to the model
    img[530:566] = rust_bgr                 # bottom rail
    img[350:420, 1200:1290] = (45, 105, 185)  # orange warning sticker
    big = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
    cfg = CFG["models"]["rust"]["colour_fill"]
    h, w = big.shape[:2]
    quad = [[0, 0], [w, 0], [w, h], [0, h]]
    got = rust_patches(big, quad, cfg)
    assert got[250 * scale, 400 * scale] and not got[102 * scale, 902 * scale] and not got[540 * scale:].any()
    assert got.sum() == pytest.approx(200 * 100 * scale ** 2, rel=.03)
    assert not got[:, 1100 * scale:].any()
    red = np.full_like(big, rust_bgr)
    assert not rust_patches(red, quad, cfg).any()


def test_patch_joins_the_spot_and_counts_once():
    m = rust(50, 100)
    m.cfg["colour_fill"] = {}
    extra = np.zeros((100, 400), bool)
    extra[:, 80:120] = True
    m.patches = lambda photo: extra
    det, _, summary = analyse(Photo(np.zeros((100, 400, 3), np.uint8), Region(400, 100)), [m], None, CFG["panels"], CFG["billing"])
    alone = analyse(Photo(np.zeros((100, 400, 3), np.uint8), Region(400, 100)), [rust(50, 100)], None, CFG["panels"], CFG["billing"])
    assert len(det) == len(alone[0]) == 1
    assert summary["RUST"]["side_pct"] > alone[2]["RUST"]["side_pct"]


def test_rust_is_cut_off_at_slanted_edges():
    corners = [[100, 0], [400, 0], [400, 100], [0, 100]]   # left edge leans
    whole = Fake("segment", "RUST", [("RUST", .8, 0, 0, 400, 100, np.ones((100, 400), bool))])
    det, _, summary = analyse(Photo(np.zeros((100, 400, 3), np.uint8), Region(400, 100, corners)), [whole], None,
                              CFG["panels"], CFG["billing"])
    assert len(det) == 1 and summary["RUST"]["side_pct"] == pytest.approx(100, abs=1.5)
    line = np.float32(corners)
    assert all(cv2.pointPolygonTest(line, (float(x), float(y)), True) >= -2 for x, y in det[0]["polygon"])


def wall_photo(change=lambda i: i, size=(566, 1400)):
    """A corrugated blue wall with some detail, optionally spoiled."""
    x = np.arange(size[1])
    light = 95 + 45 * np.sign(np.sin(x / 6))
    img = np.repeat((light[None, :, None] * [1.3, .9, .5]).clip(0, 255), size[0], 0)
    img = img + np.random.default_rng(3).normal(0, 6, img.shape)
    return change(img.clip(0, 255)).clip(0, 255).astype(np.uint8)


@pytest.mark.parametrize("change,corrected,retake", [
    (lambda i: i, 0, 0),
    (lambda i: i * .3, 1, 0),                                   # dark
    (lambda i: i * .4 + 125, 1, 0),                             # washed out
    (lambda i: cv2.GaussianBlur(i, (0, 0), 6), 0, 1),
    (lambda i: i * 0 + 3, 1, 2),                                # black
])
def test_photo_check(change, corrected, retake):
    img = wall_photo(change)
    p = Photo(img, Region(1400, 566), CFG["prepare"])
    assert (len(p.notes), len(p.problems)) == (corrected, retake)
    assert (p.image is img) == (not corrected)                  # a good photo is passed on untouched
    if corrected and not retake:
        from prepare import light_range
        dark, light = light_range(p.image)
        assert dark == pytest.approx(np.clip(dark, *CFG["prepare"]["dark_parts"]), abs=8)
        assert light == pytest.approx(np.clip(light, *CFG["prepare"]["light_parts"]), abs=8)


def test_photo_is_prepared_once(monkeypatch):
    import prepare
    calls = []
    monkeypatch.setattr(prepare, "find_wall", lambda net, img: calls.append(1))
    p = Photo(wall_photo(size=(1200, 2900)), Region(2900, 1200), CFG["prepare"], wall_net="net")
    assert p.at(566)[0] is p.at(566)[0] and p.at(566)[0].shape[0] == 566
    assert p.wall() is None and p.wall() is None and len(calls) == 1
    corners = [[100, 0], [2800, 0], [2800, 1200], [0, 1200]]
    marked = Photo(p.image, Region(2900, 1200, corners), None, "net")
    assert np.allclose(marked.wall(), corners) and len(calls) == 1   # a person's corners need no search
