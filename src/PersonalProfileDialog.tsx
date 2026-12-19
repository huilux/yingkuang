import { useId, useRef, useState } from "react";
import { Check, UploadSimple, X } from "@phosphor-icons/react";
import { BrandLibrary } from "./BrandMarks";
import { Modal } from "./Modal";
import { importSignatureImage } from "./signature-image";
import { personalProfileKey, type PersonalProfile } from "./personal-profile";

export function PersonalProfileDialog({
  profile,
  openMarks = false,
  error,
  onSave,
  onReset,
  onClose,
}: {
  profile: PersonalProfile;
  openMarks?: boolean;
  error: string;
  onSave: (profile: PersonalProfile) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const title = useId(),
    input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => structuredClone(profile));
  const [marks, setMarks] = useState(openMarks);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<{
    item: PersonalProfile["signatures"][number];
    index: number;
    active: boolean;
  }>();
  const library = useRef<HTMLDivElement>(null);
  function remove(id: string) {
    const index = draft.signatures.findIndex((item) => item.id === id);
    if (index < 0 || busy) return;
    const active = draft.activeSignatureId === id;
    setRemoved({ item: draft.signatures[index], index, active });
    setDraft({
      ...draft,
      activeSignatureId: active ? "" : draft.activeSignatureId,
      signatures: draft.signatures.filter((item) => item.id !== id),
    });
    requestAnimationFrame(() =>
      library.current?.parentElement
        ?.querySelector<HTMLButtonElement>(".signature-undo button")
        ?.focus({ preventScroll: true }),
    );
  }
  function undoRemoval() {
    if (!removed || busy) return;
    const signatures = draft.signatures.slice();
    signatures.splice(removed.index, 0, removed.item);
    setDraft({
      ...draft,
      signatures,
      activeSignatureId:
        removed.active && !draft.activeSignatureId ? removed.item.id : draft.activeSignatureId,
    });
    setRemoved(undefined);
    requestAnimationFrame(() =>
      library.current
        ?.querySelectorAll<HTMLButtonElement>(".signature-card > button:first-child")
        [removed.index + 1]?.focus(),
    );
  }
  async function importImage(file?: File) {
    if (!file || busy) return;
    if (draft.signatures.length >= 12) {
      setIssue("最多保存 12 张签名，请先删除不用的签名");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      const dataUrl = await importSignatureImage(file);
      setRemoved(undefined);
      const existing = draft.signatures.find((asset) => asset.dataUrl === dataUrl);
      const id = existing?.id ?? crypto.randomUUID();
      setDraft((current) => ({
        ...current,
        activeSignatureId: id,
        signatures: existing
          ? current.signatures
          : [
              ...current.signatures,
              { id, name: file.name.replace(/\.(png|svg)$/i, "").slice(0, 120), dataUrl },
            ],
      }));
    } catch (error) {
      setIssue(String(error));
    } finally {
      setBusy(false);
    }
  }
  function downloadRaw() {
    const link = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob([localStorage.getItem(personalProfileKey) ?? ""], { type: "application/json" }),
    );
    link.href = url;
    link.download = "映框-个人署名-恢复备份.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Modal onClose={busy ? undefined : onClose}>
      <section
        className="dialog personal-profile-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
      >
        <div className="section-heading">
          <h2 id={title}>个人署名与签名库</h2>
          <button
            className="icon-button"
            type="button"
            aria-label="关闭个人署名"
            disabled={busy}
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        {!error && (
          <div className="profile-library-tabs">
            <button
              type="button"
              aria-pressed={!marks}
              disabled={busy}
              onClick={() => {
                setMarks(false);
                setIssue("");
              }}
            >
              个人署名
            </button>
            <button
              type="button"
              aria-pressed={marks}
              disabled={busy}
              onClick={() => {
                setMarks(true);
                setIssue("");
              }}
            >
              自定义标识
            </button>
          </div>
        )}
        <div className="personal-profile-body" key={String(marks)}>
          {error ? (
            <div role="alert">
              <p>{error}</p>
              <button className="button secondary" type="button" onClick={downloadRaw}>
                导出原始记录
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => {
                  onReset();
                  setDraft({ version: 1, name: "", copyright: "", activeSignatureId: "", signatures: [] });
                }}
              >
                清空损坏记录并重建
              </button>
            </div>
          ) : marks ? (
            <BrandLibrary
              marks={draft.marks ?? []}
              onChange={(items) => setDraft((current) => ({ ...current, marks: items }))}
              busy={busy}
              setBusy={setBusy}
              setIssue={setIssue}
            />
          ) : (
            <>
              <p className="selection-note">保存在本机。在「添加水印」中选择个人姓名、个人版权或图片签名。</p>
              <label className="field">
                <span>摄影师姓名</span>
                <input
                  data-modal-initial
                  className="text-input"
                  maxLength={200}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
                />
              </label>
              <label className="field">
                <span>版权文字</span>
                <input
                  className="text-input"
                  maxLength={2000}
                  placeholder="例如 © Ming · All rights reserved"
                  value={draft.copyright}
                  onChange={(event) => setDraft({ ...draft, copyright: event.currentTarget.value })}
                />
              </label>
              <div className="profile-signatures">
                <strong id={`${title}-signatures`}>图片签名</strong>
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy || draft.signatures.length >= 12}
                  onClick={() => input.current?.click()}
                >
                  <UploadSimple aria-hidden />
                  {busy ? "正在处理签名…" : "导入 PNG / SVG"}
                </button>
              </div>
              <div
                className="signature-library"
                ref={library}
                role="group"
                aria-labelledby={`${title}-signatures`}
              >
                <div className="signature-card signature-none">
                  <button
                    type="button"
                    aria-pressed={!draft.activeSignatureId}
                    onClick={() => setDraft({ ...draft, activeSignatureId: "" })}
                  >
                    {!draft.activeSignatureId && <Check aria-hidden />}不使用图片签名
                  </button>
                </div>
                {draft.signatures.map((asset) => (
                  <div className="signature-card" key={asset.id}>
                    <button
                      type="button"
                      aria-pressed={asset.id === draft.activeSignatureId}
                      aria-label={`使用签名 ${asset.name}`}
                      onClick={() => setDraft({ ...draft, activeSignatureId: asset.id })}
                    >
                      <img src={asset.dataUrl} alt="" />
                      <span title={asset.name}>{asset.name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`删除签名 ${asset.name}`}
                      disabled={busy}
                      onClick={() => remove(asset.id)}
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>
              {removed && (
                <div className="signature-undo">
                  <span role="status" title={removed.item.name}>
                    已移除「{removed.item.name}」
                  </span>
                  <button type="button" className="restore-field" disabled={busy} onClick={undoRemoval}>
                    撤销移除
                  </button>
                </div>
              )}
              <input
                className="visually-hidden"
                ref={input}
                type="file"
                tabIndex={-1}
                accept="image/png,image/svg+xml,.svg,.png"
                aria-label="选择 PNG 或 SVG 签名文件"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  void importImage(file);
                }}
              />
              <p className="selection-note">
                最多 12 张。PNG 长边最多 2048 px。静态 SVG 保留矢量，请先将文字转为路径。
              </p>
            </>
          )}
          {issue && (
            <p role="alert" className="field-message">
              {issue}
            </p>
          )}
        </div>
        <div className="dialog-footer">
          <button className="button secondary" type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            className="button primary"
            type="button"
            disabled={busy || !!error}
            onClick={() => {
              try {
                onSave(draft);
                onClose();
              } catch (error) {
                setIssue(
                  error instanceof DOMException && error.name === "QuotaExceededError"
                    ? "本机存储空间不足。旧记录未改变，请移除部分图片再保存。"
                    : String(error),
                );
              }
            }}
          >
            {marks ? "保存标识和署名" : "保存个人署名"}
          </button>
        </div>
      </section>
    </Modal>
  );
}
