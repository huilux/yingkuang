import { photosInRange, type ReviewRange, type ReviewSets } from "./photo-scope";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Modal } from "./Modal";
import { PhotoCheckResults } from "./workspace/PhotoCheckResults";
import { Segmented } from "./EditorControls";
import { checkPhoto, issueTrail, type CheckCursor, type LocateIssue } from "./workspace/photo-checks";
import type { PhotoIssue } from "./photo-issues";
import type { EditorDocument } from "./types";

type Props = {
  sets: ReviewSets;
  scopeLabel: string;
  documents: Record<string, EditorDocument>;
  missing: { path: string; reason: string }[];
  savedCheckedPaths?: readonly string[];
  resume?: CheckCursor;
  onLocate: LocateIssue;
  onRelink: (path: string) => void;
  onClose: () => void;
};
const pageSize = 100;
export function PhotoIssuesDialog({
  sets,
  scopeLabel,
  documents,
  missing,
  savedCheckedPaths,
  resume,
  onLocate,
  onRelink,
  onClose,
}: Props) {
  const title = useId();
  const body = useRef<HTMLDivElement>(null);
  const scroll = useRef(resume?.scrollTop ?? 0);
  const cache = useRef<CheckCursor["cache"]>(resume?.cache ?? new WeakMap());
  const [retained, setRetained] = useState(resume);
  const [range, setRange] = useState<ReviewRange>(resume?.range ?? "all"),
    [issues, setIssues] = useState<PhotoIssue[]>([]),
    [progress, setProgress] = useState(0),
    [running, setRunning] = useState(true),
    [limit, setLimit] = useState(resume?.limit ?? pageSize),
    [revision, setRevision] = useState(0);
  const [missingLimit, setMissingLimit] = useState(resume?.missingLimit ?? pageSize);
  const [onlyBlocking, setOnlyBlocking] = useState(resume?.onlyBlocking ?? false);
  const { all: photos, selected, filtered } = sets;
  // Retain membership and ordering, but inspect the latest photo objects.
  // Switching ranges explicitly starts a new scope.
  const targets = useMemo(() => {
    if (!retained) return photosInRange(sets, range);
    const latest = new Map(photos.map(photo => [photo.id, photo]));
    return retained.photoIds.flatMap(id => latest.get(id) ?? []);
  }, [retained, photos, sets, range]);
  const checkedMissing = useMemo(() => {
    const checked = new Set(savedCheckedPaths);
    return missing.filter((item) => checked.has(item.path));
  }, [missing, savedCheckedPaths]);
  const missingTargets = useMemo(() => {
    if (!retained) return range === "all" ? missing : range === "selected" ? checkedMissing : [];
    const paths = new Set(retained.missingPaths);
    return missing.filter(item => paths.has(item.path));
  }, [retained, missing, checkedMissing, range]);
  const count = targets.length + missingTargets.length;
  const filterLabel = retained?.scopeLabel ?? scopeLabel;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setRunning(true);
    setIssues([]);
    setProgress(0);
    void (async () => {
      const result: PhotoIssue[] = [];
      let tick = performance.now();
      for (let i = 0; i < targets.length; i++) {
        const photo = targets[i];
        const design = documents[photo.id];
        if (design) result.push(...await checkPhoto(cache.current, photo, design, signal));
        if (signal.aborted) return;
        if (performance.now() - tick >= 12) {
          setProgress(i + 1);
          await new Promise(resolve => setTimeout(resolve, 0));
          if (signal.aborted) return;
          tick = performance.now();
        }
      }
      setIssues(result);
      setRunning(false);
    })();
    return () => controller.abort();
  }, [targets, documents, revision]);
  useLayoutEffect(() => {
    if (!running && body.current) body.current.scrollTop = scroll.current;
  }, [running]);
  function changeRange(next: ReviewRange) {
    if (next === range) return;
    setRetained(undefined);
    scroll.current = 0;
    setLimit(pageSize);
    setMissingLimit(pageSize);
    setOnlyBlocking(false);
    setRange(next);
  }
  const { blockers, byPriority, affected } = useMemo(() => {
    const blockers = issues.filter((issue) => issue.blocking);
    const warnings = issues.filter((issue) => !issue.blocking);
    return {
      blockers,
      byPriority: blockers.concat(warnings),
      affected: new Set(issues.map((issue) => issue.photoId)).size,
    };
  }, [issues]);
  const results = onlyBlocking ? blockers : byPriority;
  function locate(photoId: string, layerId: string) {
    onLocate(photoId, layerId, {
      range, onlyBlocking, limit, missingLimit, scrollTop: body.current?.scrollTop ?? 0,
      photoIds: targets.map(photo => photo.id), missingPaths: missingTargets.map(item => item.path),
      scopeLabel: filterLabel,
      list: issueTrail(results, photoId, layerId), index: 0, cache: cache.current,
    });
  }
  const hidden = useMemo(() => {
    if (!filtered) return 0;
    const visible = new Set(filtered.map(photo => photo.id));
    return targets.filter(photo => !visible.has(photo.id)).length;
  }, [filtered, targets]);
  return (
    <Modal onClose={onClose}>
      <section
        className="compact-dialog photo-issues-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
      >
        <div className="compact-dialog-header">
          <h2 id={title}>检查照片</h2>
        </div>
        <div className="photo-check-controls">
          <Segmented<ReviewRange>
            label="检查范围"
            value={range}
            options={[
              { value: "all", label: `全部 ${range === "all" ? count : photos.length + missing.length}` },
              { value: "selected", label: `已勾选 ${range === "selected" ? count : selected.length + checkedMissing.length}` },
              ...(filtered || range === "filtered"
                ? [{ value: "filtered" as const, label: `${filterLabel} ${range === "filtered" ? count : filtered?.length}` }]
                : []),
            ]}
            onChange={changeRange}
          />
          <div className="photo-check-context">
            <p className="photo-check-summary" role="status">
              {running ? (
                `正在检查 ${progress} / ${targets.length} 张照片…`
              ) : (
                <>
                  已检查 {targets.length} 张{affected > 0 && ` · ${affected} 张需留意`}
                  {blockers.length > 0 && <strong> · 阻止导出 {blockers.length} 项</strong>}
                  {issues.length > blockers.length && ` · 提示 ${issues.length - blockers.length} 项`}
                </>
              )}
              {retained && <span>沿用上次检查范围</span>}
              {hidden > 0 && <span>含筛选外 {hidden} 张</span>}
            </p>
            {!running && (onlyBlocking || (!!blockers.length && blockers.length < issues.length)) && (
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={onlyBlocking}
                  onChange={(event) => {
                    scroll.current = 0;
                    setOnlyBlocking(event.currentTarget.checked);
                    setLimit(pageSize);
                  }}
                />
                只看阻止导出的项目
              </label>
            )}
          </div>
          {!running && issues.length > 0 && (
            <p className="field-hint">
              点选字段可定位水印。提示项允许导出，原片和输出目录将在导出前再次检查。
            </p>
          )}
        </div>
        <div className="compact-dialog-body" ref={body} key={`${range}-${revision}-${onlyBlocking}`}>
          {missingTargets.length > 0 && (
            <div className="photo-check-missing">
              <strong>{missingTargets.length} 张原图需要定位</strong>
              {missingTargets.slice(0, missingLimit).map((item) => (
                <div key={item.path}>
                  <span>
                    {item.path.split(/[\\/]/).pop()}
                    <small>{item.path}</small>
                    <small>{item.reason}</small>
                  </span>
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`定位原图 ${item.path}`}
                    onClick={() => onRelink(item.path)}
                  >
                    定位原图
                  </button>
                </div>
              ))}
              {missingTargets.length > missingLimit && (
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => setMissingLimit((value) => value + pageSize)}
                >
                  继续显示缺失原图 · 还有 {missingTargets.length - missingLimit} 张
                </button>
              )}
            </div>
          )}
          {!running && !issues.length && (targets.length > 0 || !missingTargets.length) && (
            <p>
              {targets.length
                ? "已检查的照片未发现参数、字体或文字排版问题。"
                : "当前范围没有照片，请先勾选照片或改为全部。"}
            </p>
          )}
          {!running && onlyBlocking && !blockers.length && !!issues.length && <p>已无阻止导出的项目，取消筛选可查看提示。</p>}
          <PhotoCheckResults
            photos={photos}
            documents={documents}
            issues={results}
            limit={limit}
            onLocate={locate}
          />
          {results.length > limit && (
            <button
              className="button secondary"
              type="button"
              onClick={() => setLimit((value) => value + pageSize)}
            >
              继续显示 · 还有 {results.length - limit} 项
            </button>
          )}
        </div>
        <footer>
          <button
            className="button secondary"
            type="button"
            disabled={running}
            onClick={() => { cache.current = new WeakMap(); scroll.current = 0; setRevision(value => value + 1); }}
          >
            重新检查
          </button>
          <button className="button primary" type="button" onClick={onClose}>
            {running ? "停止检查并关闭" : "返回编辑"}
          </button>
        </footer>
      </section>
    </Modal>
  );
}
