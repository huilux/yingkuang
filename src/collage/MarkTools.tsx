import { useRef, useState } from "react";
import { Trash, TextT, Signature, Plus, Eye, EyeSlash, ImageSquare } from "@phosphor-icons/react";
import { SliderRow } from "../EditorControls";
import { FontPicker } from "../FontPicker";
import { ColorControl } from "../ColorControl";
import { SelectControl } from "../SelectControl";
import { newMark } from "./geometry";
import type { PhotoAsset, WatermarkLayer } from "../types";
import type { CompositionHistory } from "./useComposition";

export function MarkTools({
  history,
  profile,
  mark: selected,
  onSelect,
  onProfile,
}: {
  history: CompositionHistory;
  profile: PhotoAsset["profile"];
  mark?: WatermarkLayer;
  onSelect: (id: string) => void;
  onProfile?: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { marks } = history.value;
  const [draft] = useState(() => newMark(crypto.randomUUID()));
  const mark = selected ?? draft;
  const signature = mark?.source === "signatureImage";
  function add(text = "", image = false) {
    if (!text && !image && !selected) {
      input.current?.focus();
      return;
    }
    if (marks.length >= 100) return;
    const next = newMark(crypto.randomUUID(), text, image);
    next.y = 0.87 - (marks.length % 6) * 0.1;
    history.update({ marks: [...marks, next] });
    onSelect(next.id);
    if (!image) requestAnimationFrame(() => input.current?.focus());
  }
  function patch(values: Partial<WatermarkLayer>) {
    const rows = history.latest().marks;
    if (!rows.length) {
      history.update({ marks: [{ ...draft, ...values }] });
      onSelect(draft.id);
    } else {
      history.update({ marks: rows.map((item) => (item.id === mark.id ? { ...item, ...values } : item)) });
    }
  }
  const profileText = profile?.copyright || profile?.name;
  const full = marks.length >= 100;
  return (
    <>
      <div className="collage-mark-header">
        <h3>整图水印</h3>
        <button type="button" className="button secondary" disabled={full} onClick={() => add()}>
          <Plus />
          添加文字
        </button>
      </div>
      <p className="field-hint">在成品上拖动定位。多页拼图共用水印。</p>
      <div className="collage-presets">
        {profileText && (
          <button type="button" className="button secondary" disabled={full} onClick={() => add(profileText)}>
            <Signature />
            使用署名
          </button>
        )}
        {profile?.signatureDataUrl && (
          <button type="button" className="button secondary" disabled={full} onClick={() => add("", true)}>
            <ImageSquare />
            图片签名
          </button>
        )}
        {onProfile && (
          <button type="button" className="restore-field" onClick={onProfile}>
            管理署名与签名
          </button>
        )}
      </div>
      {marks.length > 0 && (
        <div className="collage-mark-list" role="group" aria-label="整图水印图层">
          {marks.map((item, index) => (
            <div key={item.id} className={item.id === mark?.id ? "active" : undefined}>
              <button type="button" aria-pressed={item.id === mark?.id} onClick={() => onSelect(item.id)}>
                {item.source === "signatureImage" ? <ImageSquare /> : <TextT />}
                <span>
                  {item.source === "signatureImage" ? "图片签名" : item.customValue.trim() || "空白文字"}
                </span>
              </button>
              <button
                type="button"
                aria-label={`${item.visible ? "隐藏" : "显示"}整图水印 ${index + 1}`}
                onClick={() =>
                  history.update({
                    marks: marks.map((m) => (m.id === item.id ? { ...m, visible: !m.visible } : m)),
                  })
                }
              >
                {item.visible ? <Eye /> : <EyeSlash />}
              </button>
              <button
                type="button"
                aria-label={`删除整图水印 ${index + 1}`}
                onClick={() => {
                  const next = marks.filter((m) => m.id !== item.id);
                  history.update({ marks: next });
                  if (item.id === mark?.id) onSelect(next[Math.min(index, next.length - 1)]?.id ?? "");
                }}
              >
                <Trash />
              </button>
            </div>
          ))}
        </div>
      )}
      {mark && (
        <section key={mark.id} className="contact-settings-section">
          {!signature && (
            <>
              <label className="field">
                <span>水印文字</span>
                <textarea
                  className="text-input"
                  aria-label="整图水印文字"
                  ref={input}
                  rows={2}
                  maxLength={2000}
                  placeholder="输入文字，留空不导出"
                  value={mark.customValue}
                  onFocus={history.begin}
                  onBlur={history.end}
                  onChange={(event) => patch({ customValue: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (
                      event.key === "Escape" ||
                      (event.key === "Enter" && (event.ctrlKey || event.metaKey))
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      event.currentTarget
                        .closest(".contact-sheet-dialog")
                        ?.querySelector<HTMLElement>(".contact-sheet-stage")
                        ?.focus();
                    }
                  }}
                />
              </label>
              <FontPicker value={mark.fontFamily} onChange={(fontFamily) => patch({ fontFamily })} />
              <div className="watermark-style-pair">
                <label className="field">
                  <span>字重</span>
                  <SelectControl
                    aria-label="整图水印字重"
                    value={mark.fontWeight}
                    onChange={(e) =>
                      patch({ fontWeight: Number(e.target.value) as WatermarkLayer["fontWeight"] })
                    }
                  >
                    <option value="400">常规</option>
                    <option value="500">中等</option>
                    <option value="600">半粗</option>
                    <option value="700">粗体</option>
                  </SelectControl>
                </label>
                <ColorControl label="文字颜色" value={mark.color} onChange={(color) => patch({ color })} />
              </div>
            </>
          )}
          <SliderRow
            label={signature ? "签名宽度" : "字号"}
            value={mark.fontSize}
            min={signature ? 2 : 8}
            max={signature ? 90 : 120}
            suffix={signature ? "%" : undefined}
            onStart={history.begin}
            onEnd={history.end}
            onChange={(fontSize) => patch({ fontSize })}
          />
          <SliderRow
            label="透明度"
            value={Math.round(mark.opacity * 100)}
            min={0}
            max={100}
            suffix="%"
            onStart={history.begin}
            onEnd={history.end}
            onChange={(n) => patch({ opacity: n / 100 })}
          />
          <div className="mark-locator">
            <fieldset>
              <legend>快速定位</legend>
              <div>
                {["左上", "上中", "右上", "左中", "居中", "右中", "左下", "下中", "右下"].map((label, i) => {
                  const x = [0.16, 0.5, 0.84][i % 3],
                    y = [0.1, 0.5, 0.9][Math.floor(i / 3)];
                  return (
                    <button
                      key={label}
                      type="button"
                      title={label}
                      aria-label={`水印${label}`}
                      aria-pressed={mark.x === x && mark.y === y}
                      onClick={() => patch({ x, y })}
                    >
                      <span />
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="field">
              <span>旋转</span>
              <SelectControl
                aria-label="整图水印旋转"
                value={mark.rotation}
                onChange={(e) => patch({ rotation: Number(e.target.value) as WatermarkLayer["rotation"] })}
              >
                <option value={0}>0°</option>
                <option value={-90}>−90°</option>
                <option value={90}>90°</option>
              </SelectControl>
            </label>
          </div>
        </section>
      )}
    </>
  );
}
