import { useId } from "react";
import { X } from "@phosphor-icons/react";
import type { Keymap } from "./ui-preferences";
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
  ["Ctrl / ⌘ + K", "查找并执行命令"],
  ["1 / 2 / 3", "模板、相框、水印图层"],
  ["T / P", "添加文字水印 / 预览成品"],
  ["[ / ]", "上一张 / 下一张照片"],
  ["按住 \\", "查看完整原片，松开回到编辑位置"],
  ["0", "让照片适应窗口"],
  ["双击模板 / Shift + Enter", "套用模板并进入相框调整"],
  ["Ctrl / ⌘ + M", "新建或继续拼图"],
  ["G / D", "切换照片总览 / 返回逐张编辑"],
  ["I", "显示或收起照片信息"],
  ["F", "专注编辑或恢复工作区"],
  ["Ctrl / ⌘ + E", "打开导出设置"],
  ["Ctrl / ⌘ + 滚轮", "缩放画布"],
  ["滚轮 / 空格 + 拖动 / 中键拖动", "平移画布"],
  ["Ctrl / ⌘ + 拖动", "临时关闭吸附"],
];
const preview: Shortcut[] = [
  ["F11", "从编辑进入纯图片全屏"],
  ["Esc / F11", "退出全屏预览"],
  ["Enter", "在窗口预览画布中进入当前照片编辑"],
  ["PageUp / PageDown", "预览上一张或下一张照片"],
  ["C", "切换原图与成品"],
  ["Y", "并排查看完整原片和成品"],
  ["Ctrl / ⌘ + E", "在窗口内导出当前预览范围的成品"],
  ["按住空格", "预览画布聚焦时临时查看原图"],
];
const projects: Shortcut[] = [
  ["Ctrl / ⌘ + S", "保存项目"],
  ["Ctrl / ⌘ + Shift + S", "另存项目"],
  ["Ctrl / ⌘ + O", "打开项目"],
];
const input: Shortcut[] = [
  ["拖动相框参数名", "连续微调，Esc 取消"],
  ["双击相框参数名", "恢复当前模板的数值"],
  ["Enter", "确认数值输入"],
  ["Esc", "放弃当前数值输入"],
];

const normalMode: Shortcut[] = [
  [": / Ctrl / ⌘ + K", "打开命令，输入 w 保存项目、set 打开设置"],
  ["o / e / c", "导入照片、导出、拼图"],
  ["b / d", "照片总览 / 逐张编辑"],
  ["/", "搜索文件名"],
  ["h j k l", "向左、下、上、右移动，预览时翻片"],
  ["gg / G", "第一张 / 最后一张照片"],
  ["v / p / I", "切换勾选、成品预览、原片信息"],
  ["t / r / w", "浏览模板、相框参数、水印图层"],
  ["j k / h l", "切换滑杆或图层 / 减小或增大数值"],
  ["a / i", "添加文字 / 编辑所选水印"],
  ["u / Ctrl + R", "撤销 / 重做"],
  ["Esc", "退出输入、清除选择或返回编辑"],
];

export function KeyboardHelp({
  native,
  mode = "standard",
  onClose,
}: {
  native: boolean;
  mode?: Keymap;
  onClose: () => void;
}) {
  const title = useId();
  const sections = [
    ...(mode === "vim" ? [{ title: "Vim · 普通模式", rows: normalMode }] : []),
    { title: "元素编辑", rows: editing },
    {
      title: "画布导航",
      rows: mode === "vim" ? canvas.filter(([key]) => !["T / P", "G / D", "I"].includes(key)) : canvas,
    },
    {
      title: "照片条与总览",
      rows: [
        ["右键 / Shift + F10", "打开照片操作菜单"],
        ["Ctrl / ⌘ + Shift + C", "复制当前照片的相框与水印"],
        ["Ctrl / ⌘ + Shift + V", "粘贴到当前照片，保留原片裁切与拍摄参数"],
        ["← / → · Home / End", "切换当前照片，不改变勾选"],
        ["Ctrl / ⌘ + A", "勾选可见照片，保留筛选外勾选"],
        ["空格 · Ctrl / ⌘ + 点选", "切换勾选，保留其他照片的选择"],
        ["Shift + 点选", "按列表顺序连续勾选或取消"],
        ["Shift + 方向键", "扩展勾选范围，反向移动可缩回"],
        ["双击照片", "从照片条打开预览，从总览进入编辑"],
        ["总览 · Enter", "进入逐张编辑"],
        ["Ctrl / ⌘ + F", "在总览中查找文件名"],
        ["Ctrl / ⌘ + I", "添加照片"],
      ] as Shortcut[],
    },
    {
      title: "拼图画布",
      rows: [
        ["Ctrl / ⌘ + N", "新建一份拼图并选片"],
        ["Ctrl / ⌘ + S", "暂存拼图或给当前草稿改名"],
        ["Ctrl / ⌘ + E", "打开当前拼图的输出设置"],
        ["[ / ]", "选中上一格 / 下一格"],
        ["方向键", "微调当前照片或水印"],
        ["Alt + 左右", "交换照片顺序"],
        ["Enter", "在窗口预览画布中进入当前照片编辑"],
        ["PageUp / PageDown", "切换拼图页"],
      ] as Shortcut[],
    },
    { title: "成品预览", rows: preview },
    { title: "数值输入", rows: input },
    ...(native ? [{ title: "项目", rows: projects }] : []),
  ];
  return (
    <Modal onClose={onClose}>
      <section
        className="compact-dialog keyboard-help"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
      >
        <div className="compact-dialog-header">
          <div>
            <span>按 ? 打开帮助</span>
            <h2 id={title}>快捷键与操作</h2>
          </div>
          <button className="icon-button" type="button" aria-label="关闭快捷键帮助" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="compact-dialog-body">
          <p className="keyboard-help-note">
            当前使用{mode === "vim" ? " Vim" : "标准"}快捷键，可在界面设置中切换。Ctrl 用于 Windows / Linux，⌘
            用于 macOS。输入框保留文字编辑快捷键，其他弹窗和拖动期间不会触发后台编辑。
          </p>
          <div className="keyboard-help-sections">
            {sections.map((section) => (
              <section key={section.title}>
                <h3>{section.title}</h3>
                <dl>
                  {section.rows.map(([keys, description]) => (
                    <div key={keys}>
                      <dt>
                        <kbd>{keys}</kbd>
                      </dt>
                      <dd>{description}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
        <footer>
          <button className="button secondary" type="button" onClick={onClose}>
            返回编辑
          </button>
        </footer>
      </section>
    </Modal>
  );
}
