import { useRef, useState } from "react";
import { metadataOptionsForPhoto, resolveLayerContent } from "./editor-model";
import { SelectControl } from "./SelectControl";
import type { PhotoAsset, WatermarkLayer } from "./types";

export function TextContentEditor({layer, photo, onChange}: {layer:WatermarkLayer;photo:PhotoAsset;onChange:(patch:Partial<WatermarkLayer>)=>void}) {
  const input=useRef<HTMLTextAreaElement>(null);
  const [error,setError]=useState("");
  const content=resolveLayerContent(layer,photo);
  function insert(variable:string) {
    if(!variable)return;
    const start=input.current?.selectionStart??layer.customValue.length,end=input.current?.selectionEnd??start;
    const token=`{${variable}}`,text=layer.customValue.slice(0,start)+token+layer.customValue.slice(end);
    if(text.length>2000){setError("文字内容最多 2000 个字符，请缩短后插入。");return;}
    setError("");
    onChange({customValue:text,textOptions:{...layer.textOptions,variables:true}});
    requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(start+token.length,start+token.length);});
  }
  return <div className="text-content-editor">
    <label className="field"><span>文字内容</span><textarea ref={input} className="text-input caption-input" aria-label="文字内容" rows={2} maxLength={2000} value={layer.customValue} onChange={event=>{setError("");onChange({customValue:event.currentTarget.value});}} /></label>
    <label className="field variable-picker"><span>插入参数</span><SelectControl aria-label="插入文字参数" value="" onChange={event=>insert(event.currentTarget.value)}>
      <option value="">选择参数，插入到光标位置</option>
      {metadataOptionsForPhoto(photo).filter(option=>option.source!=="custom"&&option.source!=="signatureImage").map(option=><option key={option.source} value={option.source}>{option.label}</option>)}
      <option value="capturedAt|YYYY-MM-DD">拍摄日期 · YYYY-MM-DD</option><option value="capturedAt|HH:mm">拍摄时间 · HH:mm</option>
    </SelectControl></label>
    {layer.textOptions?.variables && <p className="variable-result">当前照片：{content.text||"（不显示）"}</p>}
    {error && <p className="field-message" role="alert">{error}</p>}
  </div>;
}
