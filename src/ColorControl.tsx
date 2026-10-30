import { useEffect, useRef, useState } from "react";
import { PhotoColorPicker } from "./PhotoColorPicker";
import { hexColor } from "./photo-colors";
import type { PhotoAsset } from "./types";

export function ColorControl({label,value,mixed=false,photo,onChange}:{label:string;value:string;mixed?:boolean;photo?:PhotoAsset;onChange:(color:string)=>void}) {
  const [draft,setDraft]=useState(mixed?"":value.toUpperCase()),[error,setError]=useState(false),skipBlur=useRef(false),picker=useRef<HTMLInputElement>(null);
  useEffect(()=>{setDraft(mixed?"":value.toUpperCase());setError(false);},[value,mixed]);
  function commit(){if(mixed&&!draft.trim())return;const color=hexColor(draft);setError(!color);if(color){setDraft(color);if(color.toLowerCase()!==value.toLowerCase()||mixed)onChange(color);}}
  return <div className="field color-field">
    <span>{label}{mixed?" · 多种":""}</span><div className="color-input-wrap">
      <input ref={picker} type="color" aria-label={label} value={value} onChange={event=>onChange(event.currentTarget.value)} />
      <input className="color-hex" type="text" aria-label={`${label} HEX`} aria-invalid={error} value={draft} maxLength={7} spellCheck={false} placeholder={mixed?"多种颜色":undefined}
        onChange={event=>{setDraft(event.currentTarget.value);setError(false);}}
        onBlur={()=>{if(skipBlur.current){skipBlur.current=false;return;}commit();}}
        onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();event.stopPropagation();if(event.key==='Enter')commit();else{setDraft(mixed?"":value.toUpperCase());setError(false);}skipBlur.current=true;picker.current?.focus();}}} />
    </div>
    {error&&<small className="field-message" role="alert">请输入 3 或 6 位 HEX 颜色，例如 #FFF 或 #FFFFFF。</small>}
    {photo&&<PhotoColorPicker photo={photo} onChange={onChange} />}
  </div>;
}
