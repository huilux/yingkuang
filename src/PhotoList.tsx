import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { PhotoAsset } from "./types";
import { photoListWindow, photoRowHeight, virtualPhotoThreshold } from "./photo-list-window";

/** Only rows in the viewport own image elements; the complete photo data stays in App. */
export function PhotoList({photos,activeId,renderPhoto,empty}:{photos:PhotoAsset[];activeId?:string;renderPhoto:(photo:PhotoAsset)=>ReactNode;empty:ReactNode}) {
  const list=useRef<HTMLDivElement>(null);
  const [view,setView]=useState({top:0,height:0});
  const [focusedId,setFocusedId]=useState<string>();
  const pendingFocus=useRef<{id:string;part:string} | undefined>(undefined);
  const virtual=photos.length>virtualPhotoThreshold;
  const range=photoListWindow(photos.length,view.top,view.height);
  const indexes=Array.from({length:range.end-range.start},(_,i)=>range.start+i);
  const focusedIndex=photos.findIndex(photo=>photo.id===focusedId);
  if(virtual && focusedIndex>=0 && !indexes.includes(focusedIndex))indexes.push(focusedIndex);
  indexes.sort((a,b)=>a-b);

  function updateView(){const node=list.current;if(node)setView(previous=>previous.top===node.scrollTop && previous.height===node.clientHeight?previous:{top:node.scrollTop,height:node.clientHeight});}
  function show(index:number){
    const node=list.current;if(!node)return;
    const top=index*photoRowHeight;
    if(top<node.scrollTop)node.scrollTop=top;
    else if(top+photoRowHeight>node.scrollTop+node.clientHeight)node.scrollTop=top+photoRowHeight-node.clientHeight;
    updateView();
  }
  useLayoutEffect(()=>{
    const node=list.current;if(!node)return;
    const resize=new ResizeObserver(updateView);resize.observe(node);updateView();return ()=>resize.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(!virtual)return;
    const index=photos.findIndex(photo=>photo.id===activeId);if(index>=0)show(index);
  },[activeId,virtual,photos.length]);
  useLayoutEffect(()=>{
    const target=pendingFocus.current;if(!target)return;
    if(!virtual || !photos.some(photo=>photo.id===target.id)){pendingFocus.current=undefined;return;}
    const row=list.current?.querySelector(`[data-photo-id="${CSS.escape(target.id)}"]`);
    const button=row?.querySelector<HTMLButtonElement>(`.${target.part}`);
    if(button){pendingFocus.current=undefined;button.focus({preventScroll:true});}
  });
  function onKeyDown(event:KeyboardEvent<HTMLDivElement>){
    if(!virtual || event.key!=="Tab" || !(event.target instanceof Element))return;
    const row=event.target.closest<HTMLElement>("[data-photo-id]");if(!row)return;
    const forward=!event.shiftKey && event.target.closest(".photo-open-button");
    const backward=event.shiftKey && event.target.closest(".photo-check-button");
    if(!forward && !backward)return;
    const index=photos.findIndex(photo=>photo.id===row.dataset.photoId)+(forward?1:-1),photo=photos[index];if(!photo)return;
    event.preventDefault();event.stopPropagation();
    pendingFocus.current={id:photo.id,part:forward?"photo-check-button":"photo-open-button"};setFocusedId(photo.id);show(index);
  }
  return <div className="photo-list" ref={list} onScroll={updateView} onKeyDown={onKeyDown}
    onFocusCapture={event=>{if(virtual)setFocusedId((event.target as HTMLElement).closest<HTMLElement>("[data-photo-id]")?.dataset.photoId);}}
    onBlurCapture={event=>{if(!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))setFocusedId(undefined);}}>
    {!photos.length?empty:!virtual?photos.map(renderPhoto):<div className="virtual-photo-list" role="list" aria-label="项目照片" style={{height:photos.length*photoRowHeight}}>
      {indexes.map(index=><div className="virtual-photo-slot" role="listitem" aria-posinset={index+1} aria-setsize={photos.length} key={photos[index].id} data-photo-id={photos[index].id} style={{top:index*photoRowHeight,height:photoRowHeight}}>{renderPhoto(photos[index])}</div>)}
    </div>}
  </div>;
}
