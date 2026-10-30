import { useEffect, useMemo, useState } from "react";
import { documentPreviewImage } from "./TemplatePreview";
import { SelectControl } from "./SelectControl";
import type { ExportJob } from "./export-presets";
import type { PhotoAsset } from "./types";

export function ExportLayoutPreview({jobs,photos,valid}: {jobs:ExportJob[];photos:PhotoAsset[];valid:boolean}) {
  const [index,setIndex]=useState(0),[image,setImage]=useState(""),[error,setError]=useState(""),[retry,setRetry]=useState(0);
  const job=jobs[Math.min(index,Math.max(0,jobs.length-1))],item=job?.request.items[0];
  const source=photos.find(photo=>photo.path===item?.path);
  const photo=useMemo(()=>source&&item?{...source,crop:item.crop,overrides:item.overrides}:undefined,[source,item]);
  useEffect(()=>{
    const controller=new AbortController();setImage("");setError("");
    const timer=setTimeout(()=>{
      if(!valid||!photo||!item)return;
      void documentPreviewImage(item.document,photo,controller.signal).then(result=>{
        if(!controller.signal.aborted){if(result)setImage(result);else setError("排版预览未完成，请重试");}
      }).catch(cause=>{if(!controller.signal.aborted)setError(`排版预览失败：${String(cause)}`);});
    },120);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[photo,item,valid,retry]);
  return <div className="export-layout-preview">
    {jobs.length>1 && <label className="field"><span>预览规格</span><SelectControl aria-label="预览导出规格" value={Math.min(index,jobs.length-1)} onChange={event=>setIndex(Number(event.currentTarget.value))}>{jobs.map((job,i)=><option key={i} value={i}>{job.name}</option>)}</SelectControl></label>}
    <div className="export-layout-image" aria-live="polite">{image?<img src={image} alt={`${source?.fileName} 的导出排版预览`} />:!valid?<span>先设置有效的成品尺寸</span>:error?<span>{error}<button type="button" className="restore-field" onClick={()=>setRetry(value=>value+1)}>重试排版预览</button></span>:<span>{photo?"正在生成排版预览…":"当前范围没有照片"}</span>}</div>
    <p>首张照片的成品排版 · 画质请通过压缩预览检查</p>
  </div>;
}
