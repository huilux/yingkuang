import { jpegTargetIssue } from "./jpeg-target.ts";
import { buildExportPlan, createExportRequest, exportFileStem, templateExportSuffix, type ExportIssue, type ExportPlan, type ExportRequest } from "./export-workflow.ts";
import { parseSession } from "./session-storage.ts";
import type { ExportSettings } from "./types";

export const exportPresetsKey = "yingkuang-export-presets-v1";
export type PresetSettings = Omit<ExportSettings,"directory" | "range">;
export type ExportPreset = { id: string; name: string; settings: PresetSettings };
export type ExportJob = { name: string; request: ExportRequest };
const fields = ["format","quality","size","width","height","targetKb","minQuality","longEdge","noUpscale","metadata","includeGps","suffix","suffixMode","collision","pngCompression"] as const;
export function presetSettings(settings: ExportSettings): PresetSettings {
  return Object.fromEntries(fields.filter(key=>settings[key]!==undefined).map(key=>[key,settings[key]])) as PresetSettings;
}
export function applyExportPreset(current: ExportSettings, preset: ExportPreset): ExportSettings {
  return {...current,...presetSettings({...current,...preset.settings}),width:preset.settings.width,height:preset.settings.height,targetKb:preset.settings.targetKb,minQuality:preset.settings.minQuality,directory:current.directory,range:current.range};
}
export function matchesExportPreset(settings: ExportSettings, preset: ExportPreset): boolean {
  return fields.every(key => {
    if((key==='width'||key==='height')&&preset.settings.size!=='exact')return true;
    if(key==='minQuality')return preset.settings.targetKb===undefined||(settings.minQuality??40)===(preset.settings.minQuality??40);
    if(key==='targetKb'||key==='width'||key==='height')return settings[key]===preset.settings[key];
    return preset.settings[key]===undefined||settings[key]===preset.settings[key];
  });
}
export function defaultExportPresets(): ExportPreset[] {
  const base: PresetSettings = {format:"jpeg",quality:92,size:"original",longEdge:6000,noUpscale:true,metadata:"basic",includeGps:false,suffix:"-相框",suffixMode:"template",collision:"number",pngCompression:"standard"};
  return [
    {id:"social",name:"社交分享",settings:{...base,size:"long-edge",longEdge:2400,quality:85,metadata:"none"}},
    {id:"archive",name:"高清留存",settings:base},
  ];
}
export function parseExportPresets(source: string | null): ExportPreset[] {
  if (source === null) return defaultExportPresets();
  const value = JSON.parse(source);
  if (!value || value.version !== 1 || !Array.isArray(value.presets) || value.presets.length > 30) throw new Error("导出预设记录无效，原记录已保留");
  const ids = new Set(), names = new Set();
  return value.presets.map((preset: ExportPreset) => {
    if (!preset || typeof preset.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(preset.id) ||
        typeof preset.name !== "string" || !preset.name.trim() || preset.name.trim().length > 60 || !preset.settings || typeof preset.settings !== "object" ||
        ids.has(preset.id) || names.has(preset.name.trim().toLocaleLowerCase())) throw new Error("导出预设名称、标识或设置无效");
    const settings = preset.settings;
    parseSession(JSON.stringify({paths:[],exportSettings:settings}));
    if (fields.filter(key=>!["suffixMode","width","height","targetKb","minQuality"].includes(key)).some(key=>settings[key]===undefined) ||
        !Number.isInteger(settings.quality) || settings.quality < 1 || settings.quality > 100 ||
        !Number.isInteger(settings.longEdge) || settings.longEdge < 800 || settings.longEdge > 30000 ||
        [...settings.suffix].length > 80 || /[<>:"/\\|?*\u0000-\u001f]/u.test(settings.suffix)) throw new Error("导出预设尺寸、质量或后缀无效");
    if(settings.size==='exact'&&(!Number.isInteger(settings.width)||!Number.isInteger(settings.height)||(settings.width??0)<16||(settings.height??0)<16||(settings.width??0)>30000||(settings.height??0)>30000||(settings.width??0)*(settings.height??0)>256_000_000||(settings.width??0)/(settings.height??1)<.1||(settings.width??0)/(settings.height??1)>10))throw new Error("精确导出尺寸无效");
    const targetIssue=jpegTargetIssue(settings);if(targetIssue)throw new Error(targetIssue);
    ids.add(preset.id); names.add(preset.name.trim().toLocaleLowerCase());
    return {id:preset.id,name:preset.name.trim(),settings:presetSettings({...settings,directory:"",range:"current"})};
  });
}

/** Each checked preset has its own summary, validation and frozen request. */
export function buildPresetBatch(input: Parameters<typeof buildExportPlan>[0], presets: ExportPreset[], selected: string[], freeze = true) {
  const ids = [...new Set(selected)];
  const chosen = ids.map(id => presets.find(preset => preset.id === id));
  if (chosen.some(preset => !preset)) {
    const issue: ExportIssue = { field: "preflight", message: "选择的导出预设已不存在，请重新选择" };
    return { jobs: [] as ExportJob[], plans: [] as ExportPlan[], jobIssues: [] as ExportIssue[][],
      plan: buildExportPlan(input, freeze), issues: [issue] };
  }
  const plans: ExportPlan[] = [];
  const jobs: ExportJob[] = (chosen.length ? chosen : [undefined]).map(preset => {
    const settings = preset ? applyExportPreset(input.settings, preset) : { ...input.settings };
    const plan = buildExportPlan({ ...input, settings }, freeze);
    if (preset) {
      // Use the preset's stable library position, not its order of selection.
      const marker = `${[...templateExportSuffix(preset.name)].slice(0, 25).join("")}-${presets.indexOf(preset) + 1}`;
      const limit = 80 - [...marker].length;
      for (const item of plan.items) {
        item.outputSuffix = [...(item.outputSuffix ?? settings.suffix)].slice(0, limit).join("") + marker;
      }
      const sample = input.photos.find(photo => photo.path === plan.items[0]?.path);
      plan.sampleFileName = `${exportFileStem(sample)}${plan.items[0]?.outputSuffix ?? ""}.${settings.format === "png" ? "png" : "jpg"}`;
    }
    plans.push(plan);
    if (freeze && settings.suffixMode === "template") settings.suffix = "";
    return {
      name: preset?.name ?? "",
      request: freeze ? createExportRequest(plan.items, settings) : { items: plan.items, settings },
    };
  });
  const issues = plans.flatMap((plan, index) => plan.issues.map(issue => ({
    ...issue, message: jobs[index].name ? `${jobs[index].name}：${issue.message}` : issue.message,
  })));
  const plan = { ...plans[0], estimatedPixels: plans.reduce((sum, item) => sum + item.estimatedPixels, 0) };
  return { jobs, plans, plan, jobIssues: plans.map(plan => plan.issues), issues };
}
