import type { TemplateRecord } from './types';
export const templateOrganizationKey='yingkuang-template-organization-v1';
export type TemplateOrganization={version:1;favorites:string[];tags:Record<string,string[]>};
export type TemplateBrowse={query:string;favoritesOnly:boolean;tag:string;orientation:'auto'|'landscape'|'portrait'};
export const emptyTemplateBrowse:TemplateBrowse={query:'',favoritesOnly:false,tag:'',orientation:'auto'};
export const emptyTemplateOrganization=():TemplateOrganization=>({version:1,favorites:[],tags:{}});
const normalized=(value:string)=>value.normalize('NFKC').trim().toLowerCase();
const safeId=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=200&&!['__proto__','constructor','prototype'].includes(value);
export function parseTemplateOrganization(source:string|null):TemplateOrganization {
 if(source===null)return emptyTemplateOrganization();if(source.length>2_000_000)throw new Error('模板收藏记录超过大小限制');
 const value=JSON.parse(source);
 if(!value||value.version!==1||!Array.isArray(value.favorites)||value.favorites.length>10000||!value.favorites.every(safeId)||!value.tags||typeof value.tags!=='object'||Array.isArray(value.tags)||Object.keys(value.tags).length>10000)throw new Error('模板收藏与标签记录损坏');
 const tags=Object.fromEntries(Object.entries(value.tags).map(([id,tags])=>{
  if(!safeId(id)||!Array.isArray(tags)||tags.length>10||tags.some(tag=>typeof tag!=='string'||!tag.trim()||tag.length>24))throw new Error('模板标签格式无效（每个模板最多 10 个，每个 24 字）');
  return [id,[...new Map(tags.map(tag=>[normalized(tag),tag.trim()])).values()]];
 }));
 return {version:1,favorites:[...new Set(value.favorites as string[])],tags};
}
export const templateTags=(value:TemplateOrganization,id:string):string[]=>Object.prototype.hasOwnProperty.call(value.tags,id)?value.tags[id]:[];
export function parseTemplateTags(value:string):string[]{
 const tags=[...new Map(value.split(/[,，]/).map(tag=>tag.trim()).filter(Boolean).map(tag=>[normalized(tag),tag])).values()];
 if(tags.length>10||tags.some(tag=>tag.length>24))throw new Error('每个模板最多 10 个标签，每个标签最多 24 字');return tags;
}
export function browseTemplates(templates:TemplateRecord[],organization:TemplateOrganization,filter:TemplateBrowse){
 const words=normalized(filter.query).split(/\s+/).filter(Boolean),tag=normalized(filter.tag);
 return templates.filter(template=>{
  const tags=templateTags(organization,template.id),haystack=normalized([template.name,template.description,...tags].join(' '));
  return (!filter.favoritesOnly||organization.favorites.includes(template.id))&&(!tag||tags.some(value=>normalized(value)===tag))&&words.every(word=>haystack.includes(word));
 });
}
