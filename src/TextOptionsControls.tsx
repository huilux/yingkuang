import { SelectControl } from "./SelectControl";
import { SliderRow } from "./EditorControls";
import { textFitMode } from "./text-options";
import { resolveLayerContent } from "./editor-model";
import type { PhotoAsset, TextOptions, WatermarkLayer } from "./types";

type Props = {
  layer: WatermarkLayer;
  photo: PhotoAsset;
  onChange: (options: TextOptions, record?: boolean) => void;
  onStart: () => void;
  onEnd: () => void;
};

export function TextOptionsControls({ layer, photo, onChange, onStart, onEnd }: Props) {
  const options = layer.textOptions ?? {},
    content = resolveLayerContent(layer, photo);
  const patch = (next: Partial<TextOptions>) => onChange({ ...options, ...next });
  return (
    <>
      <details className="smart-text-controls">
        <summary>更多文字设置{content.issues.length > 0 ? " · 需要检查" : ""}</summary>
        {layer.source === "custom" && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={!!options.variables}
              onChange={(event) => patch({ variables: event.currentTarget.checked })}
            />
            <span>使用文字变量</span>
          </label>
        )}
        {options.variables && (
          <p className="field-hint">
            例如 {"{camera} · {focalLength} · {capturedAt|YYYY-MM-DD}"}。{"[[ · {lens}]]"}{" "}
            仅在镜头参数存在时显示。{"{{"} 与 {"}}"} 显示花括号。
          </p>
        )}
        <label className="field">
          <span>参数缺失时</span>
          <SelectControl
            aria-label="文字参数缺失策略"
            value={options.missing ?? "hide"}
            onChange={(event) => patch({ missing: event.currentTarget.value as TextOptions["missing"] })}
          >
            <option value="hide">隐藏此文字</option>
            <option value="fallback">显示替代文字</option>
            <option value="error">阻止导出并提示</option>
          </SelectControl>
        </label>
        {options.missing === "fallback" && (
          <label className="field">
            <span>替代文字</span>
            <input
              className="text-input"
              aria-label="参数替代文字"
              maxLength={2000}
              value={options.fallback ?? ""}
              onChange={(event) => patch({ fallback: event.currentTarget.value })}
            />
          </label>
        )}
        <p className="field-hint">宽高按照片短边计算，0 为不限。限高包含所有行。</p>
        <SliderRow
          label="文字限宽"
          suffix="%"
          value={options.maxWidth ?? 0}
          min={0}
          max={200}
          step={0.1}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(maxWidth) => onChange({ ...options, maxWidth }, false)}
        />
        <SliderRow
          label="文字限高"
          suffix="%"
          value={options.maxHeight ?? 0}
          min={0}
          max={200}
          step={0.1}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(maxHeight) => onChange({ ...options, maxHeight }, false)}
        />
        {(options.maxWidth ?? 0) > 0 && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={!!options.wrap}
              onChange={(event) => patch({ wrap: event.currentTarget.checked })}
            />
            <span>保持字号，自动换行</span>
          </label>
        )}
        {textFitMode(options) === "shrink" && (
          <SliderRow
            label="最小字号"
            value={options.minFontSize ?? 8}
            min={1}
            max={1000}
            step={0.1}
            onStart={onStart}
            onEnd={onEnd}
            onChange={(minFontSize) => onChange({ ...options, minFontSize }, false)}
          />
        )}
        <p className="field-hint">当前文字：{content.text || "（不显示）"}</p>
      </details>
      {content.issues.length > 0 && (
        <p className="field-message" role="alert">
          {content.issues.join("；")}
        </p>
      )}
    </>
  );
}
