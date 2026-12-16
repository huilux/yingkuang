import { parseTemplateBackup } from "./template-library.ts";
import type { TemplateRecord } from "./types";

export type TemplateSourceKind = "remote" | "local";

export type TemplateSourceConfig = {
  id: string;
  name: string;
  kind: TemplateSourceKind;
  url: string;
  publicKey?: string | null;
  enabled: boolean;
  allowInsecureLocal: boolean;
};

export type SyncedSourceCache = {
  format: string;
  version: number;
  sourceId: string;
  feedVersion: string;
  revision: number;
  notes: string;
  sha256: string;
  etag?: string | null;
  syncedAt: number;
  verifiedSignature: boolean;
  mode: string;
  catalog: string;
  templateCount: number;
};

export type SourceState = {
  config: TemplateSourceConfig;
  current: SyncedSourceCache | null;
  previousVersion: string | null;
  issue: string | null;
};

export type SourcesSnapshot = {
  officialBaseUrl: string;
  officialMirrorUrl: string | null;
  sources: SourceState[];
};

export type SourceTestResult = {
  ok: boolean;
  latencyMs: number;
  version: string;
  templateCount: number;
  signed: boolean;
  mode: string;
  message: string;
};

const reservedSourceIds = new Set([
  "official",
  "curated", // Reserved by previous versions and the native source validator.
  "personal",
  "all",
  "favorites",
  "recent",
  "__proto__",
  "constructor",
  "prototype",
]);

function shortHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function slugifySourceId(name: string, existingIds: readonly string[]): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  const base = !ascii || reservedSourceIds.has(ascii) ? "source" : ascii;
  const taken = new Set(existingIds);
  if (!taken.has(base) && !reservedSourceIds.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 34)}-${n}`;
    if (!taken.has(candidate) && !reservedSourceIds.has(candidate)) return candidate;
  }
}

export function namespacedSourceTemplateId(sourceId: string, originalId: string): string {
  const candidate = `src_${sourceId}__${originalId}`;
  if (candidate.length <= 100 && /^[a-zA-Z0-9_-]+$/.test(candidate)) return candidate;
  const suffix = shortHash(`${sourceId}:${originalId}`);
  const safeOrig = originalId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "tpl";
  const safeSrc = sourceId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "src";
  return `src_${safeSrc}__${safeOrig}_${suffix}`.slice(0, 100);
}

// Each sync replaces only the changed cache object. Keep the other sources'
// validated records and preview identities while the snapshot is alive.
const unpacked = new WeakMap<SyncedSourceCache, { id: string; catalog: string; records: TemplateRecord[] }>();

export function unpackSourceTemplates(state: SourceState): TemplateRecord[] {
  if (!state.config.enabled || !state.current?.catalog) return [];
  const cached = unpacked.get(state.current);
  if (cached?.id === state.config.id && cached.catalog === state.current.catalog) return cached.records;
  try {
    // External feeds keep the native per-source limit. Full local backups may
    // contain more entries after an upgrade adds new official templates.
    const parsed = parseTemplateBackup(state.current.catalog, 500);
    const records = parsed.templates.map((template) => ({
      ...template,
      id: namespacedSourceTemplateId(state.config.id, template.id),
      builtIn: false,
      sourceId: state.config.id,
    }));
    unpacked.set(state.current, { id: state.config.id, catalog: state.current.catalog, records });
    return records;
  } catch {
    return [];
  }
}

// A disabled or deliberately removed source falls back normally. A failed
// read or an unpopulated cache may still provide the preferred ID after sync.
export function sourceDefaultPending(id: string, sources: readonly SourceState[]) {
  return sources.some(state => {
    const key = state.config.id;
    if (!state.config.enabled || !(id.startsWith(`src_${key}__`) ||
        (key.length > 32 && id.startsWith(`src_${key.slice(0, 32)}__`)))) return false;
    return !!state.issue || !state.current || !unpackSourceTemplates(state).length;
  });
}

export function mergeTemplatesWithSources(
  localTemplates: readonly TemplateRecord[],
  syncedTemplates: readonly TemplateRecord[],
): TemplateRecord[] {
  const seen = new Set<string>();
  const merged: TemplateRecord[] = [];
  for (const template of localTemplates) {
    if (seen.has(template.id)) continue;
    seen.add(template.id);
    merged.push(template);
  }
  for (const template of syncedTemplates) {
    if (seen.has(template.id)) continue;
    seen.add(template.id);
    merged.push(template);
  }
  return merged;
}

export function sourceDisplayName(
  template: Pick<TemplateRecord, "builtIn" | "sourceId">,
  sources: readonly SourceState[] = [],
): string {
  if (template.builtIn) return "官方模板";
  if (!template.sourceId) return "自定义模板";
  const match = sources.find((item) => item.config.id === template.sourceId);
  return match ? match.config.name : `外部源 · ${template.sourceId}`;
}

export function sourceModeLabel(mode: string, verifiedSignature: boolean): string {
  if (verifiedSignature) return mode === "signed-package" ? "签名模板包" : "已签名 Feed";
  switch (mode) {
    case "https-feed":
      return "HTTPS 清单源";
    case "https-package":
      return "HTTPS 模板包";
    case "direct-json":
      return "单文件直链";
    case "local-feed":
      return "本地清单目录";
    case "local-folder":
      return "本地文件夹";
    default:
      return "自定义源";
  }
}

export function validateSourceForm(input: {
  name: string;
  kind: TemplateSourceKind;
  url: string;
  publicKey: string;
  allowInsecureLocal: boolean;
}): string {
  const name = input.name.trim();
  if (!name) return "请输入模板源名称";
  if (name.length > 60) return "模板源名称最多 60 个字符";
  const url = input.url.trim();
  if (!url) return input.kind === "local" ? "请选择本地模板文件夹" : "请输入模板源 HTTPS 地址";
  if (input.kind === "remote") {
    const lower = url.toLowerCase();
    const isHttps = lower.startsWith("https://");
    const isLocalHttp =
      input.allowInsecureLocal &&
      (lower.startsWith("http://localhost:") ||
        lower.startsWith("http://localhost/") ||
        lower === "http://localhost" ||
        lower.startsWith("http://127.0.0.1:") ||
        lower.startsWith("http://127.0.0.1/") ||
        lower === "http://127.0.0.1");
    if (!isHttps && !isLocalHttp) {
      return input.allowInsecureLocal
        ? "请输入 HTTPS 地址，或本机 http://localhost / http://127.0.0.1 地址"
        : "远程源地址必须以 https:// 开头";
    }
  }
  const key = input.publicKey.trim();
  if (key && !/^[A-Za-z0-9+/=]{32,128}$/.test(key)) {
    return "Ed25519 公钥格式无效（应为 Base64 字符串，不签名请留空）";
  }
  return "";
}
