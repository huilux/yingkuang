import type Konva from "konva";

export type WatermarkTextRun = { text: string; font: string; scale: number; x: number; baseline: number };
export type WatermarkTextLayout = {
  width: number;
  height: number;
  runs: WatermarkTextRun[];
  inkHeight?: number;
  text: string;
  fontSize: number;
  overflow: boolean;
  overflowMessage?: string;
};

export function paintWatermarkText(
  context: Konva.Context | CanvasRenderingContext2D,
  layout: WatermarkTextLayout,
  color: string,
) {
  if ("setAttr" in context) {
    context.setAttr("textBaseline", "alphabetic");
    context.setAttr("textAlign", "left");
    context.setAttr("fillStyle", color);
  } else {
    context.textBaseline = "alphabetic";
    context.textAlign = "left";
    context.fillStyle = color;
  }
  for (const run of layout.runs) {
    context.save();
    context.translate(run.x, run.baseline);
    context.scale(1 / run.scale, 1 / run.scale);
    if ("setAttr" in context) context.setAttr("font", run.font);
    else context.font = run.font;
    context.fillText(run.text, 0, 0);
    context.restore();
  }
}
