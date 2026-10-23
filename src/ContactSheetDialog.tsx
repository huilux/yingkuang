import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretLeft, CaretRight, FolderOpen, X } from '@phosphor-icons/react';
import { Modal } from './Modal';
import { SelectControl } from './SelectControl';
import { SliderRow } from './EditorControls';
import { ContactSheetPreview } from './ContactSheetPreview';
import { contactSheetDimensions, contactSheetIssue, contactSheetRatios, contactSheetSizes, defaultContactSheet, type ContactSheetLayout } from './contact-sheet';
import type { EditorDocument, PhotoAsset } from './types';

type Props={photos:PhotoAsset[];documents:Record<string,EditorDocument>;checkedIds:string[];missing:number;directory:string;format:'jpeg'|'png';quality:number;onDirectory:()=>void|Promise<void>;onFormat:(format:'jpeg'|'png')=>void;onQuality:(quality:number)=>void;onPreview:(layout:ContactSheetLayout,range:'selected'|'all',page:number)=>Promise<string>;onExport:(layout:ContactSheetLayout,range:'selected'|'all')=>Promise<void>;onClose:()=>void};
const grids=[{label:'四图拼版 · 2 × 2',columns:2,rows:2},{label:'九图拼版 · 3 × 3',columns:3,rows:3},{label:'联系表 · 4 × 5',columns:4,rows:5}];
const fields=[{key:'columns',label:'拼版列数',min:1,max:6},{key:'rows',label:'拼版行数',min:1,max:6},{key:'width',label:'拼版宽度',min:800,max:12000},{key:'height',label:'拼版高度',min:800,max:12000},{key:'margin',label:'拼版页边距',min:0,max:500},{key:'gap',label:'拼版间隔',min:0,max:200}] as const;

export function ContactSheetDialog({photos,documents,checkedIds,missing,directory,format,quality,onDirectory,onFormat,onQuality,onPreview,onExport,onClose}:Props){
  const [layout,setLayout]=useState(defaultContactSheet),[range,setRange]=useState<'selected'|'all'>(()=>photos.some(photo=>checkedIds.includes(photo.id))?'selected':'all');
  const [tab,setTab]=useState<'layout'|'output'>('layout'),[pageIndex,setPageIndex]=useState(0),[busy,setBusy]=useState<'preview'|'export'|'directory'>(),[error,setError]=useState(''),[preview,setPreview]=useState<{url:string;key:string}>();
  const selected=useMemo(()=>{const ids=new Set(checkedIds);return photos.filter(photo=>ids.has(photo.id));},[photos,checkedIds]);
  const included=range==='selected'?selected:photos,count=included.length,issue=contactSheetIssue(layout),capacity=layout.columns*layout.rows;
  const pages=issue?0:Math.ceil(count/capacity),page=Math.min(pageIndex,Math.max(0,pages-1));
  const pagePhotos=useMemo(()=>included.slice(page*capacity,(page+1)*capacity),[included,page,capacity]);
  const key=JSON.stringify([layout,range,page,pagePhotos.map(photo=>photo.id)]),qualityIssue=format==='jpeg'&&(!Number.isInteger(quality)||quality<1||quality>100)?'JPEG 质量须为 1–100 的整数':'';
  const currentPreviewKey=useRef(key);currentPreviewKey.current=key;
  const blocked=busy==='export'||busy==='directory',disabled=!!busy||!!issue||!count||count>10000;
  const ratioIndex=contactSheetRatios.findIndex(({ratio})=>Math.abs(layout.width-layout.height*ratio)<=1),longEdge=Math.max(layout.width,layout.height);
  useEffect(()=>setPageIndex(value=>Math.min(value,Math.max(0,pages-1))),[pages]);
  const patch=(next:Partial<ContactSheetLayout>)=>{setLayout(current=>({...current,...next}));setError('');};
  function turnPage(next:number){setPageIndex(Math.max(0,Math.min(pages-1,next)));setError('');}
  async function chooseDirectory(){setBusy('directory');setTab('output');setError('');try{await onDirectory();}catch(cause){setError(String(cause));}finally{setBusy(undefined);}}
  async function run(exporting:boolean){
    if(disabled)return;
    if(exporting&&!directory){await chooseDirectory();return;}
    setBusy(exporting?'export':'preview');setError('');const fingerprint=key;
    try{if(exporting)await onExport(layout,range);else setPreview({url:await onPreview(layout,range,page),key:fingerprint});}
    catch(cause){if(exporting||fingerprint===currentPreviewKey.current)setError(String(cause));}finally{setBusy(undefined);}
  }
  const inputs=(start:number,end:number)=><div className="contact-field-grid">{fields.slice(start,end).map(field=><label className="field" key={field.key}><span>{field.label}{field.min>6||field.min===0?' · px':''}</span><input className="text-input" type="number" min={field.min} max={field.max} step="1" aria-label={field.label} value={layout[field.key]} onChange={event=>patch({[field.key]:Number(event.currentTarget.value)})}/></label>)}</div>;
  return <Modal onClose={busy?undefined:onClose}><section className="contact-sheet-dialog" role="dialog" aria-modal="true" aria-labelledby="contact-sheet-title">
    <header className="contact-sheet-header"><div><h2 id="contact-sheet-title">联系表与多图拼版</h2><p>选择照片样式、画布比例与布局，实时查看拼图效果。</p></div><button className="icon-button" type="button" aria-label="关闭拼版窗口" disabled={!!busy} onClick={onClose}><X/></button></header>
    <div className="contact-sheet-body">
      <div className="contact-preview-workspace">
        <div className="contact-preview-toolbar"><span role="status">{count} 张照片 · {pages} 页</span><div className="contact-page-navigation"><button className="icon-button" type="button" aria-label="上一页拼版" disabled={!page||!!busy} onClick={()=>turnPage(page-1)}><CaretLeft/></button><span aria-live="polite">{pages?`${page+1} / ${pages}`:'0 / 0'}</span><button className="icon-button" type="button" aria-label="下一页拼版" disabled={page>=pages-1||!!busy} onClick={()=>turnPage(page+1)}><CaretRight/></button></div></div>
        <div className="contact-sheet-stage" role="group" aria-label="拼版预览工作区" tabIndex={0} aria-busy={busy==='preview'} onKeyDown={event=>{if(event.nativeEvent.isComposing||busy)return;const next=event.key==='ArrowLeft'?page-1:event.key==='ArrowRight'?page+1:event.key==='Home'?0:event.key==='End'?pages-1:null;if(next!==null){event.preventDefault();event.stopPropagation();turnPage(next);}}}>
          {issue||!count?<div className="contact-preview-empty"><strong>{count?'请调整布局设置':'没有可排版的照片'}</strong><p>{issue||'可切换到全部照片，或先在照片条中勾选。'}</p></div>:preview?.key===key?<figure className="contact-sheet-preview"><img src={preview.url} alt={`第 ${page+1} 页拼版高清预览`}/></figure>:<ContactSheetPreview layout={layout} photos={pagePhotos} documents={documents} startIndex={page*capacity}/>}
          {busy==='preview'&&<p className="contact-preview-message" role="status">正在生成第 {page+1} 页高清预览…</p>}
        </div>
        <div className="contact-preview-bottom"><span title="快速预览使用照片缩略图；高清预览可核对完整渲染和文字细节。">{preview?.key===key?'高清预览':'快速预览'} · {layout.width} × {layout.height} px</span><button className="button secondary" type="button" disabled={disabled} onClick={()=>void run(false)}>{busy==='preview'?'正在生成…':'高清预览此页'}</button></div>
      </div>
      <aside className="contact-settings" aria-label="拼版设置">
        <div className="contact-settings-tabs" role="tablist" aria-label="拼版设置分类" onKeyDown={event=>{const next=event.key==='Home'?'layout':event.key==='End'?'output':event.key==='ArrowLeft'||event.key==='ArrowRight'?tab==='layout'?'output':'layout':null;if(next){event.preventDefault();event.stopPropagation();setTab(next);document.getElementById(`contact-tab-${next}`)?.focus();}}}>
          {(['layout','output'] as const).map(value=><button id={`contact-tab-${value}`} type="button" role="tab" aria-selected={tab===value} aria-controls={`contact-panel-${value}`} tabIndex={tab===value?0:-1} key={value} disabled={blocked} onClick={()=>setTab(value)}>{value==='layout'?'布局':'导出'}</button>)}
        </div>
        <fieldset className="contact-settings-scroll" disabled={blocked}>
          <label className="field"><span>照片范围</span><SelectControl aria-label="拼版照片范围" value={range} onChange={event=>{setRange(event.currentTarget.value as typeof range);setPageIndex(0);setError('');}}><option value="selected" disabled={!selected.length}>{`已勾选 ${selected.length} 张（含筛选外）`}</option><option value="all">{`全部 ${photos.length} 张照片`}</option></SelectControl></label>
          {!!missing&&<p className="field-hint">{missing} 张缺失原图未参与拼版。</p>}
          <div id="contact-panel-layout" className="contact-settings-page" role="tabpanel" aria-labelledby="contact-tab-layout" hidden={tab!=='layout'}>
            <label className="field"><span>照片样式</span><SelectControl aria-label="拼版照片样式" value={layout.useTemplate?'template':'photo'} onChange={event=>{const useTemplate=event.currentTarget.value==='template';patch({useTemplate,fit:useTemplate?'contain':'cover'});}}><option value="photo">仅照片 · 不使用模板</option><option value="template">使用当前模板 · 相框与水印</option></SelectControl></label>
            {layout.useTemplate?<p className="field-hint">使用每张照片当前的模板，完整保留相框和水印。</p>:<><label className="field"><span>横竖照片混排</span><SelectControl aria-label="拼版照片填充" value={layout.fit??'contain'} onChange={event=>patch({fit:event.currentTarget.value as 'cover'|'contain'})}><option value="cover">统一铺满 · 居中裁切</option><option value="contain">完整显示 · 保留留白</option></SelectControl></label><p className="field-hint">{layout.fit==='cover'?'统一铺满会裁掉照片边缘。':'比例不同时会留白。'}保留已有裁切和旋转。</p></>}
            <label className="field"><span>常用布局</span><SelectControl aria-label="常用拼版布局" value={grids.findIndex(grid=>grid.columns===layout.columns&&grid.rows===layout.rows)} onChange={event=>{const grid=grids[Number(event.currentTarget.value)];if(grid)patch({columns:grid.columns,rows:grid.rows});}}><option value="-1" disabled>自定义网格</option>{grids.map((grid,index)=><option key={grid.label} value={index}>{grid.label}</option>)}</SelectControl></label>
            <details className="contact-custom-settings contact-custom-grid"><summary>自定义网格 · {layout.columns} 列 × {layout.rows} 行</summary>{inputs(0,2)}</details>
            <section className="contact-settings-section"><h3>画布尺寸</h3><label className="field"><span>画布比例</span><SelectControl aria-label="拼版画布比例" value={ratioIndex} onChange={event=>{const preset=contactSheetRatios[Number(event.currentTarget.value)];if(preset)patch(contactSheetDimensions(preset.ratio,contactSheetSizes.includes(longEdge)?longEdge:2400));}}><option value="-1" disabled>自定义比例</option>{contactSheetRatios.map((preset,index)=><option key={preset.label} value={index}>{preset.label}</option>)}</SelectControl></label><label className="field"><span>输出清晰度</span><SelectControl aria-label="拼版输出清晰度" value={contactSheetSizes.includes(longEdge)?longEdge:-1} onChange={event=>patch(contactSheetDimensions(layout.width/layout.height,Number(event.currentTarget.value)))}><option value="-1" disabled>自定义尺寸</option>{contactSheetSizes.map((edge,index)=><option key={edge} value={edge}>{`${['标准','高清','超清'][index]} · 长边 ${edge} px`}</option>)}</SelectControl></label><p className="field-hint">成品 {layout.width} × {layout.height} px</p><details className="contact-custom-settings contact-custom-size"><summary>自定义像素尺寸</summary>{inputs(2,4)}<button className="restore-field" type="button" onClick={()=>patch({width:layout.height,height:layout.width})}>交换宽高</button></details></section>
            <section className="contact-settings-section"><h3>间距与外观</h3>{inputs(4,6)}<label className="contact-color-field"><span>背景颜色</span><input aria-label="拼版背景颜色" type="color" value={layout.background} onChange={event=>patch({background:event.currentTarget.value})}/><span>{layout.background.toUpperCase()}</span></label><label className="check-field"><input aria-label="拼版显示文件名" type="checkbox" checked={layout.caption} onChange={event=>patch({caption:event.currentTarget.checked})}/><span>显示编号与文件名</span></label></section>
          </div>
          <div id="contact-panel-output" className="contact-settings-page" role="tabpanel" aria-labelledby="contact-tab-output" hidden={tab!=='output'}>
            <label className="field"><span>输出格式</span><SelectControl aria-label="拼版格式" value={format} onChange={event=>onFormat(event.currentTarget.value as 'jpeg'|'png')}><option value="jpeg">JPEG</option><option value="png">PNG</option></SelectControl></label>
            {format==='jpeg'&&<SliderRow label="JPEG 质量" value={quality} min={1} max={100} onChange={onQuality}/>}
            <label className="field"><span>输出目录</span><button className="directory-picker" type="button" aria-label="选择拼版输出目录" disabled={!!busy} title={directory||undefined} onClick={()=>void chooseDirectory()}><FolderOpen/><span>{directory||'选择输出文件夹'}</span></button></label>
            <div className="contact-output-summary"><strong>{pages} 页成品 · {format.toUpperCase()}</strong><span>{layout.width} × {layout.height} px / 页</span><span>不复制照片 EXIF 和 GPS</span><span>重名自动编号或跳过，原图保持不变。</span></div>
          </div>
        </fieldset>
        {(issue||qualityIssue||count>10000||error)&&<p className="contact-settings-error field-message" role="alert">{issue||qualityIssue||(count>10000?'一次最多拼版 10000 张照片':error)}</p>}
      </aside>
    </div>
    <footer className="contact-sheet-footer"><span>{layout.useTemplate?'完整保留每张照片的相框与水印。':layout.fit==='cover'?'照片居中裁切铺满格子，原图与项目保持不变。':'完整显示照片，原图与项目保持不变。'}</span><div><button className="button secondary" type="button" disabled={!!busy} onClick={onClose}>取消</button><button className="button primary" type="button" disabled={disabled||!!qualityIssue} onClick={()=>void run(true)}>{busy==='export'?'正在预检…':busy==='directory'?'正在选择目录…':directory?'预检并导出拼版':'选择输出目录'}</button></div></footer>
  </section></Modal>;
}
