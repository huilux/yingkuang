import { useState } from 'react';
import { SelectControl } from './SelectControl';
import { emptyTemplateBrowse, emptyTemplateOrganization, parseTemplateOrganization, templateOrganizationKey, templateTags, type TemplateBrowse, type TemplateOrganization } from './template-organization';
export function useTemplateOrganization(){
 const [initial]=useState(()=>{try{return {value:parseTemplateOrganization(localStorage.getItem(templateOrganizationKey)),error:''};}catch(error){return {value:emptyTemplateOrganization(),error:String(error)};}});
 const [value,setValue]=useState(initial.value),[error,setError]=useState(initial.error),[blocked,setBlocked]=useState(!!initial.error);
 function update(next:TemplateOrganization){if(blocked)return;try{const source=JSON.stringify(next),validated=parseTemplateOrganization(source);localStorage.setItem(templateOrganizationKey,source);setValue(validated);setError('');}catch(error){setError(`收藏与标签未保存：${String(error)}`);}}
 function reset(){try{const next=emptyTemplateOrganization();localStorage.setItem(templateOrganizationKey,JSON.stringify(next));setValue(next);setError('');setBlocked(false);}catch(error){setError(String(error));}}
 return {value,error,blocked,update,reset};
}
export type TemplateOrganizationControl=ReturnType<typeof useTemplateOrganization>;
export function TemplateBrowseControls({value,onChange,organization,templateIds}:{value:TemplateBrowse;onChange:(value:TemplateBrowse)=>void;organization:TemplateOrganizationControl;templateIds:string[]}){
 const tags=[...new Set(templateIds.flatMap(id=>templateTags(organization.value,id)))].sort((a,b)=>a.localeCompare(b));
 return <div className="template-browse-controls" role="group" aria-label="查找模板">
  <label>搜索模板<input type="search" className="text-input" aria-label="搜索模板" value={value.query} placeholder="名称、说明、标签" onChange={event=>onChange({...value,query:event.currentTarget.value})}/></label>
  <label>标签<SelectControl aria-label="筛选模板标签" value={value.tag} onChange={event=>onChange({...value,tag:event.currentTarget.value})}><option value="">全部标签</option>{tags.map(tag=><option key={tag} value={tag}>{tag}</option>)}{value.tag&&!tags.includes(value.tag)&&<option value={value.tag}>{value.tag}</option>}</SelectControl></label>
  <label>预览方向<SelectControl aria-label="模板预览方向" value={value.orientation} onChange={event=>onChange({...value,orientation:event.currentTarget.value as TemplateBrowse['orientation']})}><option value="auto">跟随照片</option><option value="landscape">横图预览</option><option value="portrait">竖图预览</option></SelectControl></label>
  <label className="check-field"><input type="checkbox" aria-label="仅显示收藏模板" checked={value.favoritesOnly} onChange={event=>onChange({...value,favoritesOnly:event.currentTarget.checked})}/><span>仅看收藏</span></label>
  <button className="button secondary" type="button" onClick={()=>onChange(emptyTemplateBrowse)}>清除模板筛选</button>
  {organization.error&&<p className="field-message" role="alert">{organization.error}{organization.blocked&&<button type="button" onClick={organization.reset}>重置收藏与标签记录</button>}</p>}
 </div>;
}
