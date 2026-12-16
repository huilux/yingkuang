import type { Keymap } from "../ui-preferences";

// Both the command search and the key dispatcher use the same action IDs.
// Vim commands describe normal mode only. Inputs and popups own their keys.
export const commandCatalog = [
  ["importPhotos", "添加照片", "import open-photo add o", "Ctrl + I", "o"],
  ["importFolder", "导入文件夹", "folder dir"],
  ["open", "打开项目", "open edit", "Ctrl + O", ":open"],
  ["save", "保存项目", "w write save", "Ctrl + S", ":w"],
  ["saveAs", "项目另存为", "saveas", "Ctrl + Shift + S"],
  ["grid", "照片总览 / 逐张编辑", "grid browse", "G", "b"],
  ["detail", "返回逐张编辑", "detail", "D", "d"],
  ["find", "搜索文件名", "find search", "Ctrl + F", "/"],
  ["locate", "在胶片栏中定位当前照片", "locate current filmstrip 回到当前 缩略图栏", ".", "."],
  ["previous", "上一张照片", "prev previous", "[", "k"],
  ["next", "下一张照片", "next", "]", "j"],
  ["first", "第一张照片", "first", "Home", "gg"],
  ["last", "最后一张照片", "last", "End", "G"],
  ["check", "切换当前照片勾选", "select toggle", "V", "v"],
  ["all", "勾选可见照片", "all"],
  ["none", "取消可见照片勾选", "none"],
  ["invert", "反选可见照片", "invert"],
  ["templates", "浏览模板", "template styles", "1", "t"],
  ["frame", "编辑相框", "frame border", "2", "r"],
  ["layers", "水印图层", "layers watermarks", "3", "w"],
  ["info", "查看原片信息与 EXIF", "info metadata", "I", "I"],
  ["caption", "添加文字水印", "text caption", "T", "a"],
  ["parameter", "添加参数水印", "add parameter exif"],
  ["profile", "个人署名与签名库", "signature profile"],
  ["manager", "管理模板库", "manage"],
  ["settings", "界面设置与快捷键方案", "set settings shortcut vim 动效 动画 motion", "Ctrl + ,", ":set"],
  ["checkPhotos", "检查照片", "inspect problems"],
  ["copyLayout", "复制当前照片排版", "copy layout 复制设置", "Ctrl + Shift + C"],
  ["pasteLayout", "粘贴排版到当前照片", "paste layout 粘贴设置", "Ctrl + Shift + V"],
  ["batch", "批量复制设置", "batch copy"],
  ["crop", "裁切与旋转", "crop rotate"],
  ["collage", "拼图", "collage contact", "Ctrl + M", "c"],
  ["undo", "撤销", "undo", "Ctrl + Z", "u"],
  ["redo", "重做", "redo", "Ctrl + Shift + Z", "Ctrl + R"],
  ["history", "编辑历史", "history 历史记录 回退"],
  ["focus", "切换专注编辑", "focus", "F", "f"],
  ["split", "切换双栏编辑", "split"],
  ["panel", "展开或收起属性侧栏", "panel"],
  ["fit", "画布适应窗口", "fit", "0", "0"],
  ["preview", "成品预览", "preview proof", "P", "p"],
  ["fullscreen", "纯图片全屏预览", "fullscreen", "F11", "F11"],
  ["exportPhotos", "导出照片", "export", "Ctrl + E", "e"],
  ["help", "快捷键帮助", "help keys", "?", "?"],
] as const;
export type CommandId = (typeof commandCatalog)[number][0];
export type ActionId = CommandId | "commands" | "exitFocus" | "edit" | "returnToCanvas";
export type Actions = Partial<Record<ActionId, () => void>>;
export function findCommands(actions: Actions, query: string) {
  const q = query.trim().replace(/^:/, "").trim().toLowerCase();
  return commandCatalog
    .filter(
      ([id, label, aliases]) =>
        actions[id] && (!q || [id, label, aliases].some((value) => value.toLowerCase().includes(q))),
    )
    .sort((a, b) => Number(b[2].split(" ").includes(q)) - Number(a[2].split(" ").includes(q)));
}

type Chord = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
export const directions: Record<string, string> = {
  h: "ArrowLeft",
  j: "ArrowDown",
  k: "ArrowUp",
  l: "ArrowRight",
};
const common: Record<string, ActionId> = {
  "?": "help",
  F11: "fullscreen",
  Escape: "exitFocus",
  "1": "templates",
  "2": "frame",
  "3": "layers",
  "0": "fit",
  ".": "locate",
  "。": "locate",
  "[": "previous",
  "]": "next",
};
const standard: Record<string, ActionId> = {
  g: "grid",
  d: "detail",
  i: "info",
  f: "focus",
  p: "preview",
  v: "check",
  t: "caption",
};
const vim: Record<string, ActionId> = {
  b: "grid",
  d: "detail",
  f: "focus",
  o: "importPhotos",
  v: "check",
  p: "preview",
  e: "exportPhotos",
  a: "caption",
  i: "edit",
  r: "frame",
  t: "templates",
  w: "layers",
  c: "collage",
  u: "undo",
  ":": "commands",
  "/": "find",
};
const command: Record<string, ActionId> = {
  s: "save",
  o: "open",
  i: "importPhotos",
  e: "exportPhotos",
  f: "find",
  k: "commands",
  m: "collage",
  ",": "settings",
  z: "undo",
  y: "redo",
};
export function actionFor(event: Chord, mode: Keymap): ActionId | undefined {
  const key = event.key.toLowerCase();
  if (event.altKey) return;
  if (event.ctrlKey || event.metaKey) {
    if (event.shiftKey) {
      if (key === "c") return "copyLayout";
      if (key === "v") return "pasteLayout";
      return key === "z" ? "redo" : key === "s" ? "saveAs" : undefined;
    }
    if (mode === "vim" && key === "r") return "redo";
    return command[key];
  }
  if (event.key === "?") return "help";
  if (mode === "vim") {
    if (event.key === ":") return "commands";
    if (event.shiftKey) return key === "g" ? "last" : key === "i" ? "info" : undefined;
  }
  if (event.shiftKey) return;
  return common[event.key] ?? (mode === "vim" ? vim : standard)[key];
}
