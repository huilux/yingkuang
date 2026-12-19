import vectorMarksData from "./data/vector-marks.json" with { type: "json" };
import type {
  GraphicLayerSource,
  MarkOptions,
  PaletteOptions,
  ShapeOptions,
  VectorMarkPreset,
  VectorPrimitive,
  WatermarkLayer,
} from "./types";

export const graphicLayerSources: readonly GraphicLayerSource[] = ["shape", "paletteStrip", "vectorMark"];
const graphicSourceSet = new Set<string>(graphicLayerSources);

export function isGraphicSource(source: string): source is GraphicLayerSource {
  return graphicSourceSet.has(source);
}

/** Layers that render non-text visuals (no font loading or text variable expansion). */
export function isNonTextSource(source: string): source is GraphicLayerSource | "signatureImage" {
  return source === "signatureImage" || graphicSourceSet.has(source);
}

export const defaultShapeOptions = (): ShapeOptions => ({
  kind: "line",
  width: 240,
  height: 2,
  strokeWidth: 2,
  cornerRadius: 0,
});

export const defaultPaletteOptions = (): PaletteOptions => ({
  count: 5,
  swatchWidth: 44,
  swatchHeight: 16,
  gap: 8,
  cornerRadius: 2,
  borderWidth: 0,
});

export const defaultMarkOptions = (): MarkOptions => ({
  preset: "aperture",
  width: 48,
});

export const vectorMarkPresets = Object.entries(
  vectorMarksData as Record<VectorMarkPreset, { label: string; primitives: VectorPrimitive[] }>,
).map(([id, entry]) => ({
  id: id as VectorMarkPreset,
  label: entry.label,
  primitives: entry.primitives,
}));

const vectorMarkMap = new Map<string, VectorPrimitive[]>(
  vectorMarkPresets.map((item) => [item.id, item.primitives]),
);

export function resolveMarkPrimitives(options?: MarkOptions): VectorPrimitive[] {
  if (options?.primitives?.length) return options.primitives;
  const preset = options?.preset ?? "aperture";
  return vectorMarkMap.get(preset) ?? vectorMarkMap.get("aperture")!;
}

export function effectiveShapeOptions(layer: Pick<WatermarkLayer, "shapeOptions">): Required<ShapeOptions> {
  const base = defaultShapeOptions();
  const s = layer.shapeOptions;
  return {
    kind: s?.kind ?? base.kind,
    fullWidth: s?.fullWidth ?? false,
    separator: s?.separator ?? false,
    width: s?.width ?? base.width,
    height: s?.height ?? base.height,
    strokeWidth: s?.strokeWidth ?? base.strokeWidth ?? 2,
    cornerRadius: s?.cornerRadius ?? base.cornerRadius ?? 0,
  };
}

export function effectivePaletteOptions(layer: Pick<WatermarkLayer, "paletteOptions">): PaletteOptions {
  const base = defaultPaletteOptions();
  const p = layer.paletteOptions;
  return {
    count: p?.count ?? base.count,
    swatchWidth: p?.swatchWidth ?? base.swatchWidth,
    swatchHeight: p?.swatchHeight ?? base.swatchHeight,
    gap: p?.gap ?? base.gap,
    cornerRadius: p?.cornerRadius ?? base.cornerRadius ?? 2,
    borderWidth: p?.borderWidth ?? base.borderWidth ?? 0,
    ...(p?.colors ? { colors: p.colors } : {}),
  };
}

export function effectiveMarkOptions(layer: Pick<WatermarkLayer, "markOptions">): {
  preset?: VectorMarkPreset;
  width: number;
  height: number;
  primitives: VectorPrimitive[];
} {
  const m = layer.markOptions;
  const width = m?.width ?? 48;
  const height = m?.height ?? width;
  return {
    preset: m?.preset ?? (m?.primitives?.length ? undefined : "aperture"),
    width,
    height,
    primitives: resolveMarkPrimitives(m),
  };
}

export function graphicLayerDimensions(
  layer: Pick<WatermarkLayer, "source" | "shapeOptions" | "paletteOptions" | "markOptions">,
): { width: number; height: number } {
  if (layer.source === "shape") {
    const s = effectiveShapeOptions(layer);
    return { width: s.width, height: s.height };
  }
  if (layer.source === "paletteStrip") {
    const p = effectivePaletteOptions(layer);
    return {
      width: p.count * p.swatchWidth + Math.max(0, p.count - 1) * p.gap,
      height: p.swatchHeight,
    };
  }
  if (layer.source === "vectorMark") {
    const m = effectiveMarkOptions(layer);
    return { width: m.width, height: m.height };
  }
  return { width: 0, height: 0 };
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const bounded = (value: unknown, max: number, min = 0): value is number =>
  finite(value) && value >= min && value <= max;
const hexColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

export function isValidShapeOptions(value: unknown): value is ShapeOptions {
  if (!record(value)) return false;
  return (
    (value.kind === "line" || value.kind === "rect" || value.kind === "frame" || value.kind === "dot") &&
    (value.kind !== "dot" || (!value.fullWidth && value.width === value.height)) &&
    (value.separator===undefined || typeof value.separator==="boolean") &&
    (value.fullWidth===undefined || typeof value.fullWidth==="boolean") &&
    bounded(value.width, value.fullWidth?30000:2000, 1) &&
    bounded(value.height, 2000, 1) &&
    (value.strokeWidth === undefined || bounded(value.strokeWidth, 40, 0.5)) &&
    (value.cornerRadius === undefined || bounded(value.cornerRadius, 200, 0))
  );
}

export function isValidPaletteOptions(value: unknown): value is PaletteOptions {
  if (!record(value)) return false;
  if (
    typeof value.count !== "number" ||
    !Number.isInteger(value.count) ||
    value.count < 3 ||
    value.count > 8 ||
    !bounded(value.swatchWidth, 200, 8) ||
    !bounded(value.swatchHeight, 120, 4) ||
    !bounded(value.gap, 60, 0) ||
    (value.cornerRadius !== undefined && !bounded(value.cornerRadius, 60, 0)) ||
    (value.borderWidth !== undefined && !bounded(value.borderWidth, 6, 0))
  ) {
    return false;
  }
  if (value.colors !== undefined) {
    if (!Array.isArray(value.colors) || value.colors.length < 3 || value.colors.length > 8) return false;
    if (!value.colors.every(hexColor)) return false;
  }
  return true;
}

export function isValidVectorPrimitive(value: unknown): value is VectorPrimitive {
  if (!record(value) || typeof value.type !== "string") return false;
  const validStroke = (v: unknown) => v === undefined || bounded(v, 24, 0.5);
  if (value.type === "rect") {
    return (
      bounded(value.x, 100, 0) &&
      bounded(value.y, 100, 0) &&
      bounded(value.width, 100, 0.5) &&
      bounded(value.height, 100, 0.5) &&
      (value.rx === undefined || bounded(value.rx, 50, 0)) &&
      validStroke(value.strokeWidth)
    );
  }
  if (value.type === "circle") {
    return (
      bounded(value.cx, 100, 0) &&
      bounded(value.cy, 100, 0) &&
      bounded(value.r, 50, 0.5) &&
      validStroke(value.strokeWidth)
    );
  }
  if (value.type === "line") {
    return (
      bounded(value.x1, 100, 0) &&
      bounded(value.y1, 100, 0) &&
      bounded(value.x2, 100, 0) &&
      bounded(value.y2, 100, 0) &&
      bounded(value.strokeWidth, 24, 0.5)
    );
  }
  if (value.type === "polygon") {
    if (!Array.isArray(value.points) || value.points.length < 3 || value.points.length > 16) return false;
    return (
      value.points.every(
        (pt) => Array.isArray(pt) && pt.length === 2 && bounded(pt[0], 100, 0) && bounded(pt[1], 100, 0),
      ) && validStroke(value.strokeWidth)
    );
  }
  return false;
}

export function isValidMarkOptions(value: unknown): value is MarkOptions {
  if (!record(value)) return false;
  if (!bounded(value.width, 600, 8)) return false;
  if (value.height !== undefined && !bounded(value.height, 600, 8)) return false;
  if (value.preset !== undefined && (typeof value.preset !== "string" || !vectorMarkMap.has(value.preset))) {
    return false;
  }
  if (value.primitives !== undefined) {
    if (!Array.isArray(value.primitives) || value.primitives.length === 0 || value.primitives.length > 24) {
      return false;
    }
    if (!value.primitives.every(isValidVectorPrimitive)) return false;
  }
  return true;
}

type PaintContext = {
  getTransform?: () => DOMMatrix;
  save: () => void;
  restore: () => void;
  beginPath: () => void;
  closePath: () => void;
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  arc: (x: number, y: number, r: number, start: number, end: number) => void;
  roundRect: (x: number, y: number, w: number, h: number, r: number) => void;
  fill: () => void;
  stroke: () => void;
  scale?: (x: number, y: number) => void;
  setAttr?: (key: string, value: unknown) => void;
  fillStyle?: string | CanvasGradient | CanvasPattern;
  strokeStyle?: string | CanvasGradient | CanvasPattern;
  lineWidth?: number;
  lineCap?: CanvasLineCap;
  lineJoin?: CanvasLineJoin;
};

function setCtx(ctx: PaintContext, props: { fill?: string; stroke?: string; lineWidth?: number; lineCap?: CanvasLineCap; lineJoin?: CanvasLineJoin }) {
  if (ctx.setAttr) {
    if (props.fill !== undefined) ctx.setAttr("fillStyle", props.fill);
    if (props.stroke !== undefined) ctx.setAttr("strokeStyle", props.stroke);
    if (props.lineWidth !== undefined) ctx.setAttr("lineWidth", props.lineWidth);
    if (props.lineCap !== undefined) ctx.setAttr("lineCap", props.lineCap);
    if (props.lineJoin !== undefined) ctx.setAttr("lineJoin", props.lineJoin);
  } else {
    if (props.fill !== undefined) ctx.fillStyle = props.fill;
    if (props.stroke !== undefined) ctx.strokeStyle = props.stroke;
    if (props.lineWidth !== undefined) ctx.lineWidth = props.lineWidth;
    if (props.lineCap !== undefined) ctx.lineCap = props.lineCap;
    if (props.lineJoin !== undefined) ctx.lineJoin = props.lineJoin;
  }
}

export const defaultFallbackPalette = ["#2A363B", "#566E7A", "#8FA3AD", "#C4B49A", "#E6DEC8", "#3B4A52", "#9D8468", "#D9D2C5"];

export function resolvePaletteColors(options: PaletteOptions, extracted?: readonly string[]): string[] {
  const source = options.colors?.length ? options.colors : extracted?.length ? extracted : defaultFallbackPalette;
  const out: string[] = [];
  for (let i = 0; i < options.count; i++) {
    out.push(source[i % source.length] ?? defaultFallbackPalette[i % defaultFallbackPalette.length]!);
  }
  return out;
}

/** Paint any graphic layer at local (0, 0)..(width, height) in world coordinates. */
export function paintGraphicLayer(
  ctx: PaintContext,
  layer: Pick<WatermarkLayer, "source" | "color" | "shapeOptions" | "paletteOptions" | "markOptions">,
  paletteColors?: readonly string[],
  outputScale?: number,
) {
  if (layer.source === "shape") {
    const s = effectiveShapeOptions(layer);
    const r = Math.min(s.cornerRadius, s.width / 2, s.height / 2);
    if (s.kind === "dot") {
      // Keep the typographic advance in design units. Only the ink has a
      // two-pixel floor, measured after the camera / thumbnail transform.
      const transform = ctx.getTransform?.();
      const scale = outputScale ?? (transform ? Math.hypot(transform.a, transform.b) : 1);
      const radius = Math.max(s.width / 2, 1 / (scale || 1));
      setCtx(ctx, { fill: layer.color });
      ctx.beginPath();
      ctx.arc(s.width / 2, s.height / 2, radius, 0, 2 * Math.PI);
      ctx.fill();
      return;
    }
    if (s.kind === "frame") {
      const sw = Math.min(s.strokeWidth, s.width / 2, s.height / 2);
      setCtx(ctx, { stroke: layer.color, lineWidth: sw, lineJoin: "round" });
      ctx.beginPath();
      ctx.roundRect(sw / 2, sw / 2, Math.max(0, s.width - sw), Math.max(0, s.height - sw), Math.max(0, r - sw / 2));
      ctx.stroke();
    } else {
      setCtx(ctx, { fill: layer.color });
      ctx.beginPath();
      ctx.roundRect(0, 0, s.width, s.height, r);
      ctx.fill();
    }
    return;
  }

  if (layer.source === "paletteStrip") {
    const p = effectivePaletteOptions(layer);
    const colors = resolvePaletteColors(p, paletteColors);
    const r = Math.min(p.cornerRadius ?? 2, p.swatchWidth / 2, p.swatchHeight / 2);
    const bw = p.borderWidth ?? 0;
    for (let i = 0; i < p.count; i++) {
      const x = i * (p.swatchWidth + p.gap);
      setCtx(ctx, { fill: colors[i]! });
      ctx.beginPath();
      ctx.roundRect(x, 0, p.swatchWidth, p.swatchHeight, r);
      ctx.fill();
      if (bw > 0) {
        const clampedBw = Math.min(bw, p.swatchWidth / 2, p.swatchHeight / 2);
        setCtx(ctx, { stroke: layer.color, lineWidth: clampedBw });
        ctx.beginPath();
        ctx.roundRect(
          x + clampedBw / 2,
          clampedBw / 2,
          Math.max(0, p.swatchWidth - clampedBw),
          Math.max(0, p.swatchHeight - clampedBw),
          Math.max(0, r - clampedBw / 2),
        );
        ctx.stroke();
      }
    }
    return;
  }

  if (layer.source === "vectorMark") {
    const m = effectiveMarkOptions(layer);
    const sx = m.width / 100;
    const sy = m.height / 100;
    const avgScale = (sx + sy) / 2;
    for (const prim of m.primitives) {
      if (prim.type === "rect") {
        const x = prim.x * sx;
        const y = prim.y * sy;
        const w = prim.width * sx;
        const h = prim.height * sy;
        const r = Math.min((prim.rx ?? 0) * avgScale, w / 2, h / 2);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        if (prim.strokeWidth !== undefined) {
          setCtx(ctx, { stroke: layer.color, lineWidth: prim.strokeWidth * avgScale, lineJoin: "round" });
          ctx.stroke();
        } else {
          setCtx(ctx, { fill: layer.color });
          ctx.fill();
        }
      } else if (prim.type === "circle") {
        const cx = prim.cx * sx;
        const cy = prim.cy * sy;
        const r = prim.r * avgScale;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (prim.strokeWidth !== undefined) {
          setCtx(ctx, { stroke: layer.color, lineWidth: prim.strokeWidth * avgScale });
          ctx.stroke();
        } else {
          setCtx(ctx, { fill: layer.color });
          ctx.fill();
        }
      } else if (prim.type === "line") {
        setCtx(ctx, { stroke: layer.color, lineWidth: prim.strokeWidth * avgScale, lineCap: "round" });
        ctx.beginPath();
        ctx.moveTo(prim.x1 * sx, prim.y1 * sy);
        ctx.lineTo(prim.x2 * sx, prim.y2 * sy);
        ctx.stroke();
      } else if (prim.type === "polygon" && prim.points.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(prim.points[0]![0] * sx, prim.points[0]![1] * sy);
        for (let i = 1; i < prim.points.length; i++) {
          ctx.lineTo(prim.points[i]![0] * sx, prim.points[i]![1] * sy);
        }
        ctx.closePath();
        if (prim.strokeWidth !== undefined) {
          setCtx(ctx, { stroke: layer.color, lineWidth: prim.strokeWidth * avgScale, lineJoin: "round" });
          ctx.stroke();
        } else {
          setCtx(ctx, { fill: layer.color });
          ctx.fill();
        }
      }
    }
  }
}
