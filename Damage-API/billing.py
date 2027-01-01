"""Compares entry and exit results and prices what is new."""
from models import iou


MIN_MATCH = 0.04   # share of the container side


def match_box(d):
    """A scratch is so thin that its box never lines up exactly on two photos, so it is widened for matching."""
    x1, y1, x2, y2 = d.side_box
    if d.defect_type != "SCRATCH":
        return d.side_box
    gx, gy = max(MIN_MATCH - (x2 - x1), 0) / 2, max(MIN_MATCH - (y2 - y1), 0) / 2
    return x1 - gx, y1 - gy, x2 + gx, y2 + gy


def length_price(cm, rule):
    """(severity, rupiah) of a scratch. Same rules as assessMeasured in the web app, paint only."""
    if cm < rule["min_cm"]:
        return "SLIGHTLY", 0
    for limit, severity, price in rule["tiers"]:
        if limit is None:
            return severity, round(cm * price)
        if cm <= limit:
            return severity, price
    raise ValueError("the last scratch tier needs 'null' as its length")


ORDER = ["SLIGHTLY", "MINOR", "MODERATE", "MAJOR"]


def severity_of(value, steps, deep=False):
    name = steps[0][1]
    for start, label in steps:
        if value >= start:
            name = label
    return ORDER[min(ORDER.index(name) + deep, 3)]


def compare(entry_sides, exit_sides, cfg, rates=None):
    before = {s.side: s for s in entry_sides}
    rates = rates or {}
    lines = []

    def add(kind, side, panel, value, area, new, why, box=None, depth=None, length=None):
        rule = cfg["billing"][kind]
        if rule["rule"] == "length":
            sev, cost = length_price(length, rule)
            status = ("review" if new is None else "billed" if new else "existing") if cost else "normal_wear"
            lines.append({"defect_type": kind, "side": side, "panel": panel, "status": status, "reason": why,
                          "severity": sev, "area_cm2": area, "length_cm": length, "rate_idr": None,
                          "cost_idr": cost, "side_box": box, "depth_mm": None})
            return
        sev = severity_of(value, rule["severity"], depth is not None and depth >= rule.get("deep_mm", float("inf")))
        needs_repair = sev in cfg["billable_severities"]
        rate = rates.get(kind, rule["rate"])
        cost = round(area * rate * cfg["severity_factor"][sev])
        # new is None when nobody can tell (no usable entry scan): a person decides, nothing is charged.
        status = ("review" if new is None else "billed" if new else "existing") if needs_repair else "normal_wear"
        lines.append({"defect_type": kind, "side": side, "panel": panel, "status": status, "reason": why,
                      "severity": sev, "area_cm2": area, "rate_idr": rate, "cost_idr": cost, "side_box": box,
                      "depth_mm": depth})

    for now in exit_sides:
        old = before.get(now.side)
        for kind in now.damage_types_checked:
            rule = cfg["billing"].get(kind)
            if rule is None:
                continue
            known = old is not None and kind in old.damage_types_checked
            unknown = "no entry scan of this side" if old is None else "this damage type was not checked at entry"

            if rule["rule"] == "panel":
                if known and len(old.panels) != len(now.panels):
                    known, unknown = False, "entry scan used a different number of panels"
                for p in now.panels:
                    pct = p.damage[kind].pct
                    if pct <= rule["threshold_pct"]:
                        continue
                    if p.area_cm2 is None:
                        raise ValueError(f"{now.side}: scan has no iso_code, so its area is unknown")
                    new, why = None, unknown
                    if known:
                        was = next(o for o in old.panels if o.index == p.index).damage[kind].pct
                        why = f"{was}% at entry, {pct}% now"
                        if was > rule["threshold_pct"]:
                            new = False
                        elif pct - was >= rule["min_increase_pct"]:
                            new = True
                        else:
                            why += ", too small a rise to be sure"
                    add(kind, now.side, p.index, pct, p.area_cm2, new, why)
                continue

            unused = [d for d in old.detections if d.defect_type == kind] if known else []
            for d in (d for d in now.detections if d.defect_type == kind):
                if d.area_cm2 is None or (rule["rule"] == "length" and d.length_cm is None):
                    raise ValueError(f"{now.side}: scan has no iso_code, so its area is unknown")
                new, why = None, unknown
                if known:
                    match = max(unused, key=lambda o: iou(match_box(o), match_box(d)), default=None)
                    new = match is None or iou(match_box(match), match_box(d)) < cfg["same_damage_iou"]
                    why = "not there at entry" if new else "already there at entry"
                    if not new:
                        unused.remove(match)
                add(kind, now.side, d.panel, d.area_cm2, d.area_cm2, new, why, d.side_box, d.depth_mm, d.length_cm)

    by_type = {}
    for kind in sorted({k for s in exit_sides for k in s.damage_types_checked}):
        mine = [l for l in lines if l["defect_type"] == kind]
        billed = [l for l in mine if l["status"] == "billed"]
        by_type[kind] = {"billed_count": len(billed), "billed_area_cm2": round(sum(l["area_cm2"] for l in billed), 1),
                         "billed_cost_idr": sum(l["cost_idr"] for l in billed),
                         "review_count": sum(l["status"] == "review" for l in mine)}
    return {"currency": "IDR", "total_billed_idr": sum(t["billed_cost_idr"] for t in by_type.values()),
            "needs_review": any(t["review_count"] for t in by_type.values()), "by_type": by_type, "lines": lines}
