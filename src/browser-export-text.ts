import { isBrandImage } from "./brand-marks";
import { resolveLayerContent } from "./editor-model";
import { isVisible } from "./canvas-camera";
import { isNonTextSource } from "./layer-graphics";
import { layoutWatermarkText } from "./watermark-text";
import type { EditorDocument, PhotoAsset } from "./types";

/** Freeze evaluated text and measured font sizes; native receives ordinary text. */
export function freezeExportText(
  document: EditorDocument,
  photo: PhotoAsset,
  freezeContent = false,
): EditorDocument {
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
    const layout = layoutWatermarkText(layer, content.text);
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
  return { ...document, layers };
}
