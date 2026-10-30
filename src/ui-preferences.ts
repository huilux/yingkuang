export const uiPreferencesKey = "yingkuang-ui-preferences-v1";
export type UiPreferences = {version:1;textScale:1|1.15|1.3;libraryWidth:number;inspectorWidth:number;libraryVisible:boolean;inspectorVisible:boolean;collapsedFrameSections?:string[]};
export const defaultUiPreferences = (): UiPreferences => ({version:1,textScale:1,libraryWidth:240,inspectorWidth:332,libraryVisible:true,inspectorVisible:true});
export function parseUiPreferences(source: string | null): UiPreferences {
  if (!source) return defaultUiPreferences();
  const value = JSON.parse(source);
  if (!value || value.version !== 1 || ![1,1.15,1.3].includes(value.textScale) ||
      !Number.isInteger(value.libraryWidth) || value.libraryWidth < 180 || value.libraryWidth > 360 ||
      !Number.isInteger(value.inspectorWidth) || value.inspectorWidth < 280 || value.inspectorWidth > 420 ||
      (value.collapsedFrameSections!==undefined && (!Array.isArray(value.collapsedFrameSections)||value.collapsedFrameSections.some((id:unknown)=>!["appearance","spacing","regions"].includes(String(id))))) ||
      typeof value.libraryVisible !== "boolean" || typeof value.inspectorVisible !== "boolean") throw new Error("界面设置无法读取，可恢复默认设置。");
  return {version:1,textScale:value.textScale,libraryWidth:value.libraryWidth,inspectorWidth:value.inspectorWidth,libraryVisible:value.libraryVisible,inspectorVisible:value.inspectorVisible,...(value.collapsedFrameSections?{collapsedFrameSections:[...new Set<string>(value.collapsedFrameSections)]}:{})};
}
