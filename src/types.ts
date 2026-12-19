import type { BrandAsset, BrandOptions } from "./brand-marks";
export type FrameType = "blur" | "solid";

export type KnownMetadataKey =
  | "camera"
  | "make"
  | "model"
  | "lens"
  | "focalLength"
  | "aperture"
  | "shutter"
  | "iso"
  | "capturedAt"
  | "capturedDate"
  | "capturedTime"
  | "exposureBias"
  | "whiteBalance"
  | "meteringMode"
  | "exposureProgram"
  | "focalLength35mm"
  | "artist"
  | "copyright"
  | "fileName"
  | "dimensions"
  /** Local profile fields, never read from or written to the original EXIF. */
  | "profileName"
  | "profileCopyright"
  | "signatureImage"
  | "brandMark";

export type MetadataKey = KnownMetadataKey | `exif:${string}`;
export type PhotoMetadata = Partial<Record<MetadataKey, string>>;

export interface PhotoAsset {
  /** Native SHA-256 for this inspection. Never serialized into an authored document. */
  sourceRevision?: string;
  id: string;
  path: string;
  fileName: string;
  width: number;
  height: number;
  megapixels: number;
  thumbnailDataUrl: string;
  metadata: PhotoMetadata;
  profile?: { name: string; copyright: string; signatureDataUrl?: string; marks?: BrandAsset[] };
  overrides?: Partial<Record<MetadataKey, string>>;
  /** Normalized coordinates after EXIF orientation, rotation and automatic edge trimming. */
  crop?: PhotoCrop;
}

export interface PhotoCrop {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Clockwise degrees, -180..180; missing in legacy crop records. */
  rotation?: number;
}

export interface FrameSettings {
  canvasRatio?: number;
  type: FrameType;
  color: string;
  blur: number;
  brightness: number;
  paddingX: number;
  paddingY: number;
  radius: number;
  shadow: number;
  mountWidth?: number;
  /** Optional inset border drawn inside the photo edge in 1000-short-edge units (0..=20). */
  photoBorderWidth?: number;
  /** Optional #RRGGBB hex color for the photo inner border (defaults to #FFFFFF). */
  photoBorderColor?: string;
}

export type GraphicLayerSource = "shape" | "paletteStrip" | "vectorMark";
export type LayerSource = MetadataKey | "custom" | GraphicLayerSource;
export type RegionId = "canvas" | "top" | "bottom" | "left" | "right";

export interface RegionSettings {
  enabled: boolean;
  extra: number;
  safePadding: number;
  direction: 0 | 90 | -90;
}

export type TextAlign = "left" | "center" | "right";
export type TextOptions = {variables?:boolean;missing?:"hide"|"fallback"|"error";fallback?:string;maxWidth?:number;maxHeight?:number;minFontSize?:number;wrap?:boolean};

export type ShapeKind = "line" | "rect" | "frame" | "dot";
export interface ShapeOptions {
  kind: ShapeKind;
  fullWidth?: boolean;
  separator?: boolean;
  width: number;
  height: number;
  strokeWidth?: number;
  cornerRadius?: number;
}

export interface PaletteOptions {
  count: number;
  swatchWidth: number;
  swatchHeight: number;
  gap: number;
  cornerRadius?: number;
  borderWidth?: number;
  /** Optional fixed #RRGGBB colors; when omitted, colors are extracted live from the photo. */
  colors?: string[];
}

export type VectorMarkPreset =
  | "aperture"
  | "viewfinder"
  | "film"
  | "rangefinder"
  | "sunburst"
  | "prism"
  | "seal"
  | "frame-badge";

export type VectorPrimitive =
  | { type: "rect"; x: number; y: number; width: number; height: number; rx?: number; strokeWidth?: number }
  | { type: "circle"; cx: number; cy: number; r: number; strokeWidth?: number }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number; strokeWidth: number }
  | { type: "polygon"; points: [number, number][]; strokeWidth?: number };

export interface MarkOptions {
  preset?: VectorMarkPreset;
  width: number;
  height?: number;
  primitives?: VectorPrimitive[];
}

export interface WatermarkLayer {
  textOptions?: TextOptions;
  /** Extra tracking in em units (-0.1..=1.5), multiplied by fontSize. */
  letterSpacing?: number;
  /** Line height multiplier (0.8..=3.0, default 1.0). */
  lineHeight?: number;
  /** Multiline horizontal text alignment (default "left"). */
  textAlign?: TextAlign;
  /** Geometry for source === "shape". */
  shapeOptions?: ShapeOptions;
  /** Geometry and swatch config for source === "paletteStrip". */
  paletteOptions?: PaletteOptions;
  /** Preset or custom declarative vector primitives for source === "vectorMark". */
  markOptions?: MarkOptions;
  brandOptions?: BrandOptions;
  id: string;
  /** Selection membership only; layout rules continue to determine geometry. */
  groupId?: string;
  locked?: boolean;
  name: string;
  source: LayerSource;
  customValue: string;
  region: RegionId;
  x: number;
  y: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700;
  color: string;
  opacity: number;
  rotation: 0 | 90 | -90;
  visible: boolean;
}

export interface EditorDocument {
  version: 1;
  frame: FrameSettings;
  regions: Record<Exclude<RegionId, "canvas">, RegionSettings>;
  layers: WatermarkLayer[];
  /** Equal edge gaps are recomputed for each photo's geometry and text. */
  distributions?: DistributionRule[];
  alignments?: AlignmentRule[];
}

export type DistributionRange = { gap?: number; reference: RegionId | "photo"; ratio: number; anchor: number };
export type DistributionSection = Pick<DistributionRange, "reference" | "ratio"> & { layerIds: string[] };
export type DistributionRule = {
  axis: "x" | "y";
  layerIds: string[];
  range?: DistributionRange;
  /** Center and original extent in canvas fractions after releasing the fixed range. */
  free?: { anchor: number; span: number; gap?: number };
  /** Manual corrections after positioning the complete row, in layerIds order. */
  offsets?: number[];
  /** Disjoint, contiguous groups with their own target extent inside this row. */
  sections?: DistributionSection[];
};

export type AlignmentRule = {
  inset?: number;
  /** Proportion of the available row width, excluding its outer insets. */
  maxWidthRatio?: number;
  /** After a manual move, retain the row width budget and gap without positioning it. */
  fitOnlyGap?: number;
  /** Share the start of a preceding row when the aligned row fits. */
  alignStartTo?: string;
  action: "left" | "center-x" | "right" | "top" | "center-y" | "bottom" | "third-1" | "third-2" | "quarter-1" | "quarter-2" | "quarter-3" | "fifth-1" | "fifth-2" | "fifth-3" | "fifth-4";
  reference: RegionId | "photo" | "selection";
  layerIds: string[];
};

export type TemplateCategory =
  | "minimal"
  | "blur"
  | "film"
  | "editorial"
  | "dark"
  | "social"
  | "custom";

export interface TemplateRecord {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  cover: string;
  layouts: {
    landscape?: EditorDocument;
    portrait?: EditorDocument;
  };
  updatedAt: number;
  category?: TemplateCategory;
  tags?: string[];
  author?: string;
  sourceId?: string;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasGeometry {
  width: number;
  height: number;
  photo: Rect;
  regions: Record<RegionId, Rect>;
}

export interface ExportSettings {
  targetKb?:number;
  minQuality?:number;
  directory: string;
  format: "jpeg" | "png";
  quality: number;
  size: "original" | "long-edge" | "exact";
  width?:number;
  height?:number;
  longEdge: number;
  noUpscale: boolean;
  metadata: "none" | "basic" | "supported";
  includeGps: boolean;
  range: "current" | "selected" | "all";
  suffix: string;
  suffixMode?: "custom" | "template";
  collision: "number" | "skip";
  pngCompression: "fast" | "standard" | "small";
}

export interface ExportProgress {
  runId?:string;
  outcome?:"succeeded"|"failed"|"skipped";
  current: number;
  completed: number;
  total: number;
  fileName: string;
  succeeded: number;
  failed: number;
  skipped: number;
  stage: "preflight" | "preparing" | "rendering" | "encoding" | "metadata" | "finishing" | "completed-item";
}

export interface ExportSummary {
  elapsedMs: number;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  cancelled: boolean;
  outputDirectory: string;
  failures: Array<{ fileName: string; path: string; reason: string }>;
  warnings: string[];
}

export interface ExportPreflight {
  changedSources?: string[];
  ready: boolean;
  total: number;
  estimatedPixels: number;
  largestWidth: number;
  largestHeight: number;
  largestFileName: string;
  errors: string[];
  warnings: string[];
}
