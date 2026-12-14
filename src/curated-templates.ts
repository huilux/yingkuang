import curatedSource from "./data/curated-templates.json" with { type: "json" };
import { isValidTemplate } from "./builtin-template-catalog.ts";
import { CURATED_SOURCE_ID } from "./template-sources.ts";
import type { TemplateRecord } from "./types";

let cached: readonly TemplateRecord[] | null = null;

/** Built-in curated studio templates bundled offline alongside the signed official snapshot. */
export function curatedTemplates(): readonly TemplateRecord[] {
  if (cached) return cached;
  const raw = (curatedSource as { templates?: unknown }).templates;
  if (!Array.isArray(raw)) {
    cached = [];
    return cached;
  }
  const list: TemplateRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isValidTemplate(item) || seen.has(item.id)) continue;
    seen.add(item.id);
    list.push({
      ...structuredClone(item),
      builtIn: false,
      sourceId: CURATED_SOURCE_ID,
    });
  }
  cached = list;
  return cached;
}
