import { layoutIssues } from "../document-layout";
import { isBrandImage } from "../brand-marks";
import { isVisible } from "../canvas-camera";
import { resolveLayerContent } from "../editor-model";
import { ensureFontsLoaded, fontMetricsRevision, missingFontCharacters } from "../font-library";
import { isNonTextSource } from "../layer-graphics";
import { photoContentIssues, type PhotoIssue } from "../photo-issues";
import type { ReviewRange } from "../photo-scope";
import type { EditorDocument, PhotoAsset } from "../types";
import { layoutWatermarkText } from "../watermark-text";

type CheckedPhoto = { design: EditorDocument; fonts: number; issues: PhotoIssue[] };
export type CheckCursor = {
  range: ReviewRange;
  scopeLabel: string;
  photoIds: string[];
  missingPaths: string[];
  onlyBlocking: boolean;
  limit: number;
  missingLimit: number;
  scrollTop: number;
  list: PhotoIssue[];
  index: number;
  cache: WeakMap<PhotoAsset, CheckedPhoto>;
};

export type LocateIssue = (photoId: string, layerId: string, cursor: CheckCursor) => void;

// Cache only this review. A replacement photo, crop, profile, override,
// document or font revision invalidates the corresponding result.
export async function checkPhoto(
  cache: CheckCursor["cache"],
  photo: PhotoAsset,
  design: EditorDocument,
  signal: AbortSignal,
) {
  const cached = cache.get(photo);
  if (cached?.design === design && cached.fonts === fontMetricsRevision()) return cached.issues;
  const issues = photoContentIssues(photo, design);
  for (const layer of design.layers) {
    if (signal.aborted) return [];
    if (isNonTextSource(layer.source) || !isVisible(layer, design.regions)) continue;
    const text = resolveLayerContent(layer, photo).text;
    if (!text || isBrandImage(layer.source, text)) continue;
    const problem = (message: string) => issues.push({
      photoId: photo.id, layerId: layer.id, message, blocking: true,
    });
    try {
      await ensureFontsLoaded([layer.fontFamily]);
      if (signal.aborted) return [];
      const missing = missingFontCharacters(layer.fontFamily, text);
      if (missing.length) problem(`字体缺少字形：${missing.slice(0, 12).join("")}${missing.length > 12 ? "…" : ""}，请导入支持的字体`);
      const { overflowMessage } = layoutWatermarkText(layer, text);
      if (overflowMessage) problem(overflowMessage);
    } catch (error) {
      problem(`字体或文字检查失败：${String(error)}`);
    }
  }
  if (!signal.aborted && !issues.some(issue => issue.blocking)) {
    for (const issue of layoutIssues(design, photo, layoutWatermarkText)) {
      issues.push({ ...issue, photoId: photo.id, blocking: true });
    }
  }
  if (!signal.aborted) cache.set(photo, { design, fonts: fontMetricsRevision(), issues });
  return issues;
}

// Visit each affected layer once, starting at the row the user chose.
export function issueTrail(issues: PhotoIssue[], photoId: string, layerId: string) {
  const seen = new Set<string>();
  const unique = issues.filter(issue => {
    const key = JSON.stringify([issue.photoId, issue.layerId]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const start = unique.findIndex(issue => issue.photoId === photoId && issue.layerId === layerId);
  return unique.slice(start).concat(unique.slice(0, start));
}
