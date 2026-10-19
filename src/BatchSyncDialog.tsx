import { useId, useState } from "react";
import { Modal } from "./Modal";
import { defaultBatchSyncOptions, type BatchSyncOptions } from "./batch-sync";

export function BatchSyncDialog({count,hidden,selectedIds,onApply,onClose}:{count:number;hidden:number;selectedIds:string[];onApply:(options:BatchSyncOptions)=>void;onClose:()=>void}) {
  const title=useId(),[options,setOptions]=useState(defaultBatchSyncOptions),[selectionOnly,setSelectionOnly]=useState(false);
  const fields:[keyof Omit<BatchSyncOptions,'layerIds'>,string][]=[['frame','相框外观与基础留白'],['regions','四边参数区'],['style','图层字体、字号、颜色与透明度'],['position','图层位置、方向与排版规则'],['content','图层文字内容与参数来源'],['visibility','图层显示状态'],['overrides','当前照片的手动参数覆盖值']];
  const patch=(key:keyof BatchSyncOptions,value:boolean)=>setOptions(current=>({...current,[key]:value}));
  const canApply=fields.some(([key])=>options[key])||options.addMissing;
  return <Modal onClose={onClose}><section className="compact-dialog batch-sync-dialog" role="dialog" aria-modal="true" aria-labelledby={title}>
    <div className="compact-dialog-header"><h2 id={title}>选择同步内容</h2></div>
    <div className="compact-dialog-body"><p>以当前画布为来源，同步到其他已勾选的 {count} 张照片。{hidden>0?`其中 ${hidden} 张在当前筛选外。`:''}各张照片的裁切与旋转保持原样。</p>
      <fieldset className="batch-sync-fields"><legend>同步哪些内容</legend>{fields.map(([key,label])=><label className="check-field" key={key}><input type="checkbox" checked={!!options[key]} onChange={event=>patch(key,event.currentTarget.checked)} /><span>{label}</span></label>)}</fieldset>
      <label className="check-field"><input type="checkbox" disabled={!selectedIds.length} checked={selectionOnly} onChange={event=>setSelectionOnly(event.currentTarget.checked)} /><span>只同步当前选中的 {selectedIds.length} 个图层</span></label>
      <details><summary>未匹配与锁定图层</summary><label className="check-field"><input type="checkbox" checked={options.addMissing} onChange={event=>patch('addMissing',event.currentTarget.checked)} /><span>新增目标中缺少的来源图层</span></label><label className="check-field"><input type="checkbox" checked={options.includeLocked} onChange={event=>patch('includeLocked',event.currentTarget.checked)} /><span>允许同步到锁定图层</span></label></details>
      <p className="field-hint">同一模板的对应图层会匹配；没有匹配的图层默认跳过。未勾选的内容保留各照片自己的设置，本次同步可一次撤销。</p>
    </div><footer><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="button" disabled={!canApply||count===0} onClick={()=>onApply({...options,...(selectionOnly?{layerIds:selectedIds}:{})})}>同步到 {count} 张照片</button></footer>
  </section></Modal>;
}
