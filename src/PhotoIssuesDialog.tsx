import { useEffect, useId, useMemo, useState } from "react";
import { Modal } from "./Modal";
import { Segmented } from "./EditorControls";
import { ensureFontsLoaded, missingFontCharacters } from "./font-library";
import { layoutWatermarkText } from "./watermark-text";
import { resolveLayerContent } from "./editor-model";
import { isVisible } from "./canvas-camera";
import { photoContentIssues, type PhotoIssue } from "./photo-issues";
import type { EditorDocument, PhotoAsset } from "./types";

type Props={photos:PhotoAsset[];documents:Record<string,EditorDocument>;checkedIds:string[];missing:{path:string;reason:string}[];savedCheckedPaths?:readonly string[];onLocate:(photoId:string,layerId:string)=>void;onRelink:(path:string)=>void;onClose:()=>void};
const pageSize=100;
export function PhotoIssuesDialog({photos,documents,checkedIds,missing,savedCheckedPaths,onLocate,onRelink,onClose}:Props) {
  const title=useId();
  const [range,setRange]=useState<'all'|'selected'>('all'),[issues,setIssues]=useState<PhotoIssue[]>([]),[progress,setProgress]=useState(0),[running,setRunning]=useState(true),[limit,setLimit]=useState(pageSize),[revision,setRevision]=useState(0);
  const [missingLimit,setMissingLimit]=useState(pageSize);
  const targets=useMemo(()=>range==='all'?photos:photos.filter(photo=>checkedIds.includes(photo.id)),[photos,checkedIds,range]);
  const checkedMissing=useMemo(()=>{
    const checked=new Set(savedCheckedPaths);
    return missing.filter(item=>checked.has(item.path));
  },[missing,savedCheckedPaths]);
  const missingTargets=range==='all'?missing:checkedMissing;
  useEffect(()=>{
    let alive=true;setRunning(true);setIssues([]);setProgress(0);setLimit(pageSize);setMissingLimit(pageSize);
    void (async()=>{
      const result:PhotoIssue[]=[];
      for(let i=0;i<targets.length;i++){
        if(!alive)return;
        const photo=targets[i],document=documents[photo.id];
        if(document){
          result.push(...photoContentIssues(photo,document));
          for(const layer of document.layers.filter(layer=>layer.source!=='signatureImage'&&isVisible(layer,document.regions))){
            const text=resolveLayerContent(layer,photo).text;if(!text)continue;
            try{
              await ensureFontsLoaded([layer.fontFamily]);if(!alive)return;
              const missing=missingFontCharacters(layer.fontFamily,text);
              if(missing.length)result.push({photoId:photo.id,layerId:layer.id,message:`字体缺少字形：${missing.slice(0,12).join('')}${missing.length>12?'…':''}，请导入支持的字体`,blocking:true});
              if(layoutWatermarkText(layer,text).overflow)result.push({photoId:photo.id,layerId:layer.id,message:'文字超出限宽或超过 40 行，请增加宽度、允许换行或减少文字',blocking:true});
            }catch(error){result.push({photoId:photo.id,layerId:layer.id,message:`字体或文字检查失败：${String(error)}`,blocking:true});}
          }
        }
        if(i%10===0||i===targets.length-1){if(!alive)return;setProgress(i+1);await new Promise(resolve=>setTimeout(resolve,0));}
      }
      if(alive){setIssues(result);setRunning(false);}
    })();
    return ()=>{alive=false;};
  },[targets,documents,revision]);
  const blocks=issues.filter(issue=>issue.blocking).length;
  const shown=issues.slice(0,limit),byId=new Map(photos.map(photo=>[photo.id,photo]));
  return <Modal onClose={onClose}><section className="compact-dialog photo-issues-dialog" role="dialog" aria-modal="true" aria-labelledby={title}>
    <div className="compact-dialog-header"><h2 id={title}>检查照片</h2></div>
    <div className="compact-dialog-body">
      <Segmented label="检查范围" value={range} options={[{value:'all',label:`全部 ${photos.length+missing.length}`},{value:'selected',label:`已勾选 ${checkedIds.length+checkedMissing.length}`}]} onChange={setRange} />
      <p className="photo-check-summary" role="status">{running?`正在检查 ${progress} / ${targets.length} 张照片…`:`已检查 ${targets.length} 张 · 阻止导出 ${blocks} 项 · 提示 ${issues.length-blocks} 项`}</p>
      <p className="field-hint">检查参数、署名、字体和文字限宽；提示项允许导出。原图与输出目录会在正式导出前再次预检。</p>
      {missingTargets.length>0&&<div className="photo-check-missing"><strong>{missingTargets.length} 张原图需要定位</strong>{missingTargets.slice(0,missingLimit).map(item=><div key={item.path}>
        <span>{item.path.split(/[\\/]/).pop()}<small>{item.path}</small><small>{item.reason}</small></span>
        <button type="button" className="button secondary" aria-label={`定位原图 ${item.path}`} onClick={()=>onRelink(item.path)}>定位原图</button>
      </div>)}
        {missingTargets.length>missingLimit&&<button className="button secondary" type="button" onClick={()=>setMissingLimit(value=>value+pageSize)}>继续显示缺失原图 · 还有 {missingTargets.length-missingLimit} 张</button>}
      </div>}
      {!running&&!issues.length&&(targets.length>0||!missingTargets.length)&&<p>{targets.length?'已检查的照片未发现参数、字体或文字排版问题。':'当前范围没有照片，请先勾选照片或改为全部。'}</p>}
      <div className="photo-check-list">{shown.map((issue,index)=>{
        const photo=byId.get(issue.photoId),layer=documents[issue.photoId]?.layers.find(layer=>layer.id===issue.layerId);
        return <div className="photo-check-row" key={`${issue.photoId}:${issue.layerId}:${index}`}>
          {photo&&<img src={photo.thumbnailDataUrl} alt="" loading="lazy" />}<div><strong>{photo?.fileName} · {layer?.name}</strong><small>{issue.blocking?'阻止导出':'提示'} · {issue.message}</small></div>
          <button type="button" className="button secondary" aria-label={`定位 ${photo?.fileName} 的${layer?.name}`} onClick={()=>onLocate(issue.photoId,issue.layerId)}>定位处理</button>
        </div>;
      })}</div>
      {issues.length>limit&&<button className="button secondary" type="button" onClick={()=>setLimit(value=>value+pageSize)}>继续显示 · 还有 {issues.length-limit} 项</button>}
    </div>
    <footer><button className="button secondary" type="button" disabled={running} onClick={()=>setRevision(value=>value+1)}>重新检查</button><button className="button primary" type="button" onClick={onClose}>{running?'停止检查并关闭':'返回编辑'}</button></footer>
  </section></Modal>;
}
