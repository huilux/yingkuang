import { useMemo } from "react";
import { planBatch, type BatchItem, type BatchPlan, type BatchTargets } from "./batch-plan";
import { TemplatePreview, TemplatePreviewRetry, TemplatePreviewScope } from "./TemplatePreview";
import { Modal } from "./Modal";
import type { TemplateRecord } from "./types";

function BatchSample({ item }: { item: BatchItem }) {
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
}

export function BatchReview({ plan }: { plan: BatchPlan }) {
  return (
    <aside className="batch-review" aria-label="批量效果预览">
      <div role="status" className="batch-review-summary">
        <strong>将更新 {plan.changes.length} 张</strong>
        <span>无变化 {plan.total - plan.changes.length} 张</span>
        {plan.skipped > 0 && <span>跳过 {plan.skipped} 个图层</span>}
        {plan.attention > 0 && <span className="batch-warning">{plan.attention} 张水印需检查</span>}
      </div>
      <TemplatePreviewScope>
        <div className="batch-samples">
          {plan.samples.map(item => <BatchSample key={item.photo.id} item={item} />)}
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
  const plan = useMemo(() => planBatch(targets, { kind: "template", template }), [targets, template]);
  return (
    <Modal onClose={onClose}>
      <section className="compact-dialog batch-template-dialog" role="dialog" aria-modal="true" aria-labelledby="batch-template-title">
        <div className="compact-dialog-header">
          <h2 id="batch-template-title">套用“{template.name}”到 {plan.total} 张照片？</h2>
        </div>
        <div className="compact-dialog-body">
          <p>替换已勾选照片的相框与水印排版，保留各照片的裁切、旋转和手动参数值，可一次撤销。</p>
          {hidden > 0 && <p>包含筛选结果外的 {hidden} 张照片。</p>}
          <BatchReview plan={plan} />
        </div>
        <footer>
          <button className="button secondary" type="button" onClick={onClose}>取消</button>
          <button className="button primary" type="button" disabled={!plan.total}
            onClick={() => onApply(plan)}>套用到 {plan.total} 张照片</button>
        </footer>
      </section>
    </Modal>
  );
}
