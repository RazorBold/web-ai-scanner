import type { AlertEvent, AlertKind, InspectionRecord } from "@/types/cdd";
import { SIDES } from "@/lib/damage-review";
import { compareCondition } from "@/lib/locking-bars";
import { BACKGROUND } from "@/lib/messages";
import { findPreviousScan } from "@/lib/pairing";

/* Isi lonceng, dihitung dari scan di database. Tanda sudah dibaca disimpan per akun. */

const SIDE_NAME = { LEFT: "left side", TOP: "roof", RIGHT: "right side", REAR: "rear end" };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Misalnya "2 on the roof, 1 on the rear end". */
const bySide = (scan: InspectionRecord) =>
  SIDES.filter((s) => scan.captures[s].defects.length > 0)
    .map((s) => `${scan.captures[s].defects.length} on the ${SIDE_NAME[s]}`)
    .join(", ");

/**
 * Scan yang menunggu diperiksa, untuk semua orang. Keputusan Approve atau Flag,
 * hanya untuk petugas yang memotret dan bukan yang memutuskan sendiri.
 */
export function buildAlerts(inspections: InspectionRecord[], me: string | undefined, read: Set<string>): AlertEvent[] {
  const alerts = inspections.flatMap((scan) => {
    let kind: AlertKind;
    let title: string;
    let description: string;
    const place = bySide(scan);

    if (scan.status === "To Be Reviewed") {
      kind = "REVIEW";
      const findings = SIDES.reduce((n, s) => n + scan.captures[s].defects.length, 0);
      const bent = scan.captures.REAR.lockingBars?.filter((b) => b.status === "BENGKOK").length ?? 0;
      if (findings + bent === 0 && scan.containerId) return [];
      const before = findPreviousScan(scan, inspections);
      const change = before && compareCondition(before, scan);
      const found = [findings > 0 && count(findings, "finding"), bent > 0 && count(bent, "bent locking bar")]
        .filter(Boolean)
        .join(", ");
      if (!scan.containerId) {
        title = "Container number not read";
        description = `Fill it in from the rear photo.${found && ` Also ${found}.`}`;
      } else if (before && change?.level === "worse") {
        title = `More damage than ${before.stage.toLowerCase()}`;
        description = [
          change.newFindings > 0 && count(change.newFindings, "new finding"),
          change.newlyBent > 0 && `${count(change.newlyBent, "locking bar")} newly bent`,
        ].filter(Boolean).join(", ") + `. In total ${found}.`;
      } else {
        title = `${found} to review`;
        description = [
          place && `${place[0].toUpperCase()}${place.slice(1)}.`,
          change?.level === "same" && before && `Same as ${before.stage.toLowerCase()}.`,
        ].filter(Boolean).join(" ");
      }
    } else {
      if (scan.capturedBy !== me || scan.reviewedBy === me) return [];
      kind = scan.status === "Approved" ? "APPROVED" : "FLAGGED";
      title = `Your scan was ${scan.status.toLowerCase()}`;
      description = `By ${scan.reviewedBy || "a reviewer"}.`;
    }

    const id = `${scan.id}/${kind}`;
    const at = kind === "REVIEW" ? scan.surveyedAt : scan.reviewedOn;
    return [{
      id, kind, title, at,
      inspectionId: scan.id,
      containerId: scan.containerId,
      description: `${scan.stage}. ${description}`,
      riskLevel: scan.riskLevel,
      timestamp: kind === "REVIEW" ? scan.surveyDate : scan.reviewedAt,
      by: scan.capturedBy,
      read: read.has(id),
    }];
  });
  return alerts.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
}

export async function fetchReadAlerts(): Promise<Set<string>> {
  const res = await fetch("/api/data/alerts", { cache: "no-store", headers: BACKGROUND });
  if (!res.ok) throw new Error(`Gagal memuat tanda baca alert (${res.status})`);
  const rows: { inspection_id: string; kind: AlertKind }[] = await res.json();
  return new Set(rows.map((r) => `${r.inspection_id}/${r.kind}`));
}

export async function saveReadAlerts(alerts: AlertEvent[]): Promise<boolean> {
  const res = await fetch("/api/data/alerts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ alerts: alerts.map((a) => ({ inspection_id: a.inspectionId, kind: a.kind })) }),
  }).catch(() => null);
  return Boolean(res?.ok);
}
