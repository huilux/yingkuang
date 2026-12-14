import { fontMetricsRevision, previewFontFamily, previewFontRuns } from "./font-library";
import { graphicLayerDimensions, isGraphicSource } from "./layer-graphics";
import type { WatermarkLayer } from "./types";
import type Konva from "konva";
import { signatureLayout } from "./personal-profile";

export type WatermarkTextRun = { text: string; font: string; scale: number; x: number; baseline: number };
export type WatermarkTextLayout = { width: number; height: number; runs: WatermarkTextRun[]; text: string; fontSize: number; overflow: boolean };
let context: CanvasRenderingContext2D | null;
let probe: HTMLCanvasElement | undefined;
let probeContext: CanvasRenderingContext2D | null;
const inkCenters = new Map<string, number>();

function inkBaseline(font: string, text: string, metrics: TextMetrics, scale: number) {
  const key = JSON.stringify([fontMetricsRevision(), font, text, scale]);
  const cached = inkCenters.get(key);
  if (cached !== undefined) return cached;
  let middle = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / (2 * scale);
  const left = Math.ceil(Math.max(0, metrics.actualBoundingBoxLeft) / scale) + 2;
  const baseline = Math.ceil(metrics.actualBoundingBoxAscent / scale) + 2;
  const width = Math.ceil(Math.max(metrics.width, metrics.actualBoundingBoxRight) / scale) + left + 2;
  const height = Math.ceil((metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) / scale) + 4;
  // Probe full runs in tiles: preserve shaping and pixel precision even for
  // long captions, while keeping each scratch allocation below two million pixels.
  if (text.trim() && Number.isFinite(width * height) && width > 0 && height > 4) {
    probe ??= document.createElement("canvas");
    probeContext ??= probe.getContext("2d", { willReadFrequently: true });
    if (probeContext) {
      const tileHeight = Math.min(height, 1024);
      const tileWidth = Math.min(width, 8192, Math.floor(2_000_000 / tileHeight));
      let first = Infinity, last = -1, faintFirst = Infinity, faintLast = -1;
      for (let top = 0; top < height; top += tileHeight) for (let start = 0; start < width; start += tileWidth) {
        probe.width = Math.min(tileWidth, width - start); probe.height = Math.min(tileHeight, height - top);
        probeContext.font = font;
        probeContext.textBaseline = "alphabetic";
        probeContext.textAlign = "left";
        probeContext.fillStyle = "#fff";
        probeContext.scale(1 / scale, 1 / scale);
        probeContext.fillText(text, (left - start) * scale, (baseline - top) * scale);
        const pixels = probeContext.getImageData(0, 0, probe.width, probe.height).data;
        for (let y = 0; y < probe.height; y++) for (let x = 0; x < probe.width; x++) {
          const alpha = pixels[(y * probe.width + x) * 4 + 3];
          if (alpha > 0) { faintFirst = Math.min(faintFirst, top + y); faintLast = Math.max(faintLast, top + y); }
          if (alpha > 32) { first = Math.min(first, top + y); last = Math.max(last, top + y); break; }
        }
      }
      if (last < 0) { first = faintFirst; last = faintLast; }
      if (last >= 0) middle = baseline - (first + last + 1) / 2;
    }
  }
  if (inkCenters.size >= 512) inkCenters.delete(inkCenters.keys().next().value!);
  inkCenters.set(key, middle);
  return middle;
}

/** Center actual glyph ink in each line, independently of a fallback face's ascent. */
export function layoutWatermarkText(
  layer: Pick<WatermarkLayer, "fontFamily" | "fontSize" | "fontWeight"> &
    Partial<
      Pick<
        WatermarkLayer,
        "source" | "textOptions" | "letterSpacing" | "lineHeight" | "textAlign" | "shapeOptions" | "paletteOptions" | "markOptions"
      >
    >,
  original: string,
): WatermarkTextLayout {
  if (layer.source && isGraphicSource(layer.source)) {
    const dims = graphicLayerDimensions(layer as Pick<WatermarkLayer, "source" | "shapeOptions" | "paletteOptions" | "markOptions">);
    return { width: dims.width, height: dims.height, runs: [], text: "", fontSize: layer.fontSize, overflow: false };
  }
  const text=original.replace(/\r\n?/g,"\n");
  if (!text.trim()) return { width: 0, height: 0, runs: [], text:"",fontSize:layer.fontSize,overflow:false };
  if (layer.source === "signatureImage") return {...signatureLayout(layer.fontSize,text),text,fontSize:layer.fontSize,overflow:false};
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("无法测量水印文字");
  context.textBaseline="alphabetic";context.textAlign="left";
  const trackingRatio = layer.letterSpacing ?? 0;
  const hasTracking = Math.abs(trackingRatio) >= 1e-6;
  const lineHeightMult = layer.lineHeight ?? 1;
  const textAlign = layer.textAlign ?? "left";
  const measure=(line:string,size:number)=>{
    const fontRuns = previewFontRuns(layer.fontFamily,line);
    if (!hasTracking) {
      return fontRuns.reduce((width,run)=>{
        const scale=Math.max(1,1024/size);context!.font=`${layer.fontWeight} ${size*scale}px ${previewFontFamily(run.family)}`;
        return width+context!.measureText(run.text).width/scale;
      },0);
    }
    const scale = Math.max(1, 1024 / size);
    const tracking = trackingRatio * size;
    const totalChars = fontRuns.reduce((sum, run) => sum + [...run.text].length, 0);
    let charIndex = 0;
    let width = 0;
    for (const run of fontRuns) {
      context!.font = `${layer.fontWeight} ${size * scale}px ${previewFontFamily(run.family)}`;
      for (const ch of [...run.text]) {
        width += context!.measureText(ch).width / scale;
        if (++charIndex < totalChars) width += tracking;
      }
    }
    return Math.max(0, width);
  };
  let fontSize=layer.fontSize,lines=text.split("\n");
  const maximum=(layer.textOptions?.maxWidth??0)*10;
  if(maximum>0 && layer.textOptions?.wrap) {
    const Segmenter=(Intl as unknown as {Segmenter?:new(locale:undefined,options:{granularity:"grapheme"})=>{segment:(value:string)=>Iterable<{segment:string}>}}).Segmenter;
    const segmenter=Segmenter?new Segmenter(undefined,{granularity:"grapheme"}):undefined;
    lines=lines.flatMap(line=>{
      const result:string[]=[];let current="";
      const characters=segmenter?[...segmenter.segment(line)].map(item=>item.segment):[...line];
      for(const character of characters){if(current&&measure(current+character,fontSize)>maximum){result.push(current);current=character;}else current+=character;}
      result.push(current);return result;
    });
  }else if(maximum>0){
    const width=Math.max(...lines.map(line=>measure(line,fontSize)));
    if(width>maximum)fontSize=Math.max(Math.min(layer.fontSize,layer.textOptions?.minFontSize??8),layer.fontSize*maximum/width);
  }
  const scale=Math.max(1,1024/fontSize);
  const lineStep = fontSize * lineHeightMult;
  const tracking = trackingRatio * fontSize;
  const lineEntries: Array<{ runs: WatermarkTextRun[]; width: number }> = [];
  let width=0;
  lines.forEach((line,index)=>{
    const lineRuns: WatermarkTextRun[] = [];
    const fontRuns = previewFontRuns(layer.fontFamily, line);
    let x=0;
    if (!hasTracking) {
      for(const run of fontRuns){
        const font=`${layer.fontWeight} ${fontSize*scale}px ${previewFontFamily(run.family)}`;
        context!.font=font;const metrics=context!.measureText(run.text);
        lineRuns.push({text:run.text,font,scale,x,baseline:(index+.5)*lineStep+inkBaseline(font,run.text,metrics,scale)});
        x+=metrics.width/scale;
      }
    } else {
      const totalChars = fontRuns.reduce((sum, run) => sum + [...run.text].length, 0);
      let charIndex = 0;
      for (const run of fontRuns) {
        const font = `${layer.fontWeight} ${fontSize * scale}px ${previewFontFamily(run.family)}`;
        context!.font = font;
        const runMetrics = context!.measureText(run.text);
        const baseline = (index + 0.5) * lineStep + inkBaseline(font, run.text, runMetrics, scale);
        for (const ch of [...run.text]) {
          const charMetrics = context!.measureText(ch);
          lineRuns.push({ text: ch, font, scale, x, baseline });
          x += charMetrics.width / scale;
          if (++charIndex < totalChars) x += tracking;
        }
      }
    }
    const lineWidth = Math.max(0, x);
    lineEntries.push({ runs: lineRuns, width: lineWidth });
    width=Math.max(width, lineWidth);
  });
  const runs: WatermarkTextRun[] = [];
  for (const entry of lineEntries) {
    const shift =
      textAlign === "center" ? (width - entry.width) / 2
      : textAlign === "right" ? width - entry.width
      : 0;
    for (const run of entry.runs) {
      runs.push(shift ? { ...run, x: run.x + shift } : run);
    }
  }
  return {width,height:lines.length*lineStep,runs,text:lines.join("\n"),fontSize,overflow:lines.length>40 || maximum>0&&width>maximum+.05};
}

export function paintWatermarkText(context: Konva.Context | CanvasRenderingContext2D, layout: WatermarkTextLayout, color: string) {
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
