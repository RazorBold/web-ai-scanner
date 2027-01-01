export type ContainerSide = 'LEFT' | 'TOP' | 'RIGHT' | 'REAR';

export type ViewMode = 'raw' | 'markers' | 'heatmap' | 'cost' | 'quad';

export type DefectType =
  | 'DENT'
  | 'DEFORMATION'
  | 'RUST'
  | 'SCRATCH'
  | 'CRACK'
  | 'HOLE'
  | 'STAIN'
  | 'SEAL_ANOMALY';

export type SeverityLevel = 'SLIGHTLY' | 'MINOR' | 'MODERATE' | 'MAJOR';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type InspectionStage = 'At Entry' | 'At Exit' | 'In Yard';

export type CaptureSource = 'Gate CCTV' | 'Gantry Portal' | 'Mobile Camera' | 'Batch Upload';

export type ReviewStatus = 'To Be Reviewed' | 'Approved' | 'Flagged';

export type CurrencyCode = 'IDR' | 'USD' | 'INR';

/** A person's decision on one finding, made in Entry vs exit. */
export interface DefectReview {
  /** Within the wear the lease or EIR allows, so no repair is required. */
  tolerated: boolean;
  /** Charged to whoever had the box (carrier or customer). */
  billable: boolean;
}

export interface DefectItem {
  /** Set once someone has decided on this finding; until then defaults apply. */
  review?: DefectReview;
  id: string;
  markerNumber: number;
  type: DefectType;
  label: string; // e.g., "RUST - MINOR", "SMALL DENT", "DENT AND RUST"
  severity: SeverityLevel;
  side: ContainerSide;
  panelSection: number; // 1 top left, 2 top right, 3 bottom left, 4 bottom right
  areaCm2: number;
  /** Worked out from the box; comes back when a measured area is cleared. */
  estimatedAreaCm2?: number;
  /** Measured by the surveyor instead of worked out from the box. */
  areaMeasured?: boolean;
  /** In cm: along the scratch when the model drew it (see line), else from the box. For a dent, its width. */
  lengthCm?: number;
  /** Dent depth measured by the surveyor, in mm. It stays empty until measured; see depthEstMm for the guess. */
  depthMm?: number;
  /** Dent depth guessed from the shading in the photo, in mm. Never a measurement. */
  depthEstMm?: number;
  /** The same guess as a share of the dent's short side, as the Damage API returns it. */
  depthRelief?: number;
  /** Scratches the model found: the line along the middle that was measured, in % of the photo. */
  line?: [number, number][];
  /** Scratch goes through the paint to bare metal. */
  toMetal?: boolean;
  confidence: number; // 0..1
  /** Drawn by a person, so there is no model confidence. */
  manual?: boolean;
  /** A hole or scratch a trial model found and nobody has confirmed yet: it has no price and is not charged. */
  unconfirmed?: boolean;
  /** Rust that covers a whole panel over the limit, billed as one finding. */
  rustPanel?: boolean;
  /** Suggested by comparing with the earlier scan; false while there is nothing to compare with. */
  isNewDamage: boolean;
  /** No earlier scan to compare with, so nobody can say yet whether this is new. */
  ageUnknown?: boolean;
  /** Why the comparison calls it old, when that is not obvious. */
  ageNote?: string;
  /** New or already there, once a person has decided. */
  age?: 'NEW' | 'EXISTING';
  /** Normalized bounding box in percentage [0..100] of image dimensions */
  bbox: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  /**
   * Outline from a segmentation model, in the same percentages as bbox. The current model
   * (container-damage-v2) only sends boxes, so this stays empty until that model is replaced.
   */
  polygon?: { x: number; y: number }[];
  /** Optional heatmap hotspot center in percentage [0..100] */
  hotspot: {
    cx: number;
    cy: number;
    r: number;
    intensity: number; // 0..1
  };
}

/** Result of the rust model for one photo. Coordinates are % of the photo. */
export interface RustScan {
  /** No container area was marked, so background counted as container. */
  wholePhoto: boolean;
  corners: [number, number][];
  thresholdPct: number;
  /** box: x1, y1, x2, y2 in 0..1 of the container side. modelPct: the model's % before a person corrected it. */
  panels: { index: number; box: [number, number, number, number]; pct: number; over: boolean; dismissed?: boolean; modelPct?: number }[];
  /** Outline of each rust spot. */
  spots: [number, number][][];
  /** A person's corrections: spots that are not rust (by index), and rust the model missed. */
  edits?: { removed: number[]; added: [number, number][][] };
}

export type LockingBarStatus = 'LURUS' | 'BENGKOK' | 'CEK MANUAL';

export interface LockingBar {
  /** Number drawn on the photo by the model; not a position. */
  photoNo: number;
  status: LockingBarStatus;
  /** What the model said, kept when a person corrects the status. */
  aiStatus: LockingBarStatus;
  curvePercent: number | null;
}

export interface CameraCapture {
  side: ContainerSide;
  cameraId: string;
  timestamp: string;
  imageUrl: string;
  /** Natural pixel size of imageUrl; boxes are % of this frame, so it must be shown uncropped. */
  width?: number;
  height?: number;
  /** Real width in view, in cm, when a calibrated CCTV camera took the picture. */
  sceneWidthCm?: number;
  defects: DefectItem[];
  /** Missing when the rust model did not check this photo. */
  rustScan?: RustScan;
  /** Rear end only, left to right. Missing when the bars were not checked. */
  lockingBars?: LockingBar[];
  ocrBbox?: { x: number; y: number; w: number; h: number };
  isoBbox?: { x: number; y: number; w: number; h: number };
  plateBbox?: { x: number; y: number; w: number; h: number };
}

export interface InspectionRecord {
  /** The rates that applied when the scan was saved. */
  rateVersionId?: string;
  id: string;
  reportNumber: string;
  containerId: string;
  isoCode: string;
  capacity: string; // e.g. "20ft", "40ft", "45ft"
  containerType: string; // e.g. "Dry", "Reefer", "Tank"
  stage: InspectionStage;
  source: CaptureSource;
  gateName: string;
  trailerPlate: string;
  hazmatStatus: string; // e.g. "N/A", "Class 3 - Flammable"
  sealStatus: 'Intact' | 'Missing' | 'Damaged' | 'Tampered' | 'N/A';
  riskLevel: RiskLevel;
  status: ReviewStatus;
  capturedBy: string;
  capturedById: string;
  /** Disimpan sendiri oleh pemindai CCTV, tanpa petugas. */
  automatic: boolean;
  /** Who approved or flagged this scan, and when; empty until then. */
  reviewedBy: string;
  reviewedAt: string;
  /** Same moment as reviewedAt, in ISO form so it can be sorted. */
  reviewedOn: string;
  entryDate: string;
  surveyDate: string;
  /** Survey time as sent by the backend, used to order scans. */
  surveyedAt: string;
  ocrConfidence: number;
  captures: Record<ContainerSide, CameraCapture>;
}

/** REVIEW waits for someone; the other two tell the person who took the photos what was decided. */
export type AlertKind = 'REVIEW' | 'APPROVED' | 'FLAGGED';

export interface AlertEvent {
  id: string;
  kind: AlertKind;
  /** When it happened, in ISO form. */
  at: string;
  inspectionId: string;
  containerId: string;
  title: string;
  description: string;
  riskLevel: RiskLevel;
  timestamp: string;
  /** Who took the photos. */
  by: string;
  read: boolean;
}

/** Area limits in cm² that decide how bad a dent or rust patch is. Up to and including the major limit is moderate. */
export interface AreaLimits {
  dentModerateCm2: number;
  dentMajorCm2: number;
  rustModerateCm2: number;
  rustMajorCm2: number;
}

export interface RateCard {
  currency: CurrencyCode;
  /** Base cost per cm2 in IDR (converted dynamically for display) */
  ratesPerCm2Idr: Record<DefectType, number>;
  severityMultiplier: Record<SeverityLevel, number>;
  areaLimits: AreaLimits;
  /** A panel with more rust than this, in %, is billed for its whole area. */
  rustLimitPct: number;
  /** Lowest price for one finding priced by area; 0 means no minimum. */
  minimumIdr: number;
  /** The depot's own tariff, not example prices. */
  official: boolean;
  /** Length and depth price lists; these replace the per-cm² price once a size is known. */
  measure: MeasureRules;
}

export interface ScratchTier {
  /** Upper bound in cm; null for the open-ended last tier, which is priced per cm. */
  upToCm: number | null;
  severity: SeverityLevel;
  paintIdr: number;
  metalIdr: number;
}

export interface DentTier {
  /** Upper bound in mm; null for the open-ended last tier. */
  upToMm: number | null;
  severity: SeverityLevel;
  action: string;
  priceIdr: number;
}

export interface MeasureRules {
  /** Scratches shorter than this are normal wear. */
  scratchMinCm: number;
  scratchTiers: ScratchTier[];
  /** Dents shallower than this are normal wear. */
  dentMinMm: number;
  dentTiers: DentTier[];
  /** Dents wider than this are at least the second tier, however shallow. */
  dentWideCm: number;
}
