import { pixelDetail, pixelLabel } from "../pixels";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUUpLeft, Copy, FolderOpen, PencilSimple, Trash, WarningCircle, X } from "@phosphor-icons/react";
import { Modal } from "../Modal";
import { SelectControl } from "../SelectControl";
import { SliderRow } from "../EditorControls";
import { OutputPath } from "../workspace/OutputPath";
import { useSelectionMotion, reveal, stopReveal } from "../workspace/navigation-motion";
import { contactSheetIssue, pageSuffix } from "../contact-sheet";
import { captionHeight, cellSizeIssue, pageCells, pageCapacity } from "./geometry";
import { draftSuffix, readCollage, type DraftEntry } from "./library";
import { planSheet } from "./source-layout";
import type { DraftController } from "./useDrafts";
import type { PhotoAsset, EditorDocument } from "../types";

type Documents = Record<string, EditorDocument>;
type Lookup = ReadonlyMap<string, PhotoAsset>;

function describe(entry: DraftEntry, byPath: Lookup, documents: Documents) {
  const { photos, missing } = readCollage(entry, byPath);
  const plan = planSheet(entry.layout, photos, documents);
  const { layout } = plan;
  const capacity = pageCapacity(layout);
  const page = photos.slice(0, capacity);
  const boxes =
    plan.boxes ??
    pageCells(
      layout,
      page.map(() => undefined),
    );
  const problem = missing
    ? `缺少 ${missing} 张照片`
    : plan.issue ||
      contactSheetIssue(layout) ||
      cellSizeIssue(boxes, captionHeight(layout)) ||
      (entry.marks.some((m) => m.visible && m.source === "signatureImage") &&
      !photos[0]?.profile?.signatureDataUrl
        ? "缺少图片签名"
        : "");
  return { entry, photos: page, layout, boxes, pages: Math.ceil(photos.length / capacity), problem };
}

type Summary = ReturnType<typeof describe>;

// Lightweight orientation thumbnail, using the existing inspection previews.
// Never request an original or rasterize full watermark documents for the list.
function Thumbnail({ summary }: { summary: Summary }) {
  const { photos, layout, boxes } = summary;
  if (summary.problem || !photos.length)
    return (
      <span className="draft-unavailable">
        <WarningCircle />
      </span>
    );
  if (boxes.length > 36)
    return <img className="draft-cover" alt="" loading="lazy" src={photos[0].thumbnailDataUrl} />;
  return (
    <svg aria-hidden className="draft-cover" viewBox={`0 0 ${layout.width} ${layout.height}`}>
      <rect width={layout.width} height={layout.height} fill={layout.background} />
      {boxes.map((box, index) => (
        <image
          key={photos[index].id}
          x={box.left}
          y={box.top}
          width={box.width}
          height={box.height}
          href={photos[index].thumbnailDataUrl}
          preserveAspectRatio="xMidYMid slice"
        />
      ))}
    </svg>
  );
}

const DraftRow = memo(function DraftRow({
  entry,
  checked,
  current,
  byPath,
  documents,
  edit,
  check,
  disabled,
}: {
  entry: DraftEntry;
  checked: boolean;
  current: boolean;
  byPath: Lookup;
  documents: Documents;
  edit: () => void;
  check: () => void;
  disabled: boolean;
}) {
  const summary = useMemo(() => describe(entry, byPath, documents), [entry, byPath, documents]);
  const { layout, pages, problem } = summary;
  return (
    <div className="collage-draft-row" data-id={entry.id} data-current={current || undefined}>
      {current && <span className="draft-cursor" aria-hidden />}
      <label title="勾选用于统一导出">
        <input
          type="checkbox"
          aria-label={`勾选拼图 ${entry.name}`}
          checked={checked}
          onChange={check}
          disabled={disabled}
        />
      </label>
      <button
        type="button"
        className="draft-open"
        aria-current={current || undefined}
        aria-label={`编辑拼图 ${entry.name}`}
        onClick={edit}
        disabled={disabled}
        title={`${entry.name} · ${problem || pixelDetail(layout)}`}
      >
        <Thumbnail summary={summary} />
        <span>
          <strong>{entry.name}</strong>
          {problem ? (
            <small className="draft-problem">{problem}</small>
          ) : (
            <small>
              {entry.members.length} 张 · {pages} 页
            </small>
          )}
        </span>
      </button>
    </div>
  );
});

export function DraftShelf({
  desk,
  documents,
  disabled,
  onOpened,
  onBatch,
}: {
  desk: DraftController;
  documents: Documents;
  disabled: boolean;
  onOpened: (direction?: number, id?: string) => void;
  onBatch: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const current = desk.active?.id;
  const n = desk.selected.length;
  useLayoutEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = n > 0 && n < desk.entries.length;
  }, [n, desk.entries.length]);
  const previousRow = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const node = list.current,
      active = node?.querySelector<HTMLElement>("[data-current=true]");
    if (!node || !active) return;
    const top = active.offsetTop;
    const bottom = top + active.offsetHeight - node.clientHeight;
    const next = Math.min(top, Math.max(node.scrollTop, bottom));
    reveal(node, "scrollTop", next, previousRow.current !== undefined);
    previousRow.current = current;
    return () => stopReveal(node);
  }, [current]);
  useSelectionMotion(list, current, ".draft-cursor");
  return (
    <aside className="draft-shelf" aria-label="拼图草稿">
      <header>
        <label>
          <input
            ref={selectAll}
            type="checkbox"
            disabled={disabled || !desk.entries.length}
            checked={!!n && n === desk.entries.length}
            onChange={() => desk.setIncluded(n === desk.entries.length ? [] : desk.entries.map((d) => d.id))}
            aria-label="全选拼图草稿"
          />
          全选
        </label>
        <span className="shelf-count">
          {n ? `已选 ${n} / ${desk.entries.length}` : `共 ${desk.entries.length} 份`}
        </span>
      </header>
      <div
        ref={list}
        className="draft-list"
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || disabled) return;
          const item = (e.target as HTMLElement).closest<HTMLElement>(".collage-draft-row");
          const key = e.key;
          const vim = e.currentTarget.closest('[data-keymap="vim"]');
          const index = desk.entries.findIndex((entry) => entry.id === item?.dataset.id);
          if (index < 0) return;
          if (vim && key === "v") {
            e.preventDefault();
            desk.check(desk.entries[index].id);
            return;
          }
          const delta =
            key === "ArrowUp" || (vim && key === "k")
              ? -1
              : key === "ArrowDown" || (vim && key === "j")
                ? 1
                : 0;
          if (!delta) return;
          e.preventDefault();
          e.stopPropagation();
          const next = e.currentTarget.querySelectorAll<HTMLButtonElement>(".draft-open")[index + delta];
          next?.focus({ preventScroll: true });
          next?.click();
        }}
      >
        {!desk.entries.length && (
          <p className="draft-empty">调整拼图后会自动暂存。点「新建」可为另一组照片排版。</p>
        )}
        {desk.entries.map((entry, index) => (
          <DraftRow
            key={entry.id}
            entry={entry}
            documents={documents}
            byPath={desk.byPath}
            current={current === entry.id}
            checked={desk.included.includes(entry.id)}
            disabled={disabled}
            check={() => desk.check(entry.id)}
            edit={() => {
              if (entry.id !== current && desk.edit(entry))
                onOpened(index - desk.entries.findIndex((e) => e.id === current), entry.id);
            }}
          />
        ))}
      </div>
      {desk.removed && (
        <div className="draft-undo">
          <span>草稿已删除</span>
          <button className="restore-field" type="button" disabled={disabled} onClick={desk.undoRemove}>
            <ArrowUUpLeft />
            撤销删除
          </button>
        </div>
      )}
      <div className="draft-actions">
        <button
          type="button"
          title="重命名当前拼图"
          aria-label="重命名拼图"
          disabled={!current || disabled}
          onClick={() => desk.setNaming(true)}
        >
          <PencilSimple />
          改名
        </button>
        <button
          type="button"
          title="复制当前拼图"
          aria-label="复制拼图"
          disabled={!current || disabled}
          onClick={() => {
            if (desk.duplicate()) onOpened();
          }}
        >
          <Copy />
          复制
        </button>
        <button
          type="button"
          title="删除当前拼图"
          aria-label="删除拼图"
          disabled={!current || disabled}
          onClick={() => desk.setPendingDelete(desk.active)}
        >
          <Trash />
          删除
        </button>
      </div>
      <footer>
        <button
          type="button"
          className={n ? "button primary" : "button secondary"}
          disabled={disabled || !n}
          onClick={onBatch}
        >
          {n ? `统一导出 · ${n} 份` : "勾选后统一导出"}
        </button>
      </footer>
    </aside>
  );
}

export function DraftDialogs({
  desk,
  onOpened,
  onRepair,
  onDiscard,
}: {
  desk: DraftController;
  onOpened: () => void;
  onRepair: () => void;
  onDiscard: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { repair, pendingDelete, discard, naming, active } = desk;
  useLayoutEffect(() => {
    if (!naming) return;
    setName(active?.name ?? "");
    setError("");
  }, [naming, active?.id]);
  useEffect(() => {
    if (!naming) return;
    const frame = requestAnimationFrame(() => input.current?.select());
    return () => cancelAnimationFrame(frame);
  }, [naming]);
  const isRepair = repair && !naming;
  if (!repair && !pendingDelete && !discard && !naming) return null;
  function cancel() {
    desk.setRepair(undefined);
    desk.setPendingDelete(undefined);
    desk.setDiscard(false);
    desk.setNaming(false);
  }
  function accept() {
    if (naming) {
      setError(desk.rename(name));
      return;
    }
    if (pendingDelete) {
      if (desk.erase()) onOpened();
      return;
    }
    if (discard) {
      onDiscard();
      return;
    }
    if (isRepair) onRepair();
  }
  const title = naming
    ? "拼图名称"
    : pendingDelete
      ? "删除这份拼图？"
      : discard
        ? "离开未暂存的拼图？"
        : "有照片暂不可用";
  return (
    <Modal onClose={cancel}>
      <section
        className="compact-dialog draft-question"
        role={naming ? "dialog" : "alertdialog"}
        aria-modal="true"
        aria-label={title}
      >
        <div className="compact-dialog-header">
          <h2>{title}</h2>
        </div>
        <div className="compact-dialog-body">
          {naming ? (
            <label className="field">
              草稿名称
              <input
                data-modal-initial
                ref={input}
                className="text-input"
                aria-label="草稿名称"
                maxLength={48}
                value={name}
                onChange={(e) => {
                  setName(e.currentTarget.value);
                  setError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    accept();
                  }
                }}
              />
            </label>
          ) : (
            <p>
              {pendingDelete
                ? `“${pendingDelete.name}”将从当前项目移除，单张照片及已经导出的文件会保留。`
                : discard
                  ? "当前设置暂时无法保存，离开后将只保留上一份有效的排版。"
                  : `“${repair?.name}”中有缺失或已移除的照片。可返回主界面重新定位原片，也可重新选片替换缺失项。`}
            </p>
          )}
          {error && (
            <p className="field-message" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          {repair && (
            <button
              type="button"
              className="restore-field remove-unavailable"
              onClick={() => {
                desk.setRepair(undefined);
                desk.setPendingDelete(repair);
              }}
            >
              删除此草稿
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            data-modal-initial={naming ? undefined : ""}
            onClick={cancel}
          >
            {discard ? "继续调整" : "取消"}
          </button>
          <button type="button" className="button primary" onClick={accept}>
            {naming ? "确认名称" : pendingDelete ? "确认删除草稿" : discard ? "放弃本次修改" : "重新选片"}
          </button>
        </footer>
      </section>
    </Modal>
  );
}

// Each page takes its file stem from its own first photo. Use the same
// suffix function as the encoder request, including the queue index.
function OutputNames({ row, index, format }: { row: Summary; index: number; format: "png" | "jpeg" }) {
  const [expanded, setExpanded] = useState(false);
  const capacity = pageCapacity(row.layout);
  const suffix = draftSuffix(row.entry.name, index);
  const fileName = (page: number) => {
    const path = row.entry.members[page * capacity].photo ?? "";
    const file = path.split(/[\\/]/).pop() || "照片";
    const dot = file.lastIndexOf(".");
    const stem = dot > 0 ? file.slice(0, dot) : file;
    return `${stem}${pageSuffix(suffix, page)}.${format === "jpeg" ? "jpg" : "png"}`;
  };
  if (row.pages === 1) return <small>{fileName(0)}</small>;
  return (
    <details className="draft-names" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>查看 {row.pages} 个文件名</summary>
      {expanded && <small>{Array.from({ length: row.pages }, (_, page) => fileName(page)).join("\n")}</small>}
    </details>
  );
}

export function BatchDrafts({
  desk,
  documents,
  directory,
  format,
  quality,
  onDirectory,
  onFormat,
  onQuality,
  onRun,
  onClose,
  busy,
  error,
  skip,
}: {
  desk: DraftController;
  documents: Documents;
  directory: string;
  format: "png" | "jpeg";
  quality: number;
  onDirectory: () => void;
  onFormat: (v: "jpeg" | "png") => void;
  onQuality: (value: number) => void;
  onRun: () => void;
  onClose: () => void;
  busy: boolean;
  error: string;
  skip: boolean;
}) {
  const selected = desk.selected;
  const rows = useMemo(
    () => selected.map((entry) => describe(entry, desk.byPath, documents)),
    [selected, desk.byPath, documents],
  );
  const pages = rows.reduce((sum, r) => sum + r.pages, 0);
  const invalid =
    rows.some((row) => row.problem) ||
    !pages ||
    (format === "jpeg" && (!Number.isInteger(quality) || quality < 1 || quality > 100));
  return (
    <Modal onClose={busy ? undefined : onClose}>
      <section
        className="compact-dialog draft-delivery"
        role="dialog"
        aria-modal="true"
        aria-label="统一导出拼图"
        aria-busy={busy}
      >
        <div className="compact-dialog-header">
          <h2>统一导出拼图</h2>
          <button
            type="button"
            disabled={busy}
            aria-label="返回拼图草稿"
            className="icon-button"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        <div className="compact-dialog-body">
          <strong className="delivery-count">
            {rows.length} 份草稿 · {pages} 张成品
          </strong>
          <div className="draft-output-list" tabIndex={0} aria-label="即将导出的拼图">
            {rows.map((row, index) => (
              <div key={row.entry.id}>
                <Thumbnail summary={row} />
                <div className="draft-description">
                  <strong>{row.entry.name}</strong>
                  <small title={row.problem ? undefined : pixelDetail(row.layout)}>
                    {row.problem ||
                      `${row.entry.members.length} 张照片 · ${pixelLabel(row.layout)} · ${row.pages} 页`}
                  </small>
                  {!row.problem && <OutputNames row={row} index={index} format={format} />}
                </div>
              </div>
            ))}
          </div>
          <fieldset disabled={busy}>
            <label className="field">
              输出文件夹
              <button type="button" className="directory-picker" onClick={onDirectory}>
                <FolderOpen />
                <OutputPath path={directory} placeholder="选择输出文件夹" />
              </button>
            </label>
            <label className="field">
              统一格式
              <SelectControl
                aria-label="统一导出格式"
                value={format}
                onChange={(e) => onFormat(e.currentTarget.value as "png" | "jpeg")}
              >
                <option value="jpeg">JPEG</option>
                <option value="png">PNG</option>
              </SelectControl>
            </label>
            {format === "jpeg" && (
              <SliderRow label="统一 JPEG 质量" min={1} max={100} value={quality} onChange={onQuality} />
            )}
          </fieldset>
          <p>
            照片和水印按当前编辑结果合成。保留每份拼图的尺寸，重名时自动{skip ? "跳过" : "编号"}。不写入 EXIF
            和 GPS。
          </p>
          {(error || invalid) && (
            <p className="field-message" role="alert">
              {error || "请先补齐照片、签名并检查拼图尺寸或导出质量。"}
            </p>
          )}
        </div>
        <footer>
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            返回调整
          </button>
          <button
            className="button primary"
            type="button"
            disabled={busy || invalid}
            onClick={directory ? onRun : onDirectory}
          >
            {busy ? "正在准备…" : directory ? `预检并导出 ${pages} 张成品` : "选择输出目录"}
          </button>
        </footer>
      </section>
    </Modal>
  );
}
