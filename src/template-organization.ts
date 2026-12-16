import { cropPixels, fitCropRatio, normalizedCrop, photoOrientation, rotationDimensions } from "./photo-crop.ts";
import { isNonTextSource } from "./layer-graphics.ts";
import type { PhotoAsset, TemplateCategory, TemplateRecord } from "./types";

export const templatePrefsKey = "yingkuang-template-prefs-v2";
export const maxTemplateTags = 12;
export const maxTemplateTagLength = 24;
export const maxTemplateDescriptionLength = 500;
export const maxRecentTemplates = 24;

export const templateCategories: ReadonlyArray<{ id: TemplateCategory; label: string }> = [
  { id: "minimal", label: "极简留白" },
  { id: "blur", label: "模糊光影" },
  { id: "film", label: "胶片画幅" },
  { id: "editorial", label: "杂志展览" },
  { id: "dark", label: "暗调画廊" },
  { id: "social", label: "社交画幅" },
  { id: "custom", label: "其他风格" },
];

export const templateCategorySet = new Set<string>(templateCategories.map((item) => item.id));

export const suggestedTemplateTags: readonly string[] = [
  "白框",
  "模糊",
  "暗色",
  "色卡",
  "胶片",
  "拍立得",
  "细边",
  "社交",
  "双行参数",
  "居中",
  "极简",
  "签名",
];

export type TemplateSort = "default" | "recent" | "updated" | "name";
export type TemplateManagerView = "grid" | "list";
export type TemplateScopeFilter = "all" | "official" | "personal" | "favorites" | "recent" | `source:${string}`;

export type TemplatePreferences = {
  favorites: string[];
  recent: string[];
  managerView: TemplateManagerView;
  managerSort: TemplateSort;
};

export const defaultTemplatePreferences = (): TemplatePreferences => ({
  favorites: [],
  recent: [],
  managerView: "grid",
  managerSort: "default",
});

export function categoryLabel(category: TemplateCategory): string {
  return templateCategories.find((item) => item.id === category)?.label ?? "其他风格";
}

function hexLuminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return 0.5;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Resolve explicit category or infer a meaningful style group without mutating stored data. */
export function effectiveTemplateCategory(template: TemplateRecord): TemplateCategory {
  if (template.category && templateCategorySet.has(template.category)) return template.category;
  const doc = template.layouts.landscape ?? template.layouts.portrait;
  if (!doc) return "custom";
  if (doc.frame.type === "blur") return "blur";
  if (hexLuminance(doc.frame.color) < 0.32) return "dark";
  if (doc.frame.canvasRatio !== undefined) {
    const text = `${template.name} ${template.description}`.toLocaleLowerCase();
    return /胶片|拍立得|film|polaroid/.test(text) ? "film" : "social";
  }
  const text = `${template.name} ${template.description}`.toLocaleLowerCase();
  if (/胶片|拍立得|film|polaroid/.test(text)) return "film";
  if (/杂志|画册|展览|editorial|magazine|gallery/.test(text)) return "editorial";
  return "minimal";
}

export function normalizeTemplateTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().slice(0, maxTemplateTagLength);
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= maxTemplateTags) break;
  }
  return result;
}

export function isValidTemplateTags(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length > maxTemplateTags) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return false;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > maxTemplateTagLength) return false;
    const key = trimmed.toLocaleLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function readTemplatePreferences(): TemplatePreferences {
  const fallback = defaultTemplatePreferences();
  try {
    const raw = globalThis.localStorage?.getItem(templatePrefsKey);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fallback;
    const data = parsed as Record<string, unknown>;
    const stringList = (value: unknown, max: number) =>
      Array.isArray(value)
        ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 120))].slice(0, max)
        : [];
    const managerView: TemplateManagerView = data.managerView === "list" ? "list" : "grid";
    const managerSort: TemplateSort =
      data.managerSort === "recent" || data.managerSort === "updated" || data.managerSort === "name"
        ? data.managerSort
        : "default";
    return {
      favorites: stringList(data.favorites, 500),
      recent: stringList(data.recent, maxRecentTemplates),
      managerView,
      managerSort,
    };
  } catch {
    return fallback;
  }
}

export function saveTemplatePreferences(prefs: TemplatePreferences): void {
  try {
    globalThis.localStorage?.setItem(templatePrefsKey, JSON.stringify(prefs));
  } catch {
    // Non-critical UI organization preferences must never block editing or template persistence.
  }
}

export function remapTemplatePreferences(prefs: TemplatePreferences, idMap: Record<string, string>): TemplatePreferences {
  if (!Object.keys(idMap).length) return prefs;
  const remap = (ids: string[]) => [...new Set(ids.map(id => Object.prototype.hasOwnProperty.call(idMap, id) ? idMap[id] : id))];
  return { ...prefs, favorites: remap(prefs.favorites), recent: remap(prefs.recent) };
}

export function toggleFavoriteTemplate(prefs: TemplatePreferences, id: string): TemplatePreferences {
  const exists = prefs.favorites.includes(id);
  return {
    ...prefs,
    favorites: exists ? prefs.favorites.filter((item) => item !== id) : [id, ...prefs.favorites],
  };
}

export function recordRecentTemplate(prefs: TemplatePreferences, id: string): TemplatePreferences {
  if (!id) return prefs;
  if (prefs.recent[0] === id) return prefs;
  return {
    ...prefs,
    recent: [id, ...prefs.recent.filter((item) => item !== id)].slice(0, maxRecentTemplates),
  };
}

export function pruneTemplatePreferences(prefs: TemplatePreferences, templates: readonly TemplateRecord[]): TemplatePreferences {
  const validIds = new Set(templates.map((template) => template.id));
  const favorites = prefs.favorites.filter((id) => validIds.has(id));
  const recent = prefs.recent.filter((id) => validIds.has(id));
  if (favorites.length === prefs.favorites.length && recent.length === prefs.recent.length) return prefs;
  return { ...prefs, favorites, recent };
}

export function templateUsedFonts(template: TemplateRecord): string[] {
  const fonts = new Set<string>();
  const generic = new Set(["serif", "sans-serif", "monospace", "system-ui"]);
  for (const layout of [template.layouts.landscape, template.layouts.portrait]) {
    if (!layout) continue;
    for (const layer of layout.layers) {
      if (!layer.visible || isNonTextSource(layer.source)) continue;
      const primary = layer.fontFamily.split(",")[0]?.trim();
      if (primary && !generic.has(primary.toLocaleLowerCase())) fonts.add(primary);
    }
  }
  return [...fonts];
}

export function templateLayoutSummary(template: TemplateRecord): {
  orientations: string;
  frameLabel: string;
  visibleLayers: number;
  hasRatio: boolean;
} {
  const hasL = !!template.layouts.landscape;
  const hasP = !!template.layouts.portrait;
  const orientations = hasL && hasP ? "横竖双布局" : hasL ? "仅横图" : "仅竖图";
  const doc = template.layouts.landscape ?? template.layouts.portrait;
  const frameLabel = doc?.frame.type === "blur" ? "模糊背景" : "纯色相框";
  const visibleLayers = doc ? doc.layers.filter((layer) => layer.visible).length : 0;
  return { orientations, frameLabel, visibleLayers, hasRatio: doc?.frame.canvasRatio !== undefined };
}

export function filterAndSortTemplates(
  templates: readonly TemplateRecord[],
  options: {
    scope?: TemplateScopeFilter;
    category?: TemplateCategory | "all";
    query?: string;
    sort?: TemplateSort;
    favorites?: readonly string[];
    recent?: readonly string[];
    prioritizeFavorites?: boolean;
    sourceNames?: Readonly<Record<string, string>>;
  },
): TemplateRecord[] {
  const scope = options.scope ?? "all";
  const category = options.category ?? "all";
  const sort = options.sort ?? "default";
  const query = (options.query ?? "").trim().toLocaleLowerCase();
  const favSet = new Set(options.favorites ?? []);
  const recentIndex = new Map((options.recent ?? []).map((id, idx) => [id, idx]));

  const filtered = templates.filter((template) => {
    if (scope === "official" && !template.builtIn) return false;
    if (scope === "personal" && (template.builtIn || !!template.sourceId)) return false;
    if (scope === "favorites" && !favSet.has(template.id)) return false;
    if (scope === "recent" && !recentIndex.has(template.id)) return false;
    if (scope.startsWith("source:") && template.sourceId !== scope.slice(7)) return false;

    const effectiveCat = effectiveTemplateCategory(template);
    if (category !== "all" && effectiveCat !== category) return false;

    if (query) {
      const tokens = query.split(/\s+/).filter(Boolean);
      const sourceLabel = template.builtIn
        ? "官方模板 内置"
        : template.sourceId
          ? `外部源 ${template.sourceId} ${options.sourceNames?.[template.sourceId] ?? ""}`
          : "自定义模板 我的模板";
      const haystack = [
        template.name,
        template.description,
        categoryLabel(effectiveCat),
        ...(template.tags ?? []),
        template.author ?? "",
        sourceLabel,
        ...templateUsedFonts(template),
      ]
        .join(" ")
        .toLocaleLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });

  if (scope === "recent" && sort === "default") {
    return [...filtered].sort((a, b) => (recentIndex.get(a.id) ?? 9999) - (recentIndex.get(b.id) ?? 9999));
  }

  if (sort === "name") {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  }
  if (sort === "updated") {
    return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name, "zh-CN"));
  }
  if (sort === "recent") {
    return [...filtered].sort((a, b) => {
      const ra = recentIndex.get(a.id);
      const rb = recentIndex.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }
  if (options.prioritizeFavorites && favSet.size > 0) {
    return [...filtered].sort((a, b) => Number(favSet.has(b.id)) - Number(favSet.has(a.id)));
  }
  return filtered;
}

export type PreviewSampleMode = "current" | "standard" | "dark" | "no-exif";
export type PreviewOrientationMode = "auto" | "landscape" | "portrait";

const sampleMetadata = {
  make: "LUMIX",
  model: "DC-S5M2",
  camera: "LUMIX DC-S5M2",
  lens: "50mm F1.8",
  focalLength: "50mm",
  aperture: "f/2.8",
  shutter: "1/250s",
  iso: "ISO100",
  capturedAt: "2026:08:22 18:42:10",
};

const sampleDataUrlCache = new Map<string, string>();

function syntheticBackdropDataUrl(kind: "dark", landscape: boolean): string {
  const key = `${kind}:${landscape ? "L" : "P"}`;
  const cached = sampleDataUrlCache.get(key);
  if (cached) return cached;
  if (typeof document === "undefined") return "/demo.jpg";
  const canvas = document.createElement("canvas");
  canvas.width = landscape ? 600 : 400;
  canvas.height = landscape ? 400 : 600;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "/demo.jpg";
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, "#12171d");
  grad.addColorStop(0.52, "#1f2a33");
  grad.addColorStop(1, "#0d1115");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Subtle moody horizon glow so blur & text contrast behave realistically
  const glow = ctx.createRadialGradient(
    canvas.width * 0.65,
    canvas.height * 0.36,
    12,
    canvas.width * 0.65,
    canvas.height * 0.36,
    canvas.width * 0.55,
  );
  glow.addColorStop(0, "rgba(182, 148, 108, 0.34)");
  glow.addColorStop(0.5, "rgba(74, 96, 114, 0.16)");
  glow.addColorStop(1, "rgba(10, 14, 18, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/jpeg", 0.88);
  sampleDataUrlCache.set(key, url);
  return url;
}

const sampleAssetCache = new WeakMap<NonNullable<PhotoAsset["profile"]>, Map<string, PhotoAsset>>();
const anonymousSamples = new Map<string, PhotoAsset>();

/** Build a clean PhotoAsset for the inspector preview stage without mutating any workspace photo. */
export function buildInspectorPreviewPhoto(
  mode: PreviewSampleMode,
  orientation: PreviewOrientationMode,
  activePhoto: PhotoAsset | undefined,
  template: TemplateRecord,
): PhotoAsset | undefined {
  const current = activePhoto && photoOrientation(activePhoto);
  const direction = orientation === "auto"
    ? current ?? (template.layouts.landscape ? "landscape" : "portrait")
    : orientation;
  const desiredLandscape = direction === "landscape";

  if (mode === "current" && activePhoto) {
    if (direction === current) return activePhoto;
    // Frame a temporary crop inside the real, rotated image. Changing the
    // declared width alone stretches the pixels and discards the rotation.
    const bounds = cropPixels(activePhoto);
    const rotated = rotationDimensions(activePhoto.width, activePhoto.height, activePhoto.crop?.rotation);
    const rect = fitCropRatio(bounds, desiredLandscape ? 1.5 : 2 / 3, { ...rotated, x: 0, y: 0 });
    return { ...activePhoto, crop: normalizedCrop(rect, activePhoto, activePhoto.crop?.rotation) };
  }

  // PNGs often share the same final bytes. Profiles are immutable in the workspace.
  const profile = activePhoto?.profile;
  const samples = profile ? sampleAssetCache.get(profile) ?? new Map<string, PhotoAsset>() : anonymousSamples;
  if (profile) sampleAssetCache.set(profile, samples);
  const cacheKey = mode + ":" + direction;
  const cached = samples.get(cacheKey);
  if (cached) return cached;

  const width = desiredLandscape ? 1500 : 1000;
  const height = desiredLandscape ? 1000 : 1500;
  const thumbnailDataUrl = mode === "dark" ? syntheticBackdropDataUrl("dark", desiredLandscape) : "/demo.jpg";
  const asset: PhotoAsset = {
    id: `preview-sample-${mode}-${desiredLandscape ? "l" : "p"}`,
    path: "",
    fileName: mode === "no-exif" ? "NO_EXIF.JPG" : mode === "dark" ? "NIGHT_SAMPLE.JPG" : "SAMPLE.JPG",
    width,
    height,
    megapixels: 1.5,
    thumbnailDataUrl,
    metadata: mode === "no-exif" ? {} : sampleMetadata,
    profile: activePhoto?.profile,
  };
  samples.set(cacheKey, asset);
  return asset;
}
