import type { projectDependencies } from "./project-migration";
import type { PhotoAsset } from "./types";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import { Modal } from "./Modal";
import type { ProjectInfo } from "./session-storage";
import type { RecentProject } from "./project-files";

export function ProjectDialog({dependencies,relink,onLocate,onApplyRelink,onCancelRelink,onPortable,project,dirty,busy,reading,status,error,recent,onSave,onOpen,onNew,onRemoveRecent,onCancelRead,onClose}: {
  dependencies:ReturnType<typeof projectDependencies>;relink?:{pairs:{oldPath:string;photo:PhotoAsset}[];unresolved:number};onLocate:()=>void;onApplyRelink:()=>void;onCancelRelink:()=>void;onPortable:(name:string)=>void;
  project?:ProjectInfo;dirty:boolean;busy:boolean;reading:boolean;status:string;error:string;recent:RecentProject[];
  onSave:(name:string,asNew:boolean)=>void;onOpen:(path?:string)=>void;onNew:(name:string)=>void;onRemoveRecent:(path:string)=>void;onCancelRead:()=>void;onClose:()=>void;
}) {
  const title=useId(),[name,setName]=useState(project?.name ?? "未命名项目");
  const nameInput=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{
    const input=nameInput.current;
    if(!busy && input && !input.closest('[role="dialog"]')?.contains(document.activeElement))input.focus();
  },[busy]);
  return <Modal onClose={busy?undefined:onClose}><section className="compact-dialog project-dialog" role="dialog" aria-modal="true" aria-labelledby={title} aria-busy={busy}>
    <div className="compact-dialog-header"><div><span>{project?.path?(dirty?"有未保存的修改":"项目已保存"):"尚未保存项目文件"}</span><h2 id={title}>项目</h2></div><button className="icon-button" type="button" aria-label="关闭项目窗口" disabled={busy} onClick={onClose}><X /></button></div>
    <div className="compact-dialog-body">
      <label className="field"><span>项目名称</span><input ref={nameInput} className="text-input" aria-label="项目名称" data-modal-initial={busy?undefined:true} maxLength={120} value={name} disabled={busy} onChange={event=>setName(event.currentTarget.value)} /></label>
      {project?.path && <p className="project-file-path"><strong>当前文件</strong><code>{project.path}</code></p>}
      <div className="project-actions"><button className="button primary" type="button" disabled={busy||!name.trim()} onClick={()=>onSave(name,false)}>保存项目</button><button className="button secondary" type="button" disabled={busy||!name.trim()} onClick={()=>onSave(name,true)}>另存项目</button><button className="button secondary" type="button" disabled={busy} onClick={()=>onOpen()}>打开项目文件</button><button className="button secondary" type="button" disabled={busy||!name.trim()} onClick={()=>onNew(name)}>新建空白项目</button></div>
      <p>项目保存照片路径、裁切、排版和模板快照，不复制原图、字体或个人署名库。打开项目不会替换本机模板库。移动原图后可重新定位。</p>
      <section className="project-dependencies" aria-label="项目迁移与依赖"><h3>迁移与依赖</h3>
        <p>便携项目复制全部原图，保留相对路径、排版与模板快照。自定义字体和个人署名需在目标电脑重新导入或设置。</p>
        <button className="button secondary" disabled={busy||!name.trim()||dependencies.missingOriginals>0} onClick={()=>onPortable(name)}>保存便携项目文件夹</button>
        <p>缺失原图：{dependencies.missingOriginals} 张</p>
        {dependencies.customFonts.map(font=><p key={font.family} className="dependency-path">自定义字体：{font.family} · {font.available?'本机可用，迁移后需导入':'缺失，请重新导入'}</p>)}
        {dependencies.personalFields.map(field=><p key={field.source}>个人{field.source==='profileName'?'署名':field.source==='profileCopyright'?'版权':'PNG 签名'}：{field.available?'本机已设置，迁移后需设置':'尚未设置'}</p>)}
        {!dependencies.customFonts.length&&!dependencies.personalFields.length&&<p>字体使用内置资源，没有个人署名依赖。</p>}
        {dependencies.missingOriginals>0&&<button className="button secondary" disabled={busy} onClick={onLocate}>按目录重新定位原图</button>}
        {relink&&<div className="directory-relink" role="region" aria-label="目录重定位预览"><p>可恢复 {relink.pairs.length} 张；未匹配、重名歧义或尺寸不符 {relink.unresolved} 张，需单独定位。</p><p>请核对路径。同名同尺寸仍可能是不同照片。</p>{relink.pairs.map(pair=><p className="dependency-path" key={pair.oldPath}>{pair.oldPath} → {pair.photo.path}</p>)}<button className="button secondary" onClick={onCancelRelink}>取消目录重定位</button><button className="button primary" disabled={!relink.pairs.length} onClick={onApplyRelink}>确认恢复匹配照片</button></div>}
      </section>
      {status && <p role="status">{status}</p>}{error && <p role="alert" className="field-message">{error}</p>}
      {reading && <button className="button secondary" type="button" onClick={onCancelRead}>停止读取项目</button>}
      {!!recent.length && <section className="recent-projects" aria-label="最近项目"><h3>最近项目</h3>{recent.map(item=><div key={item.path}><button type="button" disabled={busy} aria-label={`打开最近项目 ${item.name}`} onClick={()=>onOpen(item.path)}><strong title={item.name}>{item.name}</strong><small title={item.path}>{item.path}</small></button><button className="icon-button" type="button" disabled={busy} aria-label={`移除最近项目记录 ${item.name}`} onClick={()=>onRemoveRecent(item.path)}><X /></button></div>)}</section>}
    </div>
    <footer><button className="button secondary" type="button" disabled={busy} onClick={onClose}>返回编辑</button></footer>
  </section></Modal>;
}
