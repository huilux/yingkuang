import { memo, useMemo } from "react";
import { useBatchPlan } from "./use-batch-plan";
import type { BatchItem, BatchPlan, BatchTargets } from "./batch-plan";
import { TemplatePreview, TemplatePreviewRetry, TemplatePreviewScope } from "./TemplatePreview";
import { CapacityWarning } from "./CapacityWarning";
import { Modal } from "./Modal";
import type { TemplateRecord } from "./types";

const BatchSample = memo(function BatchSample({ item }: { item: BatchItem }) {
  const { photo, document } = item;
  const layout: TemplateRecord = {
    id: "batch-" + photo.id, name: photo.fileName, builtIn: false, updatedAt: 0,
    description: "", cover: "", layouts: { landscape: document, portrait: document },
  };
  return (
    <figure>
      <TemplatePreview template={layout} photo={photo} maxSize={480} />
      <figcaption>
        <strong title={photo.fileName}>{photo.fileName}</strong>
        {item.issue && <span className="batch-warning" title={item.issue}>{item.issue}</span>}
        {item.skipped > 0 && <span>跳过 {item.skipped} 个图层</span>}
        {!item.issue && !item.skipped && <span>{item.changed ? "将更新" : "无变化"}</span>}
      </figcaption>
    </figure>
  );
});

export function BatchReview({ plan, samples, done, total, error, onSave }: ReturnType<typeof useBatchPlan>) {
  return (
    <aside className="batch-review" aria-label="批量效果预览">
      <div role="status" className="batch-review-summary">
        {error ? <span className="batch-warning">试算失败，{error}</span>
          : !plan ? <strong>正在试算 {done} / {total}</strong>
          : <>
            <strong>将更新 {plan.changes.length} 张</strong>
            <span>无变化 {plan.total - plan.changes.length} 张</span>
            {plan.skipped > 0 && <span>跳过 {plan.skipped} 个图层</span>}
            {plan.attention > 0 && <span className="batch-warning">{plan.attention} 张水印需检查</span>}
          </>}
      </div>
      {plan?.capacity && <CapacityWarning value={plan.capacity} onSave={onSave} />}
      <TemplatePreviewScope>
        <div className="batch-samples">
          {samples.map(item => <BatchSample key={item.photo.id} item={item} />)}
        </div>
        <TemplatePreviewRetry />
      </TemplatePreviewScope>
    </aside>
  );
}

export function BatchTemplateDialog({ targets, template, hidden, onApply, onClose }: {
  targets: BatchTargets;
  template: TemplateRecord;
  hidden: number;
  onApply: (plan: BatchPlan) => void;
  onClose: () => void;
}) {
  const operation = useMemo(() => ({ kind: "template" as const, template }), [template]);
  const trial = useBatchPlan(targets, operation);
  const {plan, total} = trial;
  return (
    <Modal onClose={onClose}>
      <section className="compact-dialog batch-template-dialog" role="dialog" aria-modal="true" aria-labelledby="batch-template-title">
        <div className="compact-dialog-header">
          <h2 id="batch-template-title">套用“{template.name}”到 {total} 张照片？</h2>
        </div>
        <div className="compact-dialog-body">
          <p>替换已勾选照片的相框与水印排版，保留各照片的裁切、旋转和手动参数值，可一次撤销。</p>
          {hidden > 0 && <p>包含筛选结果外的 {hidden} 张照片。</p>}
          <BatchReview {...trial} />
        </div>
        <footer>
          <button className="button secondary" type="button" onClick={onClose}>取消</button>
          <button className="button primary" type="button" disabled={!plan?.total}
            onClick={() => plan && onApply(plan)}>{plan?.capacity ? "仍要套用到" : "套用到"} {total} 张照片</button>
        </footer>
      </section>
    </Modal>
  );
}
