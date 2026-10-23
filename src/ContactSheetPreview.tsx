import { useEffect, useId, useState } from 'react';
import { documentPreviewImage } from './TemplatePreview';
import { ensureFontsLoaded, previewFontFamily } from './font-library';
import { contactSheetDocument, type ContactSheetLayout } from './contact-sheet';
import type { EditorDocument, PhotoAsset } from './types';

let captionContext:CanvasRenderingContext2D|null;
function captionLayout(photo:PhotoAsset,index:number,width:number,size:number){
  const name=photo.path.replace(/\\/g,'/').split('/').pop()||photo.fileName;
  let text=`${String(index+1).padStart(3,'0')} ${[...name.replace(/\p{Cc}/gu,' ')].slice(0,60).join('')}`;
  captionContext??=document.createElement('canvas').getContext('2d');
  if(captionContext)captionContext.font=`${size}px ${previewFontFamily('Space Mono')}`;
  const measure=(value:string)=>captionContext?.measureText(value).width??[...value].length*size;
  let measured=measure(text),fontSize=Math.min(size,size*width/Math.max(1,measured));
  if(fontSize<6){
    const characters=[...text];
    while(characters.length>4&&measured*6/size>width){characters.pop();measured=measure(characters.join('')+'...');}
    text=characters.join('')+'...';fontSize=6;
  }
  return {text,fontSize};
}

export function ContactSheetPreview({layout,photos,documents,startIndex}:{layout:ContactSheetLayout;photos:PhotoAsset[];documents:Record<string,EditorDocument>;startIndex:number}) {
  const [images,setImages]=useState<Record<string,string>>({}),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  const id=useId();
  useEffect(()=>{
    const controller=new AbortController();setImages({});setError('');
    void ensureFontsLoaded(['Space Mono']).then(()=>Promise.all(photos.map(async photo=>{
      const document=documents[photo.id];if(!document)throw Error(`${photo.fileName} 的编辑记录不可用`);
      const image=await documentPreviewImage(contactSheetDocument(document,layout.useTemplate),photo,controller.signal);
      if(!image)throw Error(`${photo.fileName} 的预览不可用`);
      return [photo.id,image] as const;
    }))).then(entries=>{if(!controller.signal.aborted)setImages(Object.fromEntries(entries));})
      .catch(cause=>{if(!controller.signal.aborted)setError(String(cause));});
    return ()=>controller.abort();
  },[photos,documents,layout.useTemplate,revision]);
  const caption=layout.caption?Math.max(12,Math.min(32,Math.floor(Math.min(layout.width,layout.height)/80)))+12:0;
  const width=Math.floor((layout.width-2*layout.margin-(layout.columns-1)*layout.gap)/layout.columns);
  const height=Math.floor((layout.height-2*layout.margin-(layout.rows-1)*layout.gap)/layout.rows);
  const dark=parseInt(layout.background.slice(1,3),16)*299+parseInt(layout.background.slice(3,5),16)*587+parseInt(layout.background.slice(5,7),16)*114<128000;
  return <>
    <svg className="contact-sheet-paper" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={`拼版快速预览，${layout.useTemplate!==false?'保留当前相框与水印':'仅使用照片'}`}>
      <rect width={layout.width} height={layout.height} fill={layout.background}/>
      {photos.map((photo,index)=>{
        const x=layout.margin+(index%layout.columns)*(width+layout.gap),y=layout.margin+Math.floor(index/layout.columns)*(height+layout.gap);
        const label=layout.caption?captionLayout(photo,startIndex+index,width,caption-12):null;
        return <g key={photo.id}>
          <clipPath id={`${id}-photo-${index}`}><rect x={x} y={y} width={width} height={height-caption}/></clipPath>
          {images[photo.id]&&<image href={images[photo.id]} x={x} y={y} width={width} height={height-caption} preserveAspectRatio={layout.useTemplate===false&&layout.fit==='cover'?'xMidYMid slice':'xMidYMid meet'} clipPath={`url(#${id}-photo-${index})`}/>}
          {label&&<><clipPath id={`${id}-${index}`}><rect x={x} y={y+height-caption} width={width} height={caption}/></clipPath><text x={x+width/2} y={y+height-caption/2} dominantBaseline="central" textAnchor="middle" fontFamily={previewFontFamily('Space Mono')} fontSize={label.fontSize} fill={dark?'#f5f5f5':'#202522'} clipPath={`url(#${id}-${index})`}>{label.text}</text></>}
        </g>;
      })}
    </svg>
    {error?<div className="contact-preview-message" role="alert"><p>快速预览加载失败：{error}</p><button className="button secondary" type="button" onClick={()=>setRevision(value=>value+1)}>重新加载预览</button></div>:Object.keys(images).length<photos.length&&<p className="contact-preview-message" role="status">正在加载照片预览…</p>}
  </>;
}
