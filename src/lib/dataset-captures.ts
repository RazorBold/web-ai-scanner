import { CameraCapture, ContainerSide, DefectItem, SeverityLevel } from '@/types/cdd';
import { DATASET_IMAGES, DatasetKey } from '@/lib/dataset-images.generated';

/**
 * Turns a labelled dataset photo into a CameraCapture.
 *
 * The boxes are the dataset's own labels. What the dataset does not carry is
 * estimated here and should be read as illustrative: physical area (from an
 * assumed field of view), severity (from that area), and model confidence.
 */

// Assumed real-world width of the scene in each kind of photo, in cm.
// Portal line scans show the whole 40ft unit plus cab; close-ups show ~3 m.
const SCENE_WIDTH_CM = { scan: 1600, closeUp: 300 } as const;

const SEVERITY_WORD: Record<SeverityLevel, string> = {
  SLIGHTLY: 'light',
  MINOR: 'minor',
  MODERATE: 'moderate',
  MAJOR: 'major',
};

function dentSeverity(cm2: number): SeverityLevel {
  if (cm2 < 600) return 'MINOR';
  if (cm2 < 2500) return 'MODERATE';
  return 'MAJOR';
}

function rustSeverity(cm2: number): SeverityLevel {
  if (cm2 < 800) return 'SLIGHTLY';
  if (cm2 < 3000) return 'MODERATE';
  return 'MAJOR';
}

const INTENSITY: Record<SeverityLevel, number> = { SLIGHTLY: 0.6, MINOR: 0.7, MODERATE: 0.84, MAJOR: 0.95 };

type Box = { x: number; y: number; w: number; h: number };

export interface DatasetCaptureOptions {
  cameraId: string;
  timestamp: string;
  /** Marker numbers continue across the four sides of one inspection. */
  firstMarker: number;
  /** Indexes (in label order) of boxes to flag as damage that was not there before. */
  newDamage?: number[];
  /** Indexes to leave out — used to rebuild an earlier baseline scan. */
  omit?: number[];
  ocrBbox?: Box;
  isoBbox?: Box;
  plateBbox?: Box;
}

export function captureFromDataset(key: DatasetKey, side: ContainerSide, opts: DatasetCaptureOptions): CameraCapture {
  const img = DATASET_IMAGES[key];
  const aspect = img.width / img.height;
  const sceneW = aspect > 2.5 ? SCENE_WIDTH_CM.scan : SCENE_WIDTH_CM.closeUp;
  const sceneH = sceneW / aspect;
  const omit = new Set(opts.omit ?? []);
  const fresh = new Set(opts.newDamage ?? []);

  let marker = opts.firstMarker;
  const defects: DefectItem[] = [];
  img.boxes.forEach((b, i) => {
    if (omit.has(i)) return;
    const areaCm2 = Math.round((b.w / 100) * sceneW * (b.h / 100) * sceneH * 10) / 10;
    const isDent = b.cls === 'deformation';
    const severity = isDent ? dentSeverity(areaCm2) : rustSeverity(areaCm2);
    const cx = b.x + b.w / 2;
    defects.push({
      id: `${key}-${i}`,
      markerNumber: marker++,
      type: isDent ? 'DENT' : 'RUST',
      label: `${isDent ? 'Dent' : 'Rust'}, ${SEVERITY_WORD[severity]}`,
      severity,
      side,
      panelSection: Math.min(6, Math.max(1, Math.ceil(cx / (100 / 6)))),
      areaCm2,
      lengthCm: Math.round(Math.max((b.w / 100) * sceneW, (b.h / 100) * sceneH) * 10) / 10,
      confidence: 0.84 + ((i * 37) % 14) / 100,
      isNewDamage: fresh.has(i),
      bbox: { x: b.x, y: b.y, w: b.w, h: b.h },
      hotspot: {
        cx,
        cy: b.y + b.h / 2,
        r: Math.min(12, Math.max(2.5, Math.max(b.w, b.h) * 0.9)),
        intensity: INTENSITY[severity],
      },
    });
  });

  return {
    side,
    cameraId: opts.cameraId,
    timestamp: opts.timestamp,
    imageUrl: img.url,
    width: img.width,
    height: img.height,
    defects,
    ocrBbox: opts.ocrBbox,
    isoBbox: opts.isoBbox,
    plateBbox: opts.plateBbox,
  };
}

/** Builds all four sides, numbering markers continuously LEFT → TOP → RIGHT → REAR. */
export function capturesFromDataset(
  sides: Record<ContainerSide, { key: DatasetKey } & Omit<DatasetCaptureOptions, 'firstMarker'>>
): Record<ContainerSide, CameraCapture> {
  const order: ContainerSide[] = ['LEFT', 'TOP', 'RIGHT', 'REAR'];
  const result = {} as Record<ContainerSide, CameraCapture>;
  let next = 1;
  for (const side of order) {
    const { key, ...opts } = sides[side];
    const cap = captureFromDataset(key, side, { ...opts, firstMarker: next });
    next += cap.defects.length;
    result[side] = cap;
  }
  return result;
}

export const DATASET_CREDIT = {
  name: 'container-damage dataset',
  author: 'Roboflow Universe user "containernumbers"',
  url: 'https://universe.roboflow.com/containernumbers/container-damage-wkmvj',
  license: 'CC BY 4.0',
};
