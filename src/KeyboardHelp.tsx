import { useId } from "react";
import { X } from "@phosphor-icons/react";
import { Modal } from "./Modal";

type Shortcut = [keys: string, description: string];

const editing: Shortcut[] = [
  ["Shift + 点选", "追加或取消选择元素"],
  ["Ctrl / ⌘ + A", "选择全部可见水印"],
  ["方向键", "微调所选元素 1 像素"],
  ["Shift + 方向键", "微调所选元素 10 像素"],
  ["Delete / Backspace", "删除所选元素"],
  ["Esc", "取消拖动或清除选区"],
  ["Ctrl / ⌘ + Z", "撤销"],
  ["Ctrl / ⌘ + Shift + Z", "重做（也可 Ctrl / ⌘ + Y）"],
];
const canvas: Shortcut[] = [
  ["Ctrl / ⌘ + 滚轮", "缩放画布"],
  ["空格 + 拖动 / 中键拖动", "平移画布"],
  ["Ctrl / ⌘ + 拖动", "临时关闭吸附"],
];
const preview: Shortcut[] = [
  ["F11", "从编辑进入纯图片全屏"],
  ["Esc / F11", "退出全屏预览"],
  ["PageUp / PageDown", "预览上一张或下一张照片"],
  ["C", "切换原图与成品"],
  ["按住空格", "预览画布聚焦时临时查看原图"],
];
const projects: Shortcut[] = [
  ["Ctrl / ⌘ + S", "保存项目"],
  ["Ctrl / ⌘ + Shift + S", "另存项目"],
  ["Ctrl / ⌘ + O", "打开项目"],
];
const input: Shortcut[] = [
  ["Enter", "确认数值输入"],
  ["Esc", "放弃当前数值输入"],
];

export function KeyboardHelp({ native, onClose }: { native: boolean; onClose: () => void }) {
  const title = useId();
  const sections = [
    { title: "元素编辑", rows: editing },
    { title: "画布导航", rows: canvas },
    { title: "成品预览", rows: preview },
    { title: "数值输入", rows: input },
    ...(native ? [{ title: "项目", rows: projects }] : []),
  ];
  return <Modal onClose={onClose}><section className="compact-dialog keyboard-help" role="dialog" aria-modal="true" aria-labelledby={title}>
    <div className="compact-dialog-header"><div><span>按 ? 打开帮助</span><h2 id={title}>快捷键与操作</h2></div><button className="icon-button" type="button" aria-label="关闭快捷键帮助" onClick={onClose}><X aria-hidden="true" /></button></div>
    <div className="compact-dialog-body">
      <p className="keyboard-help-note">Ctrl 用于 Windows / Linux，⌘ 用于 macOS。输入框保留文字编辑快捷键，其他弹窗和拖动期间不会触发后台编辑。</p>
      <div className="keyboard-help-sections">{sections.map(section => <section key={section.title}><h3>{section.title}</h3><dl>{section.rows.map(([keys, description]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{description}</dd></div>)}</dl></section>)}</div>
    </div>
    <footer><button className="button secondary" type="button" onClick={onClose}>返回编辑</button></footer>
  </section></Modal>;
}
