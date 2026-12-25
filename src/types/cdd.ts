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

export type DeploymentMode = 'Hybrid Edge-Cloud' | 'On-Premises' | 'Cloud';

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
  /** Longest side of the box in cm: the length of a scratch or crack, the width of a dent. */
  lengthCm?: number;
  /** Dent depth measured by the surveyor, in mm. It stays empty until measured; see depthEstMm for the guess. */
  depthMm?: number;
  /** Dent depth guessed from the shading in the photo, in mm. Never a measurement. */
  depthEstMm?: number;
  /** The same guess as a share of the dent's short side, as the Damage API returns it. */
  depthRelief?: number;
  /** Scratch goes through the paint to bare metal. */
  toMetal?: boolean;
  confidence: number; // 0..1
  isNewDamage: boolean;
  /** Normalized bounding box in percentage [0..100] of image dimensions */
  bbox: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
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

export interface CameraCapture {
  side: ContainerSide;
  cameraId: string;
  timestamp: string;
  imageUrl: string;
  /** Natural pixel size of imageUrl; boxes are % of this frame, so it must be shown uncropped. */
  width?: number;
  height?: number;
  defects: DefectItem[];
  /** Missing when the rust model did not check this photo. */
  rustScan?: RustScan;
  ocrBbox?: { x: number; y: number; w: number; h: number };
  isoBbox?: { x: number; y: number; w: number; h: number };
  plateBbox?: { x: number; y: number; w: number; h: number };
}

export interface InspectionRecord {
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
  contact: string;
  manager: string;
  carrierType: string;
  entryDate: string;
  surveyDate: string;
  ocrConfidence: number;
  captures: Record<ContainerSide, CameraCapture>;
  previousInspectionId?: string;
  syncStatus: 'Synced' | 'Pending' | 'Failed';
  pmsSynced: boolean;
  wmsSynced: boolean;
}

export interface AlertEvent {
  id: string;
  inspectionId: string;
  containerId: string;
  title: string;
  description: string;
  riskLevel: RiskLevel;
  timestamp: string;
  gateName: string;
  read: boolean;
}

export interface CameraStream {
  id: string;
  name: string;
  gate: string;
  angle: ContainerSide;
  rtspUrl: string;
  status: 'ONLINE' | 'DEGRADED' | 'OFFLINE';
  fps: number;
  resolution: string;
  calibrated: boolean;
  envFilter: 'Standard' | 'Low-Light IR' | 'Rain Filter' | 'Anti-Glare';
  previewImage: string;
}

export interface RateCard {
  currency: CurrencyCode;
  /** Base cost per cm2 in IDR (converted dynamically for display) */
  ratesPerCm2Idr: Record<DefectType, number>;
  /** A panel with more rust than this % is billed for its whole area. */
  rustLimitPct: number;
  severityMultiplier: Record<SeverityLevel, number>;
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

export interface IntegrationEndpoint {
  id: string;
  name: string;
  systemType: 'PMS' | 'WMS' | 'TMS' | 'Webhook';
  url: string;
  enabled: boolean;
  lastDelivery: string;
  lastStatus: number;
  events: string[];
}
