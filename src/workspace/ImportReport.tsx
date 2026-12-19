import { useId, useState } from "react";
import { ArrowClockwise, Copy, WarningCircle, X } from "@phosphor-icons/react";
import type { InspectReport } from "../photo-inspection";
import type { SessionSnapshot } from "../session-storage";
import { Modal } from "../Modal";

export type ImportSummary = {
  interrupted?: SessionSnapshot["importProgress"];
  imported: number;
  failures: InspectReport["failures"];
  duplicates: number;
  ignored: number;
  stopped: number;
};

export function ImportProgress({
  progress,
  stopping,
  onStop,
}: {
  progress?: { completed: number; total: number };
  stopping: boolean;
  onStop: () => void;
}) {
  return (
    <div className="import-progress">
      <span role="status">{stopping ? "正在停止导入…" : progress ? "正在处理" : "正在查找照片…"}</span>
      {progress && (
        <>
          <span aria-hidden="true">
            {progress.completed} / {progress.total}
          </span>
          <progress aria-label="导入进度" max={progress.total} value={progress.completed} />
        </>
      )}
      <button
        className="button secondary"
        type="button"
        disabled={stopping}
        title="保留已读入的照片，停止后续任务"
        onClick={onStop}
      >
        停止后续导入
      </button>
    </div>
  );
}

export function ImportNotice({
  summary,
  busy,
  onOpen,
  onDismiss,
}: {
  summary: ImportSummary;
  busy: boolean;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const { failures, imported, duplicates, ignored, stopped } = summary;
  return (
    <div className="import-notice">
      <span role="status">
        <WarningCircle />
        {summary.interrupted ? "上次导入中断" : `导入 ${imported} 张`}
        {!!failures.length && <strong>未读入 {failures.length} 张</strong>}
        {!!stopped && <span>{summary.interrupted ? "待补齐" : "停止"} {stopped} 张</span>}
        {!!duplicates && <span>重复 {duplicates} 张</span>}
        {!!ignored && <span>不支持 {ignored} 项</span>}
      </span>
      <button type="button" className="button secondary" onClick={onOpen} disabled={busy}>
        查看导入详情
      </button>
      <button type="button" className="icon-button quiet" aria-label="关闭导入提示" onClick={onDismiss}>
        <X />
      </button>
    </div>
  );
}

export function ImportReport({
  summary,
  onRetry,
  onClose,
}: {
  summary: ImportSummary;
  onRetry?: () => void;
  onClose: () => void;
}) {
  const title = useId();
  const [feedback, setFeedback] = useState("");
  const [limit, setLimit] = useState(100);
  const { failures, imported, stopped, duplicates, ignored } = summary;
  async function copy() {
    const lines = failures.map(({ path, reason }) => `${path}\t${reason}`).join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      setFeedback("已复制文件路径和原因");
    } catch {
      setFeedback("系统不允许写入剪贴板，可直接选取列表文字复制。");
    }
  }
  return (
    <Modal onClose={onClose}>
      <section
        className="compact-dialog import-report"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
      >
        <header className="compact-dialog-header">
          <h2 id={title}>导入详情</h2>
          <button className="icon-button quiet" aria-label="关闭导入详情" type="button" onClick={onClose}>
            <X />
          </button>
        </header>
        <div className="compact-dialog-body">
          <p>
            {summary.interrupted
              ? `上次导入中断，已从工作记录恢复 ${imported} 张照片。原批次待补齐 ${stopped} 张，包括读取失败的照片。请重新选择原来的文件夹或批次，已读入的照片会自动跳过。`
              : `已导入 ${imported} 张。`}
            {duplicates ? `跳过 ${duplicates} 张重复照片。` : ""}
            {ignored ? `忽略 ${ignored} 个不支持的文件。` : ""}
            {stopped && !summary.interrupted ? `主动停止，${stopped} 张未处理。` : ""}
          </p>
          {!!failures.length && (
            <>
              <h3>{failures.length} 项未能读取</h3>
              <p>
                检查原路径或修复文件后
                {onRetry ? "重试。已导入的照片和编辑会保留。" : "重新选择这些文件导入。"}
              </p>
              <div className="import-failures">
                {failures.slice(0, limit).map(({ path, reason }, index) => (
                  <div key={index}>
                    <strong>{path.split(/[\\/]/).pop()}</strong>
                    {/format could not be determined|invalid (jpeg|png)|decoding .*failed/i.test(reason) ? (
                      <span title={reason}>
                        无法识别图像内容。请检查文件是否完整，或重新保存为 JPEG / PNG。
                      </span>
                    ) : (
                      <span>{reason}</span>
                    )}
                    <small>{path}</small>
                  </div>
                ))}
              </div>
              {failures.length > limit && (
                <button className="button secondary" type="button" onClick={() => setLimit(limit + 100)}>
                  显示更多
                </button>
              )}
            </>
          )}
          {feedback && <p role="status">{feedback}</p>}
        </div>
        <footer>
          {!!failures.length && (
            <button className="button secondary" type="button" onClick={copy}>
              <Copy />
              复制失败清单
            </button>
          )}
          <button type="button" className="button secondary" onClick={onClose}>
            关闭
          </button>
          {onRetry && !!failures.length && (
            <button type="button" className="button primary" onClick={onRetry}>
              <ArrowClockwise />
              重试失败项 ({failures.length})
            </button>
          )}
        </footer>
      </section>
    </Modal>
  );
}
