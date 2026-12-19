import catalog from "./font-catalog.json" with { type: "json" };
import type { EditorDocument, TemplateRecord } from "./types";

export const builtinFonts = catalog;
const faces = new Map(catalog.map((font) => [font.family, font]));
const generic = new Set(["monospace", "serif", "sans-serif"]);

// An uninstalled local face has no hard-coded alias. Use the stack's generic
// class. A missing personal font must still trigger a re-import prompt.
export function resolveFontFamily(value: string): string {
  if (!value) return value;
  const names = value
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  const primary = names[0] ?? "";
  if (!faces.has(primary) && !primary.startsWith("YingkuangFont")) {
    const family = names.includes("monospace")
      ? "Space Mono"
      : names.includes("serif")
        ? "Cormorant Garamond"
        : "Inter";
    return faces.get(family)!.value;
  }
  return [
    ...new Set(
      names.filter((name) => faces.has(name) || generic.has(name) || name.startsWith("YingkuangFont")),
    ),
  ].join(", ");
}

// Keep the same fallback order in fonts.rs. Take the script preference from
// the installed family so it also applies to projects with older font stacks.
export function renderingFamilies(value: string) {
  const primary = resolveFontFamily(value || "sans-serif").split(",")[0];
  const stack = faces.get(primary)?.value.split(", ") ?? [primary, "Long Cang", "sans-serif"];
  const chinese =
    stack.find((name) => name === "Noto Serif SC" || name === "Noto Sans SC" || name === "Long Cang") ??
    "Long Cang";
  return [
    ...new Set([primary, chinese, "Space Mono", "Inter", ...stack.filter((name) => generic.has(name))]),
  ];
}

export function restoreDocumentFonts(doc: EditorDocument) {
  for (const layer of doc.layers) {
    const resolved = resolveFontFamily(layer.fontFamily || "sans-serif");
    if (resolved !== layer.fontFamily) layer.fontFamily = resolved;
  }
}

export function restoreTemplateFonts(templates: TemplateRecord[]) {
  for (const template of templates) {
    for (const doc of Object.values(template.layouts)) if (doc) restoreDocumentFonts(doc);
  }
}
