export const uiPreferencesKey = "yingkuang-ui-preferences-v1";
export type MotionPreference = "smooth" | "quiet" | "off";
export type Keymap = "standard" | "vim";
export const filmstripLayouts = ["canvas", "left", "right", "full"] as const;
export type FilmstripLayout = (typeof filmstripLayouts)[number];
export type UiPreferences = {
  keymap: Keymap;
  motion: MotionPreference;
  version: 1;
  textScale: 1 | 1.15 | 1.3;
  libraryWidth: number;
  inspectorWidth: number;
  libraryVisible: boolean;
  inspectorVisible: boolean;
  filmstripHeight?: number;
  filmstripLayout: FilmstripLayout;
  collapsedFrameSections?: string[];
};
export const defaultUiPreferences = (): UiPreferences => ({
  version: 1,
  keymap: "standard",
  motion: "smooth",
  textScale: 1,
  filmstripLayout: "canvas",
  libraryWidth: 240,
  inspectorWidth: 332,
  libraryVisible: false,
  inspectorVisible: true,
});
export function parseUiPreferences(source: string | null): UiPreferences {
  if (!source) return defaultUiPreferences();
  const value = JSON.parse(source);
  if (
    !value ||
    value.version !== 1 ||
    (value.motion !== undefined && !["smooth", "quiet", "off"].includes(value.motion)) ||
    (value.keymap !== undefined && !["standard", "vim"].includes(value.keymap)) ||
    ![1, 1.15, 1.3].includes(value.textScale) ||
    !Number.isInteger(value.libraryWidth) ||
    value.libraryWidth < 180 ||
    value.libraryWidth > 360 ||
    !Number.isInteger(value.inspectorWidth) ||
    value.inspectorWidth < 280 ||
    value.inspectorWidth > 420 ||
    (value.collapsedFrameSections !== undefined &&
      (!Array.isArray(value.collapsedFrameSections) ||
        value.collapsedFrameSections.some(
          (id: unknown) => !["appearance", "spacing", "regions"].includes(String(id)),
        ))) ||
    (value.filmstripLayout !== undefined && !filmstripLayouts.includes(value.filmstripLayout)) ||
    (value.filmstripHeight !== undefined &&
      (!Number.isInteger(value.filmstripHeight) || value.filmstripHeight < 64 || value.filmstripHeight > 192)) ||
    typeof value.libraryVisible !== "boolean" ||
    typeof value.inspectorVisible !== "boolean"
  )
    throw new Error("界面设置无法读取，可恢复默认设置。");
  return {
    version: 1,
    keymap: value.keymap ?? "standard",
    motion: value.motion ?? "smooth",
    textScale: value.textScale,
    filmstripLayout: value.filmstripLayout ?? "canvas",
    libraryWidth: value.libraryWidth,
    inspectorWidth: value.inspectorWidth,
    libraryVisible: value.libraryVisible,
    inspectorVisible: value.inspectorVisible,
    ...(value.filmstripHeight ? { filmstripHeight: value.filmstripHeight } : {}),
    ...(value.collapsedFrameSections
      ? { collapsedFrameSections: [...new Set<string>(value.collapsedFrameSections)] }
      : {}),
  };
}
