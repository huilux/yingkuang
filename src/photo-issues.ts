import { metadataOptionForSource, resolveLayerContent, usesFallback } from "./editor-model.ts";
import { isVisible } from "./canvas-camera.ts";
import { isProfileSource, signatureDimensions } from "./personal-profile.ts";
import type { EditorDocument, LayerSource, PhotoAsset } from "./types";

export type PhotoIssue = {
  photoId: string;
  layerId: string;
  message: string;
  blocking: boolean;
  missing?: { fields: string; fallback: boolean };
};

/** The batch check and export use the same content rules; hidden layers stay excluded. */
export function photoContentIssues(photo: PhotoAsset, document: EditorDocument): PhotoIssue[] {
  return document.layers
    .filter((layer) => isVisible(layer, document.regions))
    .flatMap((layer) => {
      const content = resolveLayerContent(layer, photo);
      const target = { photoId: photo.id, layerId: layer.id };
      const issues: PhotoIssue[] = content.issues.map((message) => ({ ...target, message, blocking: true }));
      if (
        isProfileSource(layer.source) &&
        (!content.text.trim() || (layer.source === "signatureImage" && !signatureDimensions(content.text)))
      ) {
        issues.push({ ...target, message: `请先在个人署名中设置${layer.name}`, blocking: true });
      } else if (!content.issues.length && content.missing.length) {
        const fallback = usesFallback(layer);
        const fields = content.missing
          .map((source) => metadataOptionForSource(source as LayerSource)?.label ?? source)
          .join("、");
        issues.push({
          ...target,
          message: `缺少${fields}；${fallback ? "已使用替代文字" : "当前不显示"}`,
          blocking: false,
          missing: { fields, fallback },
        });
      }
      return issues;
    });
}
