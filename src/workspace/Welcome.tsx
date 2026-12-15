import { useLayoutEffect, useRef } from "react";
import {
  CaretLeft,
  CaretRight,
  Check,
  FolderOpen,
  FolderSimplePlus,
  PencilSimple,
  LockSimple,
  UploadSimple,
} from "@phosphor-icons/react";
import { TemplatePreview, TemplatePreviewRetry, TemplatePreviewScope } from "../TemplatePreview";
import type { RecentProject } from "../project-files";
import type { PhotoAsset, TemplateRecord } from "../types";

const featuredIds = [
  "wide-float", "solid-white", "curated-film-35mm-contact", "curated-editorial-jp-vertical",
  "curated-dark-cinema-letterbox", "curated-social-4x5-palette",
];

export function Welcome({
  templates: catalog,
  sample,
  onDemo,
  defaultId,
  onDefault,
  onManage,
  onImport,
  onOpen,
  recent,
  busy,
}: {
  templates: TemplateRecord[];
  sample: PhotoAsset;
  onDemo: () => void;
  defaultId: string;
  onDefault: (id: string) => void;
  onManage: () => void;
  onImport: (source?: "files" | "folder") => void;
  onOpen?: (path?: string) => void;
  recent: RecentProject[];
  busy: boolean;
}) {
  // Keep the order stable while stepping, including a personal default.
  const initial = useRef(defaultId);
  const ids = new Set([...featuredIds, initial.current, defaultId]);
  const templates = [...ids].map(id => catalog.find(item => item.id === id))
    .filter((item): item is TemplateRecord => !!item);
  if (!templates.length) templates.push(...catalog.slice(0, 6));
  const index = Math.max(
    0,
    templates.findIndex((template) => template.id === defaultId),
  );
  const selected = templates[index];
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const active = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [defaultId]);
  function step(delta: number) {
    const next = templates[(index + delta + templates.length) % templates.length];
    if (next) onDefault(next.id);
  }
  return (
    <div className="canvas-viewport welcome">
      <div className="welcome-content">
        <TemplatePreviewScope>
          <section className="welcome-example" aria-label="默认模板示例">
            <div className="welcome-mat">
              {selected && (
                <TemplatePreview
                  key={selected.id}
                  maxSize={1540}
                  className="welcome-print"
                  template={selected}
                  photo={sample}
                  loading={<img className="welcome-cover" src={sample.thumbnailDataUrl} alt="示例照片，正在生成相框" />}
                />
              )}
            </div>
            <div className="welcome-caption">
              <button type="button" className="welcome-demo" disabled={busy} onClick={onDemo}>
                <PencilSimple aria-hidden /> 编辑示例照片
              </button>
              <div className="welcome-stepping">
                <button
                  type="button"
                  aria-label="上一个默认模板"
                  title="上一个默认模板"
                  onClick={() => step(-1)}
                  disabled={templates.length < 2}
                >
                  <CaretLeft />
                </button>
                <strong aria-live="polite">{selected?.name}</strong>
                <button
                  type="button"
                  aria-label="下一个默认模板"
                  title="下一个默认模板"
                  onClick={() => step(1)}
                  disabled={templates.length < 2}
                >
                  <CaretRight />
                </button>
              </div>
              <span>
                {index + 1} / {templates.length}
              </span>
            </div>
          </section>
          <section className="canvas-empty">
            <div className="welcome-start">
              <h2>从照片开始</h2>
              <p>拖入 JPEG、PNG 或整个文件夹</p>
              <div className="welcome-actions library-import-actions">
                <button
                  type="button"
                  className="button primary"
                  title="导入照片 (Ctrl/⌘+I)"
                  disabled={busy}
                  onClick={() => onImport()}
                >
                  <UploadSimple />
                  导入照片
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => onImport("folder")}
                >
                  <FolderSimplePlus />
                  导入文件夹
                </button>
                {onOpen && (
                  <button type="button" className="button secondary" disabled={busy} onClick={() => onOpen()}>
                    <FolderOpen />
                    打开项目
                  </button>
                )}
              </div>
            </div>
            {onOpen && !!recent.length && (
              <div className="welcome-recent">
                <h3>最近项目</h3>
                {recent.slice(0, 3).map((item) => (
                  <button
                    type="button"
                    disabled={busy}
                    key={item.path}
                    title={item.path}
                    onClick={() => onOpen(item.path)}
                  >
                    {item.cover ? <img src={item.cover} alt="" /> : <FolderOpen aria-hidden />}
                    <span>{item.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="welcome-default">
              <h3>精选模板</h3>
              <button type="button" aria-label="管理模板库" className="template-manage-link" onClick={onManage}>
                全部 {catalog.length} 款
              </button>
            </div>
            <p className="welcome-default-hint">点选后，新导入的照片将使用该模板</p>
            <div
              className="welcome-templates"
              data-preview-scroll
              ref={list}
              role="group"
              aria-label="选择新照片的默认模板"
            >
              {templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  title={template.name}
                  aria-label={`设为默认模板 ${template.name}`}
                  aria-pressed={template.id === selected?.id}
                  onClick={() => onDefault(template.id)}
                >
                  <TemplatePreview template={template} photo={sample} maxSize={200} />
                  <span className="welcome-template-name">{template.name}</span>
                  {template.id === selected?.id && <Check weight="bold" aria-hidden />}
                </button>
              ))}
            </div>
            <TemplatePreviewRetry />
            <small>
              <LockSimple aria-hidden />
              照片只在本机处理，原片保持不变
            </small>
          </section>
        </TemplatePreviewScope>
      </div>
    </div>
  );
}
