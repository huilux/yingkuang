import { useRef, useState } from 'react';
export type CompressionPreviewResult={dataUrl:string;beforeDataUrl:string;bytes:number;quality:number;width:number;height:number};
export function CompressionPreview({fingerprint,disabled,onGenerate}:{fingerprint:string;disabled:boolean;onGenerate:()=>Promise<CompressionPreviewResult>}){
 const [result,setResult]=useState<{value:CompressionPreviewResult;fingerprint:string}>(),[busy,setBusy]=useState(false),[zoom,setZoom]=useState(100);
 const [error,setError]=useState<{message:string;fingerprint:string}>();
 const epoch=useRef(0);
 async function generate(){const current=++epoch.current;setBusy(true);setError(undefined);const key=fingerprint;try{const value=await onGenerate();if(current===epoch.current)setResult({value,fingerprint:key});}catch(error){if(current===epoch.current)setError({message:String(error),fingerprint:key});}finally{if(current===epoch.current)setBusy(false);}}
 return <div className="compression-preview"><button className="button secondary" type="button" disabled={disabled||busy} onClick={()=>void generate()}>{busy?'正在编码预览…':'生成实际 JPEG 压缩预览'}</button><p className="field-hint">预览当前范围第一张照片；编码完整成品后显示实际体积和质量，对比图缩略至 1600 像素。最多支持 6400 万像素预览。</p>
 {error?.fingerprint===fingerprint&&<p role="alert" className="field-message">{error.message}</p>}
 {result&&<><p role="status">{result.fingerprint===fingerprint?'当前设置':'设置已变化，请重新生成'} · {(result.value.bytes/1024).toFixed(1)} KiB · 质量 {result.value.quality} · {result.value.width} × {result.value.height}</p><label className="field"><span>对比缩放 {zoom}%</span><input aria-label="压缩对比缩放" type="range" min="100" max="300" step="25" value={zoom} onChange={event=>setZoom(Number(event.currentTarget.value))}/></label><div className="compression-preview-images">{[{label:'压缩前',url:result.value.beforeDataUrl},{label:'压缩后',url:result.value.dataUrl}].map(item=><figure key={item.label}><figcaption>{item.label}</figcaption><div><img src={item.url} alt={`${item.label}的成品预览`} style={{width:`${zoom}%`}}/></div></figure>)}</div></>}
 </div>;
}
