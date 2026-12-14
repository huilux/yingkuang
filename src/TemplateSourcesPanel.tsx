import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Modal } from "./Modal";
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowsClockwise,
  Check,
  FolderOpen,
  Globe,
  Link,
  PencilSimple,
  Plus,
  SealCheck,
  ShieldCheck,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import type { TemplateUpdates } from "./use-template-updates";
import type { TemplateSourcesController } from "./use-template-sources";
import {
  slugifySourceId,
  sourceModeLabel,
  validateSourceForm,
  type SourceState,
  type SourceTestResult,
  type TemplateSourceConfig,
  type TemplateSourceKind,
} from "./template-sources";

type Props = {
  updates: TemplateUpdates;
  sources: TemplateSourcesController;
  favoriteCountBySource: Readonly<Record<string, number>>;
  onBack: () => void;
  onOpenOfficialPackage: () => void;
  onRequestOfficialRollback: () => void;
  onRemoveSource: (id: string, keepFavorites: boolean) => Promise<boolean>;
};

type FormDraft = {
  editingId?: string;
  name: string;
  kind: TemplateSourceKind;
  url: string;
  publicKey: string;
  enabled: boolean;
  allowInsecureLocal: boolean;
};

const emptyDraft = (): FormDraft => ({
  name: "",
  kind: "remote",
  url: "",
  publicKey: "",
  enabled: true,
  allowInsecureLocal: false,
});

function formatSyncedTime(ms: number): string {
  if (!ms) return "尚未同步";
  try {
    return new Date(ms).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "已同步";
  }
}

export function TemplateSourcesPanel({
  updates,
  sources,
  favoriteCountBySource,
  onBack,
  onOpenOfficialPackage,
  onRequestOfficialRollback,
  onRemoveSource,
}: Props) {
  const [mirrorDraft, setMirrorDraft] = useState(sources.officialMirrorUrl ?? "");
  const [mirrorEditing, setMirrorEditing] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<FormDraft>(emptyDraft);
  const [formError, setFormError] = useState("");
  const [testResult, setTestResult] = useState<SourceTestResult | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SourceState | null>(null);
  const [keepFavorites, setKeepFavorites] = useState(true);

  useEffect(() => {
    setMirrorDraft(sources.officialMirrorUrl ?? "");
  }, [sources.officialMirrorUrl]);

  const isBusy = updates.busy || sources.busyId !== null;

  function openAddForm() {
    sources.clearFeedback();
    setDraft(emptyDraft());
    setFormError("");
    setTestResult(null);
    setFormOpen(true);
  }

  function openEditForm(state: SourceState) {
    sources.clearFeedback();
    setDraft({
      editingId: state.config.id,
      name: state.config.name,
      kind: state.config.kind,
      url: state.config.url,
      publicKey: state.config.publicKey ?? "",
      enabled: state.config.enabled,
      allowInsecureLocal: state.config.allowInsecureLocal,
    });
    setFormError("");
    setTestResult(null);
    setFormOpen(true);
  }

  function buildConfigFromDraft(): TemplateSourceConfig | null {
    const issue = validateSourceForm(draft);
    if (issue) {
      setFormError(issue);
      return null;
    }
    const id =
      draft.editingId ??
      slugifySourceId(
        draft.name,
        sources.sources.map((item) => item.config.id),
      );
    return {
      id,
      name: draft.name.trim(),
      kind: draft.kind,
      url: draft.url.trim(),
      publicKey: draft.publicKey.trim() || null,
      enabled: draft.enabled,
      allowInsecureLocal: draft.kind === "remote" && draft.allowInsecureLocal,
    };
  }

  async function handleChooseFolder() {
    if (!sources.native) return;
    try {
      const selected = await open({ directory: true, multiple: false, title: "选择本地模板文件夹" });
      if (typeof selected === "string") {
        setDraft((current) => ({
          ...current,
          url: selected,
          name: current.name || selected.split(/[\\/]/).filter(Boolean).pop() || "本地模板目录",
        }));
        setFormError("");
        setTestResult(null);
      }
    } catch (cause) {
      setFormError(`无法选择文件夹：${String(cause)}`);
    }
  }

  async function handleTest() {
    const cfg = buildConfigFromDraft();
    if (!cfg) return;
    setFormError("");
    setTestResult(null);
    const result = await sources.testSource(cfg);
    if (result) setTestResult(result);
  }

  async function handleSave(autoSync: boolean) {
    const cfg = buildConfigFromDraft();
    if (!cfg) return;
    setFormError("");
    const ok = await sources.saveSource(cfg, autoSync);
    if (ok) {
      setFormOpen(false);
      setTestResult(null);
    }
  }

  async function handleSaveMirror() {
    const ok = await sources.setOfficialMirror(mirrorDraft.trim() || null);
    if (ok) setMirrorEditing(false);
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return;
    const id = pendingDelete.config.id;
    const favCount = favoriteCountBySource[id] ?? 0;
    const ok = await onRemoveSource(id, favCount > 0 && keepFavorites);
    if (ok) setPendingDelete(null);
  }

  const enabledCustomCount = sources.sources.filter((item) => item.config.enabled).length;

  return (
    <div className="template-sources-view" aria-label="模板源管理">
      <div className="template-sources-topbar">
        <div className="template-sources-topbar-left">
          <button className="button secondary" type="button" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            返回模板库
          </button>
          <div>
            <h3>模板源管理</h3>
            <span>配置官方 CDN 镜像、自定义远程源（R2 / OSS / GitHub / jsDelivr）或本地文件夹</span>
          </div>
        </div>
        <div className="template-sources-topbar-actions">
          {enabledCustomCount > 0 && (
            <button
              className="button secondary"
              type="button"
              disabled={!sources.native || isBusy}
              onClick={() => void sources.syncAllSources()}
            >
              <ArrowsClockwise aria-hidden="true" />
              {sources.busyId === "sync-all" ? "正在同步…" : "同步全部自定义源"}
            </button>
          )}
          <button
            className="button primary"
            type="button"
            disabled={!sources.native || isBusy}
            onClick={openAddForm}
          >
            <Plus aria-hidden="true" />
            添加模板源
          </button>
        </div>
      </div>

      {!sources.native && (
        <div className="template-sources-banner">
          <WarningCircle aria-hidden="true" />
          <span>模板源联网同步与本地目录源仅在桌面版提供；浏览器模式可使用导入与拖拽 JSON。</span>
        </div>
      )}

      {(sources.message || sources.error || updates.message || updates.error) && (
        <div className="template-sources-feedback">
          {sources.message && <p role="status">{sources.message}</p>}
          {updates.message && <p role="status">{updates.message}</p>}
          {sources.error && (
            <p className="template-update-error" role="alert">
              {sources.error}
            </p>
          )}
          {updates.error && (
            <p className="template-update-error" role="alert">
              {updates.error}
            </p>
          )}
        </div>
      )}

      <div className="template-sources-scroll">
        {formOpen && (
          <section className="template-source-form" aria-label={draft.editingId ? "编辑模板源" : "添加模板源"}>
            <div className="template-source-form-head">
              <strong>{draft.editingId ? "编辑模板源" : "添加自定义模板源"}</strong>
              <div className="template-orient-toggle" role="group" aria-label="模板源类型">
                <button
                  type="button"
                  aria-pressed={draft.kind === "remote"}
                  onClick={() => {
                    setDraft((current) => ({ ...current, kind: "remote" }));
                    setFormError("");
                    setTestResult(null);
                  }}
                >
                  远程 HTTPS / CDN
                </button>
                <button
                  type="button"
                  aria-pressed={draft.kind === "local"}
                  onClick={() => {
                    setDraft((current) => ({ ...current, kind: "local", allowInsecureLocal: false }));
                    setFormError("");
                    setTestResult(null);
                  }}
                >
                  本地文件夹
                </button>
              </div>
            </div>

            <div className="template-source-form-grid">
              <label className="template-meta-field">
                <span>源名称</span>
                <input
                  type="text"
                  className="text-input"
                  maxLength={60}
                  placeholder={draft.kind === "remote" ? "例如：我的胶片 CDN 模板源" : "例如：本地模板草稿库"}
                  value={draft.name}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setDraft((current) => ({ ...current, name: value }));
                  }}
                />
              </label>

              <label className="template-meta-field">
                <span>{draft.kind === "remote" ? "模板源地址（HTTPS）" : "本地文件夹路径"}</span>
                <div className="template-source-url-row">
                  <input
                    type="text"
                    className="text-input"
                    placeholder={
                      draft.kind === "remote"
                        ? "https://cdn.example.com/yingkuang/ 或 .../my-templates.json"
                        : "/path/to/my-templates"
                    }
                    value={draft.url}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setDraft((current) => ({ ...current, url: value }));
                      setTestResult(null);
                    }}
                  />
                  {draft.kind === "local" && (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={!sources.native}
                      onClick={() => void handleChooseFolder()}
                    >
                      <FolderOpen aria-hidden="true" />
                      选择文件夹
                    </button>
                  )}
                </div>
                <small className="template-source-hint">
                  {draft.kind === "remote"
                    ? "支持标准 index.json 源目录（含分包），也支持直接粘贴单个映框导出 JSON 链接（R2 / OSS / jsDelivr / GitHub Pages 均可）。"
                    : "支持包含 index.json 的发布目录，或直接扫描文件夹内的 *.json 模板文件。"}
                </small>
              </label>
            </div>

            <details className="template-source-advanced" open={!!draft.publicKey || draft.allowInsecureLocal || undefined}>
              <summary>签名验证与高级选项（可选）</summary>
              <div className="template-source-advanced-body">
                <label className="template-meta-field">
                  <span>Ed25519 公钥（Base64，留空则不校验签名）</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="可选：填写源作者提供的 32 字节 Base64 公钥"
                    value={draft.publicKey}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setDraft((current) => ({ ...current, publicKey: value }));
                      setTestResult(null);
                    }}
                  />
                </label>
                {draft.kind === "remote" && (
                  <label className="template-source-check">
                    <input
                      type="checkbox"
                      checked={draft.allowInsecureLocal}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setDraft((current) => ({ ...current, allowInsecureLocal: checked }));
                      }}
                    />
                    <span>允许本机 http://localhost / http://127.0.0.1（仅用于本地调试）</span>
                  </label>
                )}
              </div>
            </details>

            {formError && (
              <p className="template-update-error" role="alert">
                {formError}
              </p>
            )}
            {testResult && (
              <p className="template-source-test-ok" role="status">
                <Check aria-hidden="true" />
                <span>
                  {testResult.message}（耗时 {testResult.latencyMs} ms）
                </span>
              </p>
            )}

            <div className="template-source-form-footer">
              <button
                type="button"
                className="button secondary"
                disabled={!sources.native || isBusy}
                onClick={() => void handleTest()}
              >
                {sources.busyId === "test" ? "正在测试…" : "测试连接"}
              </button>
              <div>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setFormOpen(false);
                    setFormError("");
                    setTestResult(null);
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={!sources.native || isBusy}
                  onClick={() => void handleSave(true)}
                >
                  保存并同步
                </button>
              </div>
            </div>
          </section>
        )}

        <section className="template-sources-section">
          <div className="template-sources-section-head">
            <h4>内置官方源</h4>
            <span>使用软件内置 Ed25519 公钥强制验签</span>
          </div>

          <article className="template-source-card is-official">
            <div className="template-source-card-main">
              <div className="template-source-card-title">
                <SealCheck aria-hidden="true" />
                <strong>映框官方模板源</strong>
                <span className="template-inline-pill">v{updates.current.version}</span>
                <span className="template-tag-chip">
                  <ShieldCheck aria-hidden="true" />
                  Ed25519 验签
                </span>
                {sources.officialMirrorUrl && <span className="template-inline-pill">自定义镜像</span>}
              </div>
              <p className="template-source-url" title={sources.officialMirrorUrl ?? sources.officialBaseUrl}>
                <Link aria-hidden="true" />
                <span>{sources.officialMirrorUrl ?? sources.officialBaseUrl}</span>
              </p>

              {mirrorEditing ? (
                <div className="template-mirror-editor">
                  <input
                    type="text"
                    className="text-input"
                    aria-label="官方源镜像地址"
                    placeholder="留空恢复默认 GitHub Pages，或填入 https://你的CDN地址/"
                    value={mirrorDraft}
                    onChange={(event) => setMirrorDraft(event.currentTarget.value)}
                  />
                  <button
                    type="button"
                    className="button primary"
                    disabled={isBusy}
                    onClick={() => void handleSaveMirror()}
                  >
                    保存镜像
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setMirrorDraft(sources.officialMirrorUrl ?? "");
                      setMirrorEditing(false);
                    }}
                  >
                    取消
                  </button>
                </div>
              ) : null}

              {updates.candidate && (
                <div className="template-update-candidate">
                  <strong>发现新版 · {updates.candidate.index.version}</strong>
                  <p>{updates.candidate.index.notes || "官方模板有更新"}</p>
                  <small>
                    {updates.candidate.index.templateCount} 个官方模板 · {(updates.candidate.index.bytes / 1024).toFixed(1)} KB
                  </small>
                  <button
                    className="button primary"
                    type="button"
                    disabled={updates.busy || !updates.canApply || !updates.candidate.signed.compatible}
                    onClick={() => void updates.install()}
                  >
                    更新官方模板
                  </button>
                </div>
              )}
            </div>

            <div className="template-source-card-actions">
              <button
                className="button secondary"
                type="button"
                disabled={!updates.native || !updates.ready || isBusy}
                onClick={() => void updates.check()}
              >
                <ArrowsClockwise aria-hidden="true" />
                {updates.busy ? "检查中…" : "检查更新"}
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={!sources.native || isBusy}
                onClick={() => setMirrorEditing((value) => !value)}
              >
                {sources.officialMirrorUrl ? "修改镜像" : "设置镜像"}
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={!updates.native || !updates.ready || isBusy || !updates.canApply}
                onClick={onOpenOfficialPackage}
              >
                离线包导入
              </button>
              {updates.previousVersion && (
                <button
                  className="button secondary"
                  type="button"
                  disabled={isBusy || !updates.canApply}
                  onClick={onRequestOfficialRollback}
                >
                  <ArrowCounterClockwise aria-hidden="true" />
                  恢复 {updates.previousVersion}
                </button>
              )}
            </div>
          </article>
        </section>

        <section className="template-sources-section">
          <div className="template-sources-section-head">
            <h4>自定义模板源（{sources.sources.length}）</h4>
            <span>支持 CDN / 对象存储 / GitHub / jsDelivr 与本地目录</span>
          </div>

          {sources.sources.length === 0 ? (
            <div className="template-sources-empty">
              <Globe aria-hidden="true" />
              <strong>尚未添加自定义模板源</strong>
              <p>
                你可以把导出的模板 JSON 或发布的静态 Feed 放到 Cloudflare R2、阿里云 OSS、GitHub / jsDelivr，或直接指向本机文件夹，点击上方「添加模板源」即可一键订阅同步。
              </p>
            </div>
          ) : (
            <div className="template-sources-list">
              {sources.sources.map((state) => {
                const { config, current, previousVersion, issue } = state;
                const syncing = sources.busyId === `sync:${config.id}`;
                return (
                  <article
                    key={config.id}
                    className={`template-source-card${config.enabled ? "" : " is-disabled"}`}
                    data-source-id={config.id}
                  >
                    <div className="template-source-card-main">
                      <div className="template-source-card-title">
                        {config.kind === "local" ? (
                          <FolderOpen aria-hidden="true" />
                        ) : (
                          <Globe aria-hidden="true" />
                        )}
                        <strong>{config.name}</strong>
                        {!config.enabled && <span className="template-tag-chip">已停用</span>}
                        {current && (
                          <span className="template-inline-pill">
                            {current.templateCount} 个模板 · {current.feedVersion}
                          </span>
                        )}
                        {current ? (
                          <span className="template-tag-chip">
                            {current.verifiedSignature && <ShieldCheck aria-hidden="true" />}
                            {sourceModeLabel(current.mode, current.verifiedSignature)}
                          </span>
                        ) : (
                          <span className="template-tag-chip">
                            {config.publicKey ? "待同步（签名源）" : config.kind === "local" ? "本地目录" : "未同步"}
                          </span>
                        )}
                      </div>
                      <p className="template-source-url" title={config.url}>
                        <span>{config.url}</span>
                      </p>
                      <div className="template-source-meta">
                        <span>上次同步：{current ? formatSyncedTime(current.syncedAt) : "尚未同步"}</span>
                        {current?.notes && <span>· {current.notes}</span>}
                      </div>
                      {issue && (
                        <p className="template-update-error" role="alert">
                          {issue}
                        </p>
                      )}
                    </div>

                    <div className="template-source-card-actions">
                      <button
                        className="button secondary"
                        type="button"
                        disabled={!sources.native || isBusy}
                        onClick={() => void sources.syncSource(config.id)}
                      >
                        <ArrowsClockwise aria-hidden="true" />
                        {syncing ? "同步中…" : "立即同步"}
                      </button>
                      <button
                        className="button secondary"
                        type="button"
                        disabled={!sources.native || isBusy}
                        onClick={() => void sources.toggleSource(config.id, !config.enabled)}
                      >
                        {config.enabled ? "停用" : "启用"}
                      </button>
                      <button
                        className="icon-button quiet"
                        type="button"
                        aria-label={`编辑模板源 ${config.name}`}
                        title="编辑模板源"
                        disabled={isBusy}
                        onClick={() => openEditForm(state)}
                      >
                        <PencilSimple />
                      </button>
                      {previousVersion && (
                        <button
                          className="icon-button quiet"
                          type="button"
                          aria-label={`回退模板源 ${config.name}`}
                          title={`恢复上一版 · ${previousVersion}`}
                          disabled={isBusy}
                          onClick={() => void sources.rollbackSource(config.id)}
                        >
                          <ArrowCounterClockwise />
                        </button>
                      )}
                      <button
                        className="icon-button quiet"
                        type="button"
                        aria-label={`移除模板源 ${config.name}`}
                        title="移除模板源"
                        disabled={isBusy}
                        onClick={() => {
                          setKeepFavorites(true);
                          setPendingDelete(state);
                        }}
                      >
                        <Trash />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {pendingDelete && (
        <Modal className="template-confirm" onClose={() => setPendingDelete(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="source-delete-title">
            <strong id="source-delete-title">移除模板源“{pendingDelete.config.name}”？</strong>
            <p>移除后会清理该源的本机缓存；已套用到照片的排版内容保持不变。</p>
            {(favoriteCountBySource[pendingDelete.config.id] ?? 0) > 0 && (
              <label className="template-source-check template-source-delete-keep">
                <input
                  type="checkbox"
                  checked={keepFavorites}
                  onChange={(event) => setKeepFavorites(event.currentTarget.checked)}
                />
                <span>
                  将其中已收藏的 {favoriteCountBySource[pendingDelete.config.id]} 个模板转存为我的模板
                </span>
              </label>
            )}
            <div>
              <button
                className="button secondary"
                type="button"
                data-modal-initial
                onClick={() => setPendingDelete(null)}
              >
                取消
              </button>
              <button
                className="button primary"
                type="button"
                onClick={() => void handleConfirmDelete()}
              >
                确认移除
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
