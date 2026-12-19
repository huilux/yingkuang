import { useId, useMemo, useState } from "react";
import { BatchReview } from "./BatchReview";
import { useBatchPlan } from "./use-batch-plan";
import type { BatchPlan, BatchTargets, BatchOperation } from "./batch-plan";
import type { EditorDocument, PhotoAsset } from "./types";
import { Modal } from "./Modal";
import { Segmented } from "./EditorControls";
import { defaultBatchSyncOptions, type BatchSyncOptions } from "./batch-sync";

export function BatchSyncDialog({source, design, templateId, targets, hidden, selectedIds, onApply, onClose}: {
  source: PhotoAsset;
  design: EditorDocument;
  templateId: string;
  targets: BatchTargets;
  hidden: number;
  selectedIds: string[];
  onApply: (plan: BatchPlan) => void;
  onClose: () => void;
}) {
  const count = targets.photos.length;
  const title=useId(),[options,setOptions]=useState(defaultBatchSyncOptions),[selectionOnly,setSelectionOnly]=useState(false);
  const [mode,setMode]=useState<'custom'|'all'>('custom');
  const operation = useMemo<BatchOperation>(
    () => mode === "all"
      ? { kind: "canvas", document: targets.rawDocuments?.[source.id] ?? design, templateId }
      : { kind: "custom", source, document: design, options: selectionOnly ? { ...options, layerIds: selectedIds } : options },
    [targets, mode, design, templateId, source, selectionOnly, selectedIds, options],
  );
  const trial = useBatchPlan(targets, operation);
  const { plan } = trial;
  const hasConflict = plan?.samples.some(item => item.issue?.startsWith("同步后检测到排版冲突")) ?? false;
  const displayedCount = hasConflict ? plan!.changes.length : count;
  const fields:[keyof Omit<BatchSyncOptions,'layerIds'>,string,string][]=[
    ['frame','相框外观','背景、留白、圆角、阴影和画布比例。'],
    ['regions','四边文字区域','区域开关、大小、边距和排版方向。'],
    ['style','字体与外观','文字外观、签名尺寸、装饰图形样式与透明度。'],
    ['position','位置与排列','位置、旋转、对齐和分布规则。'],
    ['content','文字内容与参数项','只同步文字和参数种类，保留照片数值和图形。'],
    ['visibility','显示状态','同步对应元素的显示与隐藏。'],
    ['overrides','手动填写的参数值','复制对应参数的手动填写值；当前照片没有手动值时，会清除其他照片中该参数的手动值。'],
    ['addMissing','补上缺少的水印元素','其他照片没有对应元素时，新增完整元素，包括文字、样式和位置。'],
    ['includeLocked','也修改已锁定的元素','允许以上设置应用到其他照片中已锁定的对应元素。'],
  ];
  const patch=(key:keyof BatchSyncOptions,value:boolean)=>setOptions(current=>({...current,[key]:value}));
  const canApply=mode==='all'||fields.some(([key])=>key!=='includeLocked'&&options[key]);
  const choices=(items:typeof fields)=>items.map(([key,label,hint])=><label className="check-field" key={key}><input type="checkbox" aria-label={label} aria-describedby={`${title}-${key}-hint`} checked={!!options[key]} onChange={event=>patch(key,event.currentTarget.checked)} /><span><strong>{label}</strong><small id={`${title}-${key}-hint`}>{hint}</small></span></label>);
  const selectionLabel=selectedIds.length?`仅复制选中的 ${selectedIds.length} 个水印元素`:'仅复制选中的水印元素';
  return <Modal onClose={onClose}><section className="compact-dialog batch-sync-dialog" role="dialog" aria-modal="true" aria-labelledby={title}>
    <div className="compact-dialog-header"><h2 id={title}>批量复制设置</h2></div>
    <div className="batch-sync-content">
    <div className="compact-dialog-body">{source && <div className="batch-source"><img src={source.thumbnailDataUrl} alt="" /><span><small>复制来源 · 当前照片</small><strong>{source.fileName}</strong></span></div>}<p>将当前照片的设置复制到其他已勾选的 <strong>{count}</strong> 张照片。{hidden>0?`其中 ${hidden} 张在当前筛选外，也会参与复制。`:''}</p>
      <Segmented label="复制方式" value={mode} options={[{value:'custom',label:'指定设置'},{value:'all',label:'整套画布'}]} onChange={setMode}/>
      {mode==='all'?<div className="batch-copy-summary"><strong>完整复制当前编辑后的画布</strong><ul><li>相框、四边文字区域，以及全部水印的文字、样式、位置与排列。</li><li>替换其他照片的原有水印，包括已锁定或多出的元素。</li><li>其他照片改用当前照片的模板，已有裁切、旋转和手动参数值保留。</li></ul></div>:<>
      <fieldset className="batch-sync-fields"><legend>相框与留白</legend>{choices(fields.slice(0,2))}</fieldset>
      <fieldset className="batch-sync-fields"><legend>水印元素</legend><p>默认只修改能对应上的元素，通常是使用同一模板的照片。</p>{choices(fields.slice(2,6))}
        <label className={`check-field ${selectedIds.length?'':'disabled'}`}><input type="checkbox" aria-label={selectionLabel} aria-describedby={`${title}-selection-hint`} disabled={!selectedIds.length} checked={selectionOnly} onChange={event=>setSelectionOnly(event.currentTarget.checked)} /><span><strong>{selectionLabel}</strong><small id={`${title}-selection-hint`}>{selectedIds.length?'只限制水印元素；上方勾选的相框与留白仍会复制。':'先在水印面板中选中元素，即可只复制这些元素的设置。'}</small></span></label>
      </fieldset>
      <details><summary>更多复制选项</summary>{choices(fields.slice(6))}</details>
      </>}
      <p className="field-hint">{mode==='all'?'整套画布会替换目标照片的排版，可一次撤销；原图保持不变。':'复制会覆盖勾选的对应设置，可一次撤销。各照片的裁切和旋转保持原样；锁定或找不到对应的元素默认跳过。'}</p>
    </div>
    <BatchReview {...trial} />
    </div>
    <footer>
      <button className="button secondary" type="button" onClick={onClose}>取消</button>
      <button className="button primary" type="button" disabled={!plan || !canApply || count === 0}
        onClick={() => plan && onApply(plan)}>{plan?.capacity ? "仍要复制到" : "复制到"} {plan ? displayedCount : count} 张照片</button>
    </footer>
  </section></Modal>;
}
