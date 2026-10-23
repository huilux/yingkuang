import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { PhotoAsset } from "./types";
import { photoListWindow, photoCardWidth, virtualPhotoThreshold } from "./photo-list-window";

/** Only cards in the viewport own image elements; the complete photo data stays in App. */
export function PhotoList({photos,activeId,renderPhoto,empty}:{photos:PhotoAsset[];activeId?:string;renderPhoto:(photo:PhotoAsset)=>ReactNode;empty:ReactNode}) {
  const list=useRef<HTMLDivElement>(null);
  const [view,setView]=useState({left:0,width:0});
  const [focusedId,setFocusedId]=useState<string>();
  const pendingFocus=useRef<{id:string;part:string;activate?:boolean} | undefined>(undefined);
  const virtual=photos.length>virtualPhotoThreshold;
  const range=photoListWindow(photos.length,view.left,view.width);
  const indexes=Array.from({length:range.end-range.start},(_,i)=>range.start+i);
  const focusedIndex=photos.findIndex(photo=>photo.id===focusedId);
  if(virtual && focusedIndex>=0 && !indexes.includes(focusedIndex))indexes.push(focusedIndex);
  indexes.sort((a,b)=>a-b);

  function updateView(){const node=list.current;if(node)setView(previous=>previous.left===node.scrollLeft && previous.width===node.clientWidth?previous:{left:node.scrollLeft,width:node.clientWidth});}
  function show(index:number){
    const node=list.current;if(!node)return;
    const left=index*photoCardWidth;
    const right=left+photoCardWidth+(parseFloat(getComputedStyle(node).paddingLeft)||0);
    if(left<node.scrollLeft)node.scrollLeft=left;
    else if(right>node.scrollLeft+node.clientWidth)node.scrollLeft=right-node.clientWidth;
    updateView();
  }
  useLayoutEffect(()=>{
    const node=list.current;if(!node)return;
    const resize=new ResizeObserver(updateView);resize.observe(node);updateView();
    const wheel=(event:WheelEvent)=>{
      if(event.ctrlKey || event.metaKey || event.deltaX || !event.deltaY || node.scrollWidth<=node.clientWidth)return;
      const next=Math.max(0,Math.min(node.scrollWidth-node.clientWidth,node.scrollLeft+event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?node.clientWidth:1)));
      if(next!==node.scrollLeft){event.preventDefault();node.scrollLeft=next;}
    };
    node.addEventListener("wheel",wheel,{passive:false});
    return ()=>{resize.disconnect();node.removeEventListener("wheel",wheel);};
  },[]);
  useLayoutEffect(()=>{
    const index=photos.findIndex(photo=>photo.id===activeId);if(index>=0)show(index);
  },[activeId,virtual,photos,view.width]);
  function restoreFocus(){
    const target=pendingFocus.current;if(!target)return;
    if(!photos.some(photo=>photo.id===target.id)){pendingFocus.current=undefined;return;}
    const index=photos.findIndex(photo=>photo.id===target.id);
    const row=virtual?list.current?.querySelector(`[data-photo-id="${CSS.escape(target.id)}"]`):list.current?.children[index];
    const button=row?.querySelector<HTMLButtonElement>(`.${target.part}`);
    if(button){pendingFocus.current=undefined;button.focus({preventScroll:true});if(target.activate)button.click();}
  }
  useLayoutEffect(restoreFocus);
  function onKeyDown(event:KeyboardEvent<HTMLDivElement>){
    if(!(event.target instanceof Element))return;
    const target=event.target;
    if(["ArrowLeft","ArrowRight","Home","End"].includes(event.key)){
      const rows=[...list.current!.querySelectorAll('.photo-row')];
      const current=virtual?photos.findIndex(photo=>photo.id===target.closest<HTMLElement>('[data-photo-id]')?.dataset.photoId):rows.indexOf(target.closest('.photo-row')!);
      if(current<0)return;
      const next=event.key==='Home'?0:event.key==='End'?photos.length-1:Math.max(0,Math.min(photos.length-1,current+(event.key==='ArrowRight'?1:-1)));
      event.preventDefault();event.stopPropagation();
      pendingFocus.current={id:photos[next].id,part:'photo-open-button',activate:true};setFocusedId(photos[next].id);show(next);restoreFocus();return;
    }
    if(!virtual || event.key!=="Tab")return;
    const row=event.target.closest<HTMLElement>("[data-photo-id]");if(!row)return;
    const forward=!event.shiftKey && event.target.closest(".photo-open-button");
    const backward=event.shiftKey && event.target.closest(".photo-check-button");
    if(!forward && !backward)return;
    const index=photos.findIndex(photo=>photo.id===row.dataset.photoId)+(forward?1:-1),photo=photos[index];if(!photo)return;
    event.preventDefault();event.stopPropagation();
    pendingFocus.current={id:photo.id,part:forward?"photo-check-button":"photo-open-button"};setFocusedId(photo.id);show(index);restoreFocus();
  }
  return <div className="photo-list" ref={list} style={{"--photo-card-width":`${photoCardWidth}px`} as CSSProperties} onScroll={updateView} onKeyDown={onKeyDown}
    onFocusCapture={event=>{if(virtual)setFocusedId((event.target as HTMLElement).closest<HTMLElement>("[data-photo-id]")?.dataset.photoId);}}
    onBlurCapture={event=>{if(!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))setFocusedId(undefined);}}>
    {!photos.length?empty:!virtual?photos.map(renderPhoto):<div className="virtual-photo-list" role="list" aria-label="项目照片" style={{width:photos.length*photoCardWidth}}>
      {indexes.map(index=><div className="virtual-photo-slot" role="listitem" aria-posinset={index+1} aria-setsize={photos.length} key={photos[index].id} data-photo-id={photos[index].id} style={{left:index*photoCardWidth,width:photoCardWidth}}>{renderPhoto(photos[index])}</div>)}
    </div>}
  </div>;
}
