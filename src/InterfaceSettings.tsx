import { useId, useState } from "react";
import { GearSix } from "@phosphor-icons/react";
import { Modal } from "./Modal";
import { SelectControl } from "./SelectControl";
import { defaultUiPreferences, parseUiPreferences, uiPreferencesKey, type UiPreferences } from "./ui-preferences";

export function useInterfaceSettings() {
  const [initial] = useState(() => { try { return {value:parseUiPreferences(localStorage.getItem(uiPreferencesKey)),error:""}; } catch (error) { return {value:defaultUiPreferences(),error:String(error)}; } });
  const [value,setValue] = useState(initial.value);
  const [error,setError] = useState(initial.error);
  const [open,setOpen] = useState(false);
  return {value,error,open,setOpen,save(next:UiPreferences) {
    const source=JSON.stringify(next); const valid=parseUiPreferences(source);
    localStorage.setItem(uiPreferencesKey,source);setValue(valid);setError("");setOpen(false);
  }};
}

export function InterfaceSettingsButton({onClick}:{onClick:()=>void}) {
  return <button className="icon-button" type="button" aria-label="界面设置" title="界面字号与侧栏设置" onClick={onClick}><GearSix aria-hidden="true" /></button>;
}

export function InterfaceSettingsDialog({settings}:{settings:ReturnType<typeof useInterfaceSettings>}) {
  const title=useId(),[draft,setDraft]=useState(settings.value),[error,setError]=useState(settings.error);
  const patch=(next:Partial<UiPreferences>)=>setDraft(current=>({...current,...next}));
  return <Modal onClose={()=>settings.setOpen(false)}><section className="compact-dialog interface-settings-dialog" role="dialog" aria-modal="true" aria-labelledby={title}>
    <div className="compact-dialog-header"><h2 id={title}>界面设置</h2></div>
    <div className="compact-dialog-body">
      <p>只调整操作界面，照片、水印字号与导出保持原样。</p>
      <label className="field"><span>界面字号</span><SelectControl aria-label="界面字号" value={draft.textScale} onChange={event=>patch({textScale:Number(event.currentTarget.value) as UiPreferences["textScale"]})}><option value={1}>标准 · 100%</option><option value={1.15}>较大 · 115%</option><option value={1.3}>大 · 130%</option></SelectControl></label>
      <label className="check-field"><input type="checkbox" checked={draft.libraryVisible} onChange={event=>patch({libraryVisible:event.currentTarget.checked})} /><span>显示左侧面板</span></label>
      <label className="field"><span>左侧面板宽度</span><input className="text-input" type="number" aria-label="左侧面板宽度" min={180} max={360} value={draft.libraryWidth} onChange={event=>patch({libraryWidth:Number(event.currentTarget.value)})} /></label>
      <label className="check-field"><input type="checkbox" checked={draft.inspectorVisible} onChange={event=>patch({inspectorVisible:event.currentTarget.checked})} /><span>显示属性侧栏</span></label>
      <label className="field"><span>属性侧栏宽度</span><input className="text-input" type="number" aria-label="属性侧栏宽度" min={280} max={420} value={draft.inspectorWidth} onChange={event=>patch({inspectorWidth:Number(event.currentTarget.value)})} /></label>
      <small className="field-hint">小窗口会限制侧栏宽度，为画布保留空间。可随时从顶部齿轮重新显示侧栏。</small>
      {error&&<p className="field-message" role="alert">{error}</p>}
    </div>
    <footer><button className="button secondary" type="button" onClick={()=>{setDraft(defaultUiPreferences());setError("");}}>恢复默认</button><button className="button secondary" type="button" onClick={()=>settings.setOpen(false)}>取消</button><button className="button primary" type="button" onClick={()=>{try{settings.save(draft);}catch(cause){setError(String(cause));}}}>保存界面设置</button></footer>
  </section></Modal>;
}
