import { useEffect, useRef, useState } from "react";
import { photoPalette } from "./photo-colors";
import type { PhotoAsset } from "./types";

export function PhotoColorPicker({photo,onChange}:{photo:PhotoAsset;onChange:(color:string)=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [open,setOpen]=useState(false),[ready,setReady]=useState(false),[colors,setColors]=useState<string[]>([]),[error,setError]=useState("");
  const [point,setPoint]=useState({x:.5,y:.5});
  useEffect(()=>{
    let alive=true;setReady(false);setColors([]);setError("");
    if(open){
      const image=new Image();image.src=photo.thumbnailDataUrl;
      void image.decode().then(()=>{
        if(!alive||!canvas.current)return;
        const target=canvas.current,scale=Math.min(1,320/Math.max(image.naturalWidth,image.naturalHeight));
        target.width=Math.max(1,Math.round(image.naturalWidth*scale));target.height=Math.max(1,Math.round(image.naturalHeight*scale));
        const ctx=target.getContext("2d",{willReadFrequently:true});if(!ctx)throw Error("无法读取照片颜色");
        ctx.drawImage(image,0,0,target.width,target.height);setColors(photoPalette(ctx.getImageData(0,0,target.width,target.height).data));setReady(true);
      }).catch(cause=>{if(alive)setError(`照片取色失败：${String(cause)}`);});
    }
    return ()=>{alive=false;};
  },[open,photo.thumbnailDataUrl]);
  function pick(x:number,y:number){
    const target=canvas.current,ctx=target?.getContext("2d");if(!ready||!target||!ctx)return;
    const pixels=ctx.getImageData(Math.min(target.width-1,Math.max(0,Math.floor(x*target.width))),Math.min(target.height-1,Math.max(0,Math.floor(y*target.height))),1,1).data;
    if(pixels[3]<128){setError("该位置透明，请选择照片内的颜色。");return;}
    setError("");onChange(`#${[...pixels.slice(0,3)].map(value=>value.toString(16).padStart(2,"0")).join("").toUpperCase()}`);
  }
  return <details className="photo-color-picker" onToggle={event=>setOpen(event.currentTarget.open)}><summary>从照片取色与配色</summary>
    <div className="photo-color-content">
      <div className="photo-color-sample"><canvas ref={canvas} role="img" aria-label="照片取色，方向键移动取色点，Enter 选色" tabIndex={ready?0:-1} hidden={!ready}
        onClick={event=>{const bounds=event.currentTarget.getBoundingClientRect(),x=(event.clientX-bounds.left)/bounds.width,y=(event.clientY-bounds.top)/bounds.height;setPoint({x,y});pick(x,y);}}
        onKeyDown={event=>{
          if(event.nativeEvent.isComposing)return;
          const steps:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
          if(steps[event.key]){event.preventDefault();event.stopPropagation();const [x,y]=steps[event.key],step=event.shiftKey?10:1,width=event.currentTarget.width,height=event.currentTarget.height;setPoint(current=>({x:Math.max(0,Math.min(1,current.x+x*step/width)),y:Math.max(0,Math.min(1,current.y+y*step/height))}));}
          if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();pick(point.x,point.y);}
        }} />{ready&&<span className="photo-color-crosshair" style={{left:`${point.x*100}%`,top:`${point.y*100}%`}} aria-hidden="true">+</span>}
      </div>
      {!ready&&!error&&<p role="status">正在读取照片颜色…</p>}
      <div className="photo-palette" aria-label="照片推荐配色">{colors.map(color=><button key={color} type="button" aria-label={`使用照片配色 ${color}`} title={color} onClick={()=>onChange(color)}><span style={{background:color}} /><code>{color}</code></button>)}</div>
      {ready&&<p>点击原照片取色；也可用方向键移动取色点，Enter 选色。</p>}
      {error&&<p className="field-message" role="alert">{error}</p>}
    </div>
  </details>;
}
