import { calculateGeometry, photoOrientation, templateLayoutFor } from "../editor-model.ts";
import { cropPixels } from "../photo-crop.ts";
import { photoContentIssues } from "../photo-issues.ts";
import type { PhotoAsset, TemplateRecord } from "../types";

// Filter on resolved content so optional segments, overrides and a valid
// fallback work exactly as in the editor. Keep the user's order for ties.
export function suggestedTemplates(templates: TemplateRecord[], photo: PhotoAsset) {
  const crop = cropPixels(photo);
  const direction = photoOrientation(photo);
  const ratio = crop.width / crop.height;
  const choices = [];
  for (const template of templates) {
    const layout = templateLayoutFor(template, photo);
    if (!layout) continue;
    const issues = photoContentIssues(photo, layout);
    if (issues.some(issue => issue.blocking || !issue.missing?.fallback)) continue;
    const frame = calculateGeometry(photo, layout);
    choices.push({
      template,
      nativeLayout: !!template.layouts[direction],
      substitutions: issues.length,
      distance: Math.abs(Math.log(frame.width / frame.height / ratio)),
    });
  }
  return choices.sort((a, b) => Number(b.nativeLayout) - Number(a.nativeLayout)
    || a.substitutions - b.substitutions || a.distance - b.distance).map(choice => choice.template);
}

export function tryoutNotice(template: TemplateRecord, photo: PhotoAsset) {
  const layout = templateLayoutFor(template, photo);
  if (!layout) return "";
  const issues = photoContentIssues(photo, layout);
  const blocker = issues.find(issue => issue.blocking);
  if (blocker) return blocker.message;
  const fields = (fallback: boolean) => [...new Set(issues.flatMap(issue =>
    issue.missing?.fallback === fallback ? [issue.missing.fields] : []))].join("、");
  const omitted = fields(false), substituted = fields(true);
  return [
    omitted && "缺少" + omitted,
    substituted && "缺少" + substituted + "，已使用替代文字",
  ].filter(Boolean).join(" · ");
}
