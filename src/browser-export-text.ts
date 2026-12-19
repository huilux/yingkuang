import { minimumDotDiameter, outputDimensions } from "./export-workflow";
import { type OutputLayout, layoutIssues, resolveDocumentLayout } from "./document-layout";
import { isBrandImage } from "./brand-marks";
import { cellOutputWidth, type Cell } from "./collage/geometry";
import { calculateGeometry, resolveLayerContent } from "./editor-model";
import { isVisible } from "./canvas-camera";
import { isNonTextSource } from "./layer-graphics";
import { measureWatermarkText } from "./watermark-text";
import type { EditorDocument, PhotoAsset, ExportSettings } from "./types";

/** Call after loading fonts and applying the final export aspect ratio.
 * Never feed one evaluated layout back as the authored input of another.
 */
export function prepareExportDocument(
  authored: EditorDocument,
  photo: PhotoAsset,
  settings?: ExportSettings,
) {
  const output = settings
    ? { width: outputDimensions(photo, authored, settings).width, dotDiameter: minimumDotDiameter(settings) }
    : undefined;
  return prepareAtSize(authored, photo, output);
}

export function prepareCellDocument(
  authored: EditorDocument,
  photo: PhotoAsset,
  cell: Cell,
  caption: number,
  settings: ExportSettings,
) {
  const width = cellOutputWidth(cell, caption, calculateGeometry(photo, authored));
  return prepareAtSize(authored, photo, { width, dotDiameter: minimumDotDiameter(settings) });
}

function prepareAtSize(authored: EditorDocument, photo: PhotoAsset, output?: OutputLayout) {
  const layout = resolveDocumentLayout(authored, photo, measureWatermarkText, output);
  return freezeExportText(layout, photo, true, output);
}

/** Freeze evaluated text and measured font sizes; native receives ordinary text. */
export function freezeExportText(
  document: EditorDocument,
  photo: PhotoAsset,
  freezeContent = false,
  output?: OutputLayout,
): EditorDocument & { inkPairs?: [string, string][] } {
  const layers = document.layers.map((layer) => {
    if (
      isNonTextSource(layer.source) ||
      !isVisible(layer, document.regions) ||
      (!layer.textOptions && !freezeContent)
    )
      return layer;
    const content = resolveLayerContent(layer, photo);
    if (isBrandImage(layer.source, content.text)) return layer;
    if (content.issues.length) throw new Error(`${layer.name}：${content.issues.join("；")}`);
    const layout = measureWatermarkText(layer, content.text);
    if (layout.overflowMessage) throw new Error(`${layer.name}：${layout.overflowMessage}`);
    const result = {
      ...layer,
      source: "custom" as const,
      customValue: layout.text,
      fontSize: layout.fontSize,
    };
    delete result.textOptions;
    delete result.brandOptions;
    return result;
  });
  const inkPairs: [string, string][] = [];
  const [issue] = layoutIssues(document, photo, measureWatermarkText, output, inkPairs);
  if (issue) throw new Error(issue.message);
  return { ...document, layers, ...(inkPairs.length ? { inkPairs } : {}) };
}
