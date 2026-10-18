import { useState } from "react";
import { SelectControl } from "./SelectControl";
import { exportPresetsKey, parseExportPresets, presetSettings, applyExportPreset, type ExportPreset } from "./export-presets";
import type { ExportSettings } from "./types";

export function useExportPresets() {
  const [initial]=useState(()=>{try{return {presets:parseExportPresets(localStorage.getItem(exportPresetsKey)),error:""};}catch(error){return {presets:[] as ExportPreset[],error:String(error)};}});
  const [presets,setPresets]=useState(initial.presets);
  const [error,setError]=useState(initial.error);
  function save(next: ExportPreset[]) {
    if(error)throw new Error(error);
    const source=JSON.stringify({version:1,presets:next});parseExportPresets(source);localStorage.setItem(exportPresetsKey,source);setPresets(next);
  }
  function reset() {localStorage.removeItem(exportPresetsKey);setPresets(parseExportPresets(null));setError("");}
  return {presets,error,save,reset};
}

export function ExportPresetControls({library,settings,onSettings,selected,onSelected}: {
  library: ReturnType<typeof useExportPresets>; settings: ExportSettings; onSettings: (settings: ExportSettings)=>void; selected: string[]; onSelected: (ids:string[])=>void;
}) {
  const [active,setActive]=useState("");
  const [name,setName]=useState("");
  const [issue,setIssue]=useState("");
  function store(replace: boolean) {
    try {
      const title=name.trim();if(!title || title.length>60)throw new Error("预设名称须为 1–60 个字符");
      const id=replace ? active : crypto.randomUUID();
      if(!id)throw new Error("请先选择要更新的预设");
      const preset={id,name:title,settings:presetSettings(settings)};
      library.save(replace?library.presets.map(item=>item.id===id?preset:item):[...library.presets,preset]);
      setActive(id);setIssue("");
    }catch(error){setIssue(String(error));}
  }
  function downloadRaw() {
    const link=document.createElement("a"),url=URL.createObjectURL(new Blob([localStorage.getItem(exportPresetsKey)??""],{type:"application/json"}));link.href=url;link.download="映框-导出预设-恢复备份.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className="export-section export-preset-controls">
    <h3>导出预设</h3>
    {library.error ? <div role="alert"><p>{library.error}；仍可使用当前设置导出。</p><button className="button secondary" type="button" onClick={downloadRaw}>导出原始记录</button><button className="button secondary" type="button" onClick={library.reset}>清空损坏记录并重建</button></div> : <>
      <label className="field"><span>应用一套预设</span><SelectControl aria-label="导出预设" value={active} onChange={event=>{const id=event.currentTarget.value;setActive(id);setIssue("");const preset=library.presets.find(item=>item.id===id);if(preset){setName(preset.name);onSelected([]);onSettings(applyExportPreset(settings,preset));}}}><option value="">当前设置</option>{library.presets.map(preset=><option key={preset.id} value={preset.id}>{preset.name}</option>)}</SelectControl></label>
      <label className="field"><span>预设名称</span><input className="text-input" aria-label="导出预设名称" maxLength={60} value={name} onChange={event=>setName(event.currentTarget.value)} /></label>
      <div className="preset-actions"><button className="button secondary" type="button" disabled={selected.length>0} onClick={()=>store(false)}>另存导出预设</button><button className="button secondary" type="button" disabled={!active || selected.length>0} onClick={()=>store(true)}>更新导出预设</button><button className="button secondary" type="button" disabled={!active} onClick={()=>{try{library.save(library.presets.filter(item=>item.id!==active));onSelected(selected.filter(id=>id!==active));setActive("");setName("");setIssue("");}catch(error){setIssue(String(error));}}}>删除预设</button></div>
      <fieldset className="multi-preset-options"><legend>一次导出多个规格（可选）</legend>{library.presets.map(preset=><label className="check-field" key={preset.id}><input type="checkbox" aria-label={`导出规格 ${preset.name}`} checked={selected.includes(preset.id)} onChange={event=>onSelected(event.currentTarget.checked?[...selected,preset.id]:selected.filter(id=>id!==preset.id))} /><span><strong>{preset.name}</strong><small>{preset.settings.format.toUpperCase()} · {preset.settings.size==="original"?"原始像素":`${preset.settings.longEdge}px 长边`} · {preset.settings.metadata==="none"?"不保留元数据":preset.settings.includeGps?"保留元数据和 GPS":"保留元数据，不保留 GPS"}</small></span></label>)}</fieldset>
      {selected.length>0 && <p className="field-hint">使用勾选规格各自保存的配置，输出目录与照片范围共用。文件名附加规格名称和序号。<button className="restore-field" type="button" onClick={()=>onSelected([])}>改用当前设置</button></p>}
    </>}
    {issue && <p className="field-message" role="alert">{issue}</p>}
  </section>;
}
