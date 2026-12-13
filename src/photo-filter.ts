import type { PhotoAsset, PhotoMetadata } from './types';
export type PhotoDirection='all'|'landscape'|'portrait'|'square';
export type PhotoSort='import'|'fileName'|'capturedAt'|'iso'|'focalLength';
export type PhotoFilter={query:string;direction:PhotoDirection;camera?:string;lens?:string;isoMin?:string;isoMax?:string;dateFrom?:string;dateTo?:string;sort?:PhotoSort;descending?:boolean};
export const emptyPhotoFilter:PhotoFilter={query:'',direction:'all'};
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase();
type FilterPhoto=Pick<PhotoAsset,'fileName'|'width'|'height'>&Partial<Pick<PhotoAsset,'metadata'|'overrides'>>;
const metadata=(photo:FilterPhoto,key:keyof PhotoMetadata)=>photo.overrides?.[key]??photo.metadata?.[key]??'';
export function numericMetadata(value:string):number|undefined {
 const match=value.replace(/,/g,'').match(/^(?:ISO\s*|f\/?\s*)?(\d+(?:\.\d+)?)(?:\s*mm)?$/i);if(!match)return;
 const result=Number(match[1]);return Number.isFinite(result)?result:undefined;
}
export function photoDate(value:string){
 const match=value.match(/^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/);if(!match)return '';
 const [,year,month,day,hour='00',minute='00',second='00']=match;
 const date=new Date(`${year}-${month}-${day}T00:00:00Z`);
 return Number.isNaN(+date)||date.toISOString().slice(0,10)!==`${year}-${month}-${day}`?'':`${year}-${month}-${day}T${hour}:${minute}:${second}`;
}
export function photoFilterActive(filter:PhotoFilter){return !!filter.query.trim()||filter.direction!=='all'||!![filter.camera,filter.lens,filter.isoMin,filter.isoMax,filter.dateFrom,filter.dateTo].some(value=>value?.trim());}
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
export function filterPhotos<T extends FilterPhoto>(photos:T[],filter:PhotoFilter):T[]{
 const query=normalize(filter.query.trim()),camera=normalize(filter.camera?.trim()??''),lens=normalize(filter.lens?.trim()??'');
 const filtered=photos.filter(photo=>{
  const direction=photo.width===photo.height?'square':photo.width>photo.height?'landscape':'portrait';
  if(filter.direction!=='all'&&filter.direction!==direction||!normalize(photo.fileName).includes(query)||!normalize(metadata(photo,'camera')).includes(camera)||!normalize(metadata(photo,'lens')).includes(lens))return false;
  const iso=numericMetadata(metadata(photo,'iso'));
  if([['isoMin',true],['isoMax',false]].some(([key,minimum])=>{const value=filter[key as 'isoMin'|'isoMax'];return !!value&&(iso===undefined||!Number.isFinite(Number(value))||(minimum?iso<Number(value):iso>Number(value)));}))return false;
  const date=photoDate(metadata(photo,'capturedAt')||metadata(photo,'capturedDate')).slice(0,10);
  if(filter.dateFrom&&(!date||date<filter.dateFrom)||filter.dateTo&&(!date||date>filter.dateTo))return false;
  return true;
 });
 const sort=filter.sort??'import';if(sort==='import')return filter.descending?[...filtered].reverse():filtered;
 const key=(photo:T):string|number|undefined=>sort==='fileName'?normalize(photo.fileName):sort==='capturedAt'?photoDate(metadata(photo,'capturedAt')||metadata(photo,'capturedDate'))||undefined:numericMetadata(metadata(photo,sort));
 return filtered.map((photo,index)=>({photo,index,value:key(photo)})).sort((a,b)=>{
  if(a.value===undefined)return b.value===undefined?a.index-b.index:1;if(b.value===undefined)return -1;
  const order=typeof a.value==='number'&&typeof b.value==='number'?a.value-b.value:collator.compare(String(a.value),String(b.value));
  return (filter.descending?-order:order)||a.index-b.index;
 }).map(entry=>entry.photo);
}
export function selectVisiblePhotos(selected:string[],visible:string[],action:'all'|'invert'|'none'):string[]{
 const next=new Set(selected);for(const id of new Set(visible)){if(action==='none'||action==='invert'&&next.has(id))next.delete(id);else next.add(id);}return [...next];
}
export function selectPhotoRange(selected:string[],visible:string[],anchor:string|undefined,target:string,checked:boolean){
 const a=anchor?visible.indexOf(anchor):-1,b=visible.indexOf(target);if(b<0)return selected;
 return selectVisiblePhotos(selected,visible.slice(a<0?b:Math.min(a,b),a<0?b+1:Math.max(a,b)+1),checked?'all':'none');
}
