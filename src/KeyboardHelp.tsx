import { useId, useLayoutEffect, useRef, useState } from "react";
import { MagnifyingGlass, X } from "@phosphor-icons/react";
import type { Keymap } from "./ui-preferences";
import { Modal } from "./Modal";
import { useSelectionMotion } from "./workspace/navigation-motion";

type Shortcut = [keys: string, description: string];

const editing: Shortcut[] = [
  ["↑ / ↓", "在水印图层列表中切换选中项"],
  ["← / →", "在属性页签切换常用与排版"],
  ["Shift + 点选", "追加或取消选择元素"],
  ["Ctrl / ⌘ + A", "选择全部可见水印"],
  ["方向键", "微调所选元素 1 像素"],
  ["Shift + 方向键", "微调所选元素 10 像素"],
  ["Delete / Backspace", "删除所选元素"],
  ["Esc", "取消拖动或清除选区"],
  ["Ctrl / ⌘ + Z", "撤销"],
  ["Ctrl / ⌘ + Shift + Z", "重做上一步"],
  ["Ctrl / ⌘ + Y", "重做的备用键位"],
];
const canvas: Shortcut[] = [
  ["Ctrl / ⌘ + K", "查找并执行命令"],
  ["Ctrl / ⌘ + ,", "打开界面设置，切换按键方案"],
  ["1 / 2 / 3", "模板、相框、水印图层"],
  ["T / P", "添加文字水印 / 预览成品"],
  ["[ / ]", "上一张 / 下一张照片"],
  ["按住 \\", "查看完整原片，松开回到编辑位置"],
  ["0", "让照片适应窗口"],
  ["双击模板 / Shift + Enter", "套用模板并进入相框调整"],
  ["Ctrl / ⌘ + M", "新建或继续拼图"],
  ["G / D", "切换照片总览 / 返回逐张编辑"],
  ["?", "打开快捷键帮助"],
  ["V", "切换当前照片勾选"],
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
  ["Enter", "在窗口预览画布上编辑此张"],
  ["Esc", "回到进入预览时的位置"],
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

const crop: Shortcut[] = [
  ["方向键", "移动裁切框或聚焦的手柄"],
  ["Shift + 方向键", "每次移动 10 像素"],
  ["Ctrl / ⌘ + Z", "撤销本次裁切窗口内的调整"],
  ["Ctrl / ⌘ + Shift + Z", "重做裁切调整"],
  ["Enter", "在裁切画布上应用调整"],
  ["Esc", "先取消当前拖动或输入，再退出裁切"],
];
const delivery: Shortcut[] = [
  ["PageUp / PageDown", "翻看导出样例，保留交付范围"],
  ["← / →", "在导出设置页签间切换"],
  ["双击对比图", "JPEG 压缩对比放大至 200% 或还原"],
  ["拖动 / 方向键", "同步平移压缩前后的两张图"],
  ["Shift + 方向键", "大步平移对比图"],
];

const normalMode: Shortcut[] = [
  [":", "打开命令，输入 w 保存项目、set 打开设置"],
  ["o / e / c", "导入照片、导出、拼图"],
  ["b / d", "照片总览 / 逐张编辑"],
  ["/", "搜索文件名"],
  ["h / j / k / l", "向左、下、上、右移动，预览时翻片"],
  ["gg / G", "第一张 / 最后一张照片"],
  ["v / p / I", "切换勾选、成品预览、原片信息"],
  ["f", "专注编辑或恢复工作区"],
  ["t / r / w", "浏览模板、相框参数、水印图层"],
  ["j / k", "切换滑杆、图层或草稿"],
  ["h / l", "减小或增大数值"],
  ["a / i", "添加文字 / 编辑所选水印"],
  ["u / Ctrl + R", "撤销 / 重做"],
  ["Esc", "退出输入、清除选择或返回编辑"],
];

function shortcutSections(mode: Keymap, native: boolean) {
  return [
    ...(mode === "vim" ? [{ title: "Vim · 普通模式", rows: normalMode }] : []),
    {
      title: "画布导航",
      rows:
        mode === "vim" ? canvas.filter(([key]) => !["T / P", "G / D", "I", "V", "F"].includes(key)) : canvas,
    },
    {
      title: "胶片栏与总览",
      rows: [
        [". / 。", "在胶片栏中定位当前照片"],
        ["右键 / Shift + F10", "打开照片操作菜单"],
        ["Ctrl / ⌘ + Shift + C", "复制当前照片的相框与水印"],
        ["Ctrl / ⌘ + Shift + V", "粘贴到当前照片，保留原片裁切与拍摄参数"],
        ["← / → · Home / End", "切换当前照片，不改变勾选"],
        ["Ctrl / ⌘ + A", "勾选可见照片，保留筛选外勾选"],
        ["空格 · Ctrl / ⌘ + 点选", "切换勾选，保留其他照片的选择"],
        ["Shift + 点选", "按列表顺序连续勾选或取消"],
        ["Shift + 方向键", "扩展勾选范围，反向移动可缩回"],
        ["双击照片", "从胶片栏打开预览，从总览进入编辑"],
        ["总览 · Enter", "进入逐张编辑"],
        ["Ctrl / ⌘ + F", "在总览中查找文件名"],
        ["Ctrl / ⌘ + I", "添加照片"],
      ],
    },
    { title: "水印与图层", rows: editing },
    { title: "数值输入", rows: input },
    { title: "裁切与旋转", rows: crop },
    {
      title: "拼图画布",
      rows: [
        ["Ctrl / ⌘ + N", "新建一份拼图并选片"],
        ["Ctrl / ⌘ + S", "暂存拼图或给当前草稿改名"],
        ["Ctrl / ⌘ + E", "打开当前拼图的输出设置"],
        ["[ / ]", "选中上一格 / 下一格"],
        ["方向键", "微调当前照片或水印"],
        ["Alt + 左右", "交换照片顺序"],
        ["PageUp / PageDown", "上一页 / 下一页"],
        ["Home / End", "第一页 / 最后一页"],
        ["↑ / ↓", "在草稿列表中切换草稿"],
      ],
    },
    { title: "成品预览", rows: preview },
    ...(native ? [{ title: "导出与打样", rows: delivery }] : []),
    ...(native ? [{ title: "项目", rows: projects }] : []),
  ] satisfies { title: string; rows: Shortcut[] }[];
}

// Match the displayed key chords as well as unspaced Ctrl+S and Cmd+S.
function normalized(value: string) {
  return value
    .toLowerCase()
    .replace(/ctrl\s*\/\s*⌘/g, "ctrl")
    .replace(/command|cmd|⌘/g, "ctrl")
    .replace(/\s+/g, "")
    .replace(/ctrl(?=[a-z])/g, "ctrl+");
}

function matches([keys, label]: Shortcut, title: string, query: string) {
  if (!query) return true;
  if (!/^[a-z]$/.test(query) && normalized(title + label).includes(query)) return true;
  const chord = normalized(keys);
  if (/^[a-z]$/.test(query)) return chord.split(/[^a-z]+/).includes(query);
  if (/\+[a-z]$/.test(query)) return chord.split("/").includes(query);
  return chord.includes(query);
}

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
  const panel = useId();
  const field = useRef<HTMLInputElement>(null);
  const topics = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState(0);
  const [filter, setFilter] = useState(0);
  const query = normalized(search);
  const selected = query ? filter : topic;
  const select = query ? setFilter : setTopic;
  const positions = useRef(new Map<number, number>());
  useSelectionMotion(topics, String(selected), ".shortcut-cursor");
  useLayoutEffect(() => {
    const list = results.current!;
    list.scrollTop = query ? 0 : (positions.current.get(selected) ?? 0);
  }, [selected, query]);
  function changeSearch(text: string) {
    setSearch(text);
    setFilter(0);
  }
  function clearSearch() {
    changeSearch("");
    field.current?.focus();
  }
  const groups = shortcutSections(mode, native).map(({ title, rows }) => ({
    title,
    rows: rows.filter((row) => matches(row, title, query)),
  }));
  const filtered = selected ? [groups[selected - 1]] : groups;
  const visible = filtered.filter((group) => group.rows.length > 0);
  // Prioritize the tool itself over mentions in unrelated descriptions.
  if (query) {
    const relevant = (title: string) => Number(normalized(title).includes(query));
    visible.sort((a, b) => relevant(b.title) - relevant(a.title));
  }
  const total = visible.reduce((count, group) => count + group.rows.length, 0);
  return (
    <Modal onClose={onClose}>
      <section
        className="compact-dialog keyboard-help"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.defaultPrevented) return;
          if (event.key === "Escape" && search) {
            event.preventDefault();
            event.stopPropagation();
            clearSearch();
          } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
            event.preventDefault();
            event.stopPropagation();
            field.current?.focus();
            field.current?.select();
          }
        }}
      >
        <div className="compact-dialog-header">
          <div>
            <h2 id={title}>快捷键与操作</h2>
            <span>{mode === "vim" ? "Vim " : "标准"}键位</span>
          </div>
          <button className="icon-button" type="button" aria-label="关闭快捷键帮助" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="shortcut-search">
          <MagnifyingGlass aria-hidden />
          <input
            ref={field}
            data-modal-initial
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label="搜索快捷键或操作"
            aria-controls={panel}
            placeholder="搜索操作或按键，如裁切、Ctrl+S"
            value={search}
            onChange={(e) => changeSearch(e.currentTarget.value)}
          />
          {search && (
            <button type="button" aria-label="清空搜索" onClick={clearSearch}>
              <X aria-hidden />
            </button>
          )}
          <span role="status">{total} 项</span>
        </div>
        <div className="compact-dialog-body">
          <div
            className="shortcut-topics"
            ref={topics}
            role="tablist"
            aria-label="操作分区"
            aria-orientation="vertical"
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
              const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")];
              const index = items.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              const down = (index + 1) % items.length;
              const up = (index + items.length - 1) % items.length;
              const targets: Record<string, number> = {
                Home: 0,
                End: items.length - 1,
                ArrowDown: down,
                ArrowUp: up,
                ...(mode === "vim" ? { j: down, k: up } : {}),
              };
              const next = items[targets[event.key]];
              if (!next) return;
              event.preventDefault();
              next.focus();
              next.click();
            }}
          >
            {["全部操作", ...groups.map((group) => group.title)].map((label, i) => (
              <button
                type="button"
                role="tab"
                key={label}
                id={panel + "-" + i}
                aria-controls={panel}
                aria-selected={i === selected}
                tabIndex={i === selected ? 0 : -1}
                disabled={i > 0 && !groups[i - 1].rows.length}
                onClick={() => select(i)}
              >
                {i === selected && <i className="shortcut-cursor" aria-hidden />}
                {label}
              </button>
            ))}
          </div>
          <div
            className="keyboard-help-sections"
            ref={results}
            id={panel}
            role="tabpanel"
            tabIndex={0}
            aria-labelledby={panel + "-" + selected}
            onScroll={(e) => {
              if (!query) positions.current.set(selected, e.currentTarget.scrollTop);
            }}
          >
            {!total && <p className="shortcut-empty">未找到匹配项。可以试试「水印」或「PageDown」。</p>}
            {visible.map((section) => (
              <section key={section.title}>
                <h3>{section.title}</h3>
                <dl>
                  {section.rows.map(([keys, description]) => (
                    <div key={keys}>
                      <dt>{description}</dt>
                      <dd>
                        <kbd>{keys}</kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
        <footer>
          <span>
            {search ? "Esc 清空搜索" : "Windows / Linux 使用 Ctrl，macOS 使用 ⌘。输入框保留文本编辑快捷键。"}
          </span>
          <button className="button secondary" type="button" onClick={onClose}>
            返回编辑
          </button>
        </footer>
      </section>
    </Modal>
  );
}
