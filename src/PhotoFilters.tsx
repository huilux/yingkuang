import { numberText } from "./NumberField";
import { SelectControl } from './SelectControl';
import type { PhotoDirection, PhotoFilter, PhotoSort } from './photo-filter';
export function PhotoFilterFields({value,onChange}:{value:PhotoFilter;onChange:(next:PhotoFilter)=>void}){
 const patch=(next:Partial<PhotoFilter>)=>onChange({...value,...next});
 return <div className="photo-filter-fields">
  <label>文件名<input type="search" aria-label="搜索照片文件名" placeholder="输入文件名" value={value.query} onChange={event=>patch({query:event.currentTarget.value})}/></label>
  <label>方向<SelectControl aria-label="筛选照片方向" value={value.direction} onChange={event=>patch({direction:event.currentTarget.value as PhotoDirection})}><option value="all">全部方向</option><option value="landscape">横图</option><option value="portrait">竖图</option><option value="square">方图</option></SelectControl></label>
  <label>相机<input type="search" aria-label="筛选相机" value={value.camera??''} onChange={event=>patch({camera:event.currentTarget.value})}/></label>
  <label>镜头<input type="search" aria-label="筛选镜头" value={value.lens??''} onChange={event=>patch({lens:event.currentTarget.value})}/></label>
  <label>ISO 下限<input type="number" min="0" step="1" aria-label="筛选 ISO 下限" value={value.isoMin??''} onChange={event=>patch({isoMin:numberText(event.currentTarget)})}/></label>
  <label>ISO 上限<input type="number" min="0" step="1" aria-label="筛选 ISO 上限" value={value.isoMax??''} onChange={event=>patch({isoMax:numberText(event.currentTarget)})}/></label>
  <label>拍摄开始日期<input type="date" aria-label="筛选开始日期" value={value.dateFrom??''} onChange={event=>patch({dateFrom:event.currentTarget.value})}/></label>
  <label>拍摄结束日期<input type="date" aria-label="筛选结束日期" value={value.dateTo??''} onChange={event=>patch({dateTo:event.currentTarget.value})}/></label>
  <label>列表排序<SelectControl aria-label="照片列表排序" value={value.sort??'import'} onChange={event=>patch({sort:event.currentTarget.value as PhotoSort})}><option value="import">导入顺序</option><option value="fileName">文件名</option><option value="capturedAt">拍摄时间</option><option value="iso">ISO</option><option value="focalLength">焦距</option></SelectControl></label>
  <label>排序方向<SelectControl aria-label="照片排序方向" value={value.descending?'desc':'asc'} onChange={event=>patch({descending:event.currentTarget.value==='desc'})}><option value="asc">升序</option><option value="desc">降序</option></SelectControl></label>
  <p className="field-hint photo-filter-help">按当前参数值筛选，缺失值排在最后。按住 Shift 可连续勾选。</p>
 </div>;
}
