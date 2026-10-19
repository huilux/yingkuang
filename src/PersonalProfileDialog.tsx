import { useId, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import { Modal } from "./Modal";
import { SelectControl } from "./SelectControl";
import { importSignatureImage } from "./signature-image";
import { personalProfileKey, type PersonalProfile } from "./personal-profile";

export function PersonalProfileDialog({ profile, error, onSave, onReset, onClose }: {
  profile: PersonalProfile; error: string; onSave: (profile: PersonalProfile) => void; onReset: () => void; onClose: () => void;
}) {
  const title = useId(), input = useRef<HTMLInputElement>(null);
  const [draft,setDraft] = useState(() => structuredClone(profile));
  const [issue,setIssue] = useState("");
  const [busy,setBusy] = useState(false);
  async function importImage(file?: File) {
    if (!file || busy) return;
    if (draft.signatures.length >= 12) { setIssue("最多保存 12 张签名，请先删除不用的签名"); return; }
    setBusy(true);setIssue("");
    try {
      const dataUrl = await importSignatureImage(file);
      const existing = draft.signatures.find(asset => asset.dataUrl === dataUrl);
      const id = existing?.id ?? crypto.randomUUID();
      setDraft(current => ({...current,activeSignatureId:id,signatures:existing ? current.signatures : [...current.signatures,{id,name:file.name.replace(/\.png$/i,"").slice(0,120),dataUrl}]}));
    } catch (error) { setIssue(String(error)); }
    finally { setBusy(false); }
  }
  function downloadRaw() {
    const link=document.createElement("a");
    const url=URL.createObjectURL(new Blob([localStorage.getItem(personalProfileKey) ?? ""],{type:"application/json"}));
    link.href=url;link.download="映框-个人署名-恢复备份.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <Modal onClose={busy ? undefined : onClose}><section className="dialog personal-profile-dialog" role="dialog" aria-modal="true" aria-labelledby={title}>
    <div className="section-heading"><h2 id={title}>个人署名与签名库</h2><button className="icon-button" type="button" aria-label="关闭个人署名" disabled={busy} onClick={onClose}><X /></button></div>
    <p className="selection-note">保存在本机。模板引用这些内容，原图及原始 EXIF 保持不变。</p>
    {error ? <div role="alert"><p>{error}</p><button className="button secondary" type="button" onClick={downloadRaw}>导出原始记录</button><button className="button secondary" type="button" onClick={()=>{onReset();setDraft({version:1,name:"",copyright:"",activeSignatureId:"",signatures:[]});}}>清空损坏记录并重建</button></div> : <>
      <label className="field"><span>摄影师姓名</span><input data-modal-initial className="text-input" maxLength={200} value={draft.name} onChange={event=>setDraft({...draft,name:event.currentTarget.value})} /></label>
      <label className="field"><span>版权文字</span><input className="text-input" maxLength={2000} placeholder="例如 © Ming · All rights reserved" value={draft.copyright} onChange={event=>setDraft({...draft,copyright:event.currentTarget.value})} /></label>
      <label className="field"><span>当前 PNG 签名</span><SelectControl aria-label="当前 PNG 签名" value={draft.activeSignatureId} onChange={event=>setDraft({...draft,activeSignatureId:event.currentTarget.value})}><option value="">不使用图片签名</option>{draft.signatures.map(asset=><option key={asset.id} value={asset.id}>{asset.name}</option>)}</SelectControl></label>
      <div className="signature-library">{draft.signatures.map(asset=><div className="signature-card" key={asset.id}><button type="button" aria-pressed={asset.id===draft.activeSignatureId} aria-label={`使用签名 ${asset.name}`} onClick={()=>setDraft({...draft,activeSignatureId:asset.id})}><img src={asset.dataUrl} alt={asset.name} /><span title={asset.name}>{asset.name}</span></button><button type="button" aria-label={`删除签名 ${asset.name}`} onClick={()=>setDraft({...draft,activeSignatureId:draft.activeSignatureId===asset.id?"":draft.activeSignatureId,signatures:draft.signatures.filter(item=>item.id!==asset.id)})}>删除</button></div>)}</div>
      <input className="visually-hidden" ref={input} type="file" accept="image/png" aria-label="选择 PNG 签名文件" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";void importImage(file);}} />
      <button className="button secondary" type="button" disabled={busy} onClick={()=>input.current?.click()}>{busy ? "正在处理签名…" : "导入 PNG 签名"}</button>
      <p className="selection-note">支持透明背景，最多 12 张。导入时清除图片附加信息并将长边限制到 2048px；在「添加参数」中选择个人姓名、个人版权或图片签名。</p>
    </>}
    {issue && <p role="alert" className="field-message">{issue}</p>}
    <div className="dialog-footer"><button className="button secondary" type="button" disabled={busy} onClick={onClose}>取消</button><button className="button primary" type="button" disabled={busy || !!error} onClick={()=>{try{onSave(draft);onClose();}catch(error){setIssue(String(error));}}}>保存个人署名</button></div>
  </section></Modal>;
}
