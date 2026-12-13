import { dimensions, pixelLabel, pixelDetail, pixelCount } from "../pixels";
import { cropPixels } from "../photo-crop";
import { NumberField } from "../NumberField";
import { ArrowCounterClockwise, ArrowLeft, ArrowRight, ArrowsLeftRight } from "@phosphor-icons/react";
import { SelectControl } from "../SelectControl";
import { SliderRow, Segmented } from "../EditorControls";
import { ColorControl } from "../ColorControl";
import {
  contactSheetDimensions,
  defaultContactSheet,
  contactSheetIssue,
  contactSheetRatios,
  contactSheetSizes,
  formatPresets,
  type ContactSheetLayout,
} from "../contact-sheet";
import { hasLead, pageCells, type Placement, type PhotoFit, type SourceLayout } from "./geometry";
import type { SheetPlan } from "./source-layout";
import { currentStyle, styles, grids, presetLayout, type Style } from "./presets";
import type { CompositionHistory } from "./useComposition";
import type { PhotoAsset } from "../types";

function LayoutIcon({ type, count }: { type: Style; count: number }) {
  const cells = pageCells(
    {
      width: 52,
      height: 36,
      margin: 0,
      gap: 3,
      caption: false,
      background: "#fff",
      ...presetLayout(type, count),
    },
    Array.from({ length: count }),
  );
  return (
    <svg viewBox="0 0 52 36" aria-hidden>
      {cells.map(({ left, top, width, height }, i) => (
        <rect key={i} x={left} y={top} width={width} height={height} rx={1} fill="currentColor" />
      ))}
    </svg>
  );
}

type PhotoToolsProps = {
  position: number;
  total: number;
  photo: PhotoAsset;
  place: Placement;
  useTemplate: boolean;
  history: CompositionHistory;
  onMove: (next: Placement) => void;
  onSwap: (to: number) => void;
  onReset: () => void;
};
export function PhotoTools({
  position,
  total,
  photo,
  place,
  useTemplate,
  history,
  onMove,
  onSwap,
  onReset,
}: PhotoToolsProps) {
  const nudge = (key: "x" | "y" | "zoom", value: number) => onMove({ ...place, [key]: value / 100 });
  const fit = place.fit === "cover";
  const size = cropPixels(photo);
  return (
    <section className="contact-settings-section collage-position">
      <div className="collage-target">
        <img src={photo.thumbnailDataUrl} alt="" />
        <div>
          <span>
            第 {position + 1} 张 · {total} 张照片
          </span>
          <strong title={photo.fileName}>{photo.fileName}</strong>
          <small className="shot-pixels" title={pixelDetail(size)}>
            <span>{dimensions(size)}</span>
            <span>{pixelCount(size)}</span>
          </small>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onReset}
          title="还原这张照片"
          aria-label="还原单张位置"
        >
          <ArrowCounterClockwise />
        </button>
      </div>
      {!useTemplate && (
        <Segmented<PhotoFit>
          label="当前照片"
          options={[
            { label: "铺满", value: "cover" },
            { label: "完整", value: "contain" },
          ]}
          value={place.fit}
          onChange={(value) => onMove({ x: 0.5, y: 0.5, fit: value, zoom: 1 })}
        />
      )}
      <SliderRow
        label="格内缩放"
        suffix="%"
        min={fit ? 100 : 20}
        max={fit ? 400 : 100}
        step={1}
        value={Math.round(place.zoom * 100)}
        onStart={history.begin}
        onEnd={history.end}
        onChange={(n) => nudge("zoom", n)}
        resetValue={100}
      />
      <div className="collage-swap">
        <button
          type="button"
          className="button secondary"
          disabled={position === 0}
          onClick={() => onSwap(position - 1)}
        >
          <ArrowLeft />
          前移
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={position === total - 1}
          onClick={() => onSwap(position + 1)}
        >
          后移
          <ArrowRight />
        </button>
      </div>
      <details className="contact-custom-settings">
        <summary>精确位置</summary>
        {(["x", "y"] as const).map((k) => (
          <SliderRow
            key={k}
            label={k === "x" ? "水平位置" : "垂直位置"}
            min={0}
            max={100}
            suffix="%"
            value={Math.round(place[k] * 100)}
            resetValue={50}
            onStart={history.begin}
            onEnd={history.end}
            onChange={(n) => nudge(k, n)}
          />
        ))}
        <p className="field-hint">仅在有可裁切空间或留白的方向上移动。</p>
      </details>
    </section>
  );
}

const numberFields = [
  ["columns", "列数", 1, 6],
  ["rows", "行数", 1, 6],
  ["width", "宽度", 64, 12000],
  ["height", "高度", 64, 12000],
  ["margin", "页边距", 0, 500],
  ["gap", "间隔", 0, 200],
] as const;
const increments = { margin: [0, 16, 32, 64, 96], gap: [0, 4, 12, 24, 48] };

export function LayoutTools({
  count,
  history,
  chooseStyle,
  beforePhotoStyleChange,
  plan,
}: {
  count: number;
  history: CompositionHistory;
  chooseStyle: (grid: Partial<ContactSheetLayout>) => void;
  beforePhotoStyleChange: () => void;
  plan: SheetPlan;
}) {
  const { layout } = history.value;
  const patch = (value: Partial<ContactSheetLayout>) =>
    history.update({ layout: { ...history.latest().layout, ...value } });
  const active = currentStyle(layout);
  const natural = layout.sourceLayout;
  const ratioIndex = contactSheetRatios.findIndex(
    ({ ratio }) => Math.abs(layout.width - layout.height * ratio) <= 1,
  );
  const longEdge = Math.max(layout.width, layout.height);
  const pairIndex = formatPresets.findIndex(([, w, h]) => w === layout.width && h === layout.height);
  function group(first: number, end: number) {
    return (
      <div className="contact-field-grid">
        {numberFields.slice(first, end).map(([key, label, min, max]) => (
          <label key={key} className="field">
            <span>
              {label}
              {max > 6 ? " · px" : ""}
            </span>
            <NumberField
              className="text-input"
              min={min}
              max={max}
              aria-label={`拼图${label}`}
              value={layout[key]}
              onFocus={history.begin}
              onRevert={history.cancel}
              onBlur={history.end}
              onValue={(v) => patch({ [key]: v, ...(max === 6 ? { pattern: "grid" as const } : {}) })}
            />
          </label>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="collage-mode">
        <Segmented
          label="画布方式"
          value={natural ? "source" : "fixed"}
          options={[
            { value: "fixed", label: "固定画布" },
            { value: "source", label: "随照片" },
          ]}
          onChange={(mode) => {
            if (mode === "source" && !natural) {
              const untouched = layout.margin === 60 && layout.gap === 30;
              const reset = contactSheetIssue(layout)
                ? {
                    ...defaultContactSheet(),
                    pattern: "auto" as const,
                    fit: layout.fit,
                    useTemplate: layout.useTemplate,
                    background: layout.background,
                    caption: layout.caption,
                  }
                : undefined;
              chooseStyle({ ...reset, sourceLayout: "rows", ...(untouched ? { margin: 0, gap: 0 } : {}) });
            } else if (mode === "fixed" && natural) chooseStyle({ sourceLayout: undefined });
          }}
        />
      </div>
      <label className="field inline-field">
        <span>照片样式</span>
        <SelectControl
          aria-label="拼图照片样式"
          value={layout.useTemplate ? "template" : "photo"}
          onChange={(event) => {
            const useTemplate = event.currentTarget.value === "template";
            if (useTemplate === layout.useTemplate) return;
            beforePhotoStyleChange();
            history.update({
              layout: { ...layout, useTemplate, fit: useTemplate || natural ? "contain" : "cover" },
              placements: {},
            });
          }}
        >
          <option value="photo">原片与裁切</option>
          <option value="template">同步相框水印</option>
        </SelectControl>
      </label>
      {natural ? (
        <section className="collage-source">
          <Segmented<SourceLayout>
            label="排列方式"
            value={natural}
            options={[
              { value: "rows", label: "自动分行" },
              { value: "horizontal", label: "横拼" },
              { value: "vertical", label: "竖拼" },
            ]}
            onChange={(sourceLayout) => chooseStyle({ sourceLayout })}
          />
          <div className="source-measure" title={pixelDetail(plan.layout)}>
            <strong>
              {plan.layout.width} × {plan.layout.height}
            </strong>{" "}
            px · {pixelCount(plan.layout)}
          </div>
          <p className="field-hint">
            按裁切后的像素
            {natural === "vertical" ? "等宽排列" : natural === "horizontal" ? "等高排列" : "等比分行"}
            ，默认保留完整画面，不放大小图。留白另计。
          </p>
          {plan.original && (
            <p className="source-limit" role="status">
              原始计算 {pixelLabel(plan.original)}。为符合单边 30000 px、总计 2.56
              亿像素的上限，照片已等比缩小。
            </p>
          )}
        </section>
      ) : (
        <>
          <div className="collage-styles" role="group" aria-label="拼图布局">
            {styles.map(([style, title, n]) => (
              <button
                type="button"
                key={style}
                aria-pressed={active === style}
                title={title}
                onClick={() =>
                  chooseStyle({
                    ...presetLayout(style, count),
                    ...(style === "feature" ? { lead: 62 } : hasLead(style) ? { lead: 50 } : {}),
                  })
                }
              >
                <LayoutIcon type={style} count={n} />
                {title}
              </button>
            ))}
          </div>
          {hasLead(layout.pattern) && count > 1 && (
            <SliderRow
              label="主图占比"
              value={layout.lead ?? 50}
              min={30}
              max={70}
              resetValue={50}
              suffix="%"
              onStart={history.begin}
              onEnd={history.end}
              onChange={(lead) => patch({ lead })}
            />
          )}
          <details className="contact-custom-settings contact-custom-grid">
            <summary>
              {layout.pattern === "grid" || !layout.pattern
                ? `固定网格 · ${layout.columns} 列 × ${layout.rows} 行`
                : "自定义行列与分页"}
            </summary>
            <label className="field">
              <span>分页布局</span>
              <SelectControl
                aria-label="常用拼图布局"
                value={grids.findIndex(
                  (grid) =>
                    layout.pattern === "grid" && grid.columns === layout.columns && grid.rows === layout.rows,
                )}
                onChange={(e) => {
                  const grid = grids[Number(e.currentTarget.value)];
                  if (grid) chooseStyle({ columns: grid.columns, rows: grid.rows, pattern: "grid" });
                }}
              >
                <option value="-1" disabled>
                  自定义布局
                </option>
                {grids.map((grid, index) => (
                  <option key={grid.label} value={index}>
                    {grid.label}
                  </option>
                ))}
              </SelectControl>
            </label>
            {group(0, 2)}
            <p className="field-hint">指定行列后按顺序分页，保留最后一页的空位。</p>
          </details>
          <section className="contact-settings-section sheet-dimensions">
            <h3>画布</h3>
            <label className="field inline-field">
              <span>常用规格</span>
              <SelectControl
                aria-label="常用成品尺寸"
                menuMinWidth={354}
                title={pairIndex < 0 ? "按用途选择" : pixelDetail(layout)}
                value={pairIndex}
                onChange={(e) => {
                  const preset = formatPresets[Number(e.currentTarget.value)];
                  if (preset) patch({ width: preset[1], height: preset[2] });
                }}
              >
                <option value="-1" disabled>
                  按用途选择
                </option>
                {formatPresets.map(([label, w, h], i) => (
                  <option
                    key={label}
                    value={i}
                    title={pixelDetail({ width: w, height: h })}
                  >{`${label} · ${pixelLabel({ width: w, height: h })}`}</option>
                ))}
              </SelectControl>
            </label>
            <div className="collage-ratio">
              <label className="field inline-field">
                <span>画幅比例</span>
                <SelectControl
                  aria-label="拼图画布比例"
                  value={ratioIndex}
                  onChange={(e) => {
                    const preset = contactSheetRatios[Number(e.currentTarget.value)];
                    if (preset) patch(contactSheetDimensions(preset.ratio, longEdge > 0 ? longEdge : 2400));
                  }}
                >
                  <option value="-1" disabled>
                    自定义
                  </option>
                  {contactSheetRatios.map((preset, i) => (
                    <option key={preset.label} value={i}>
                      {preset.label}
                    </option>
                  ))}
                </SelectControl>
              </label>
              <button
                className="icon-button"
                type="button"
                title="交换宽高"
                aria-label="交换宽高"
                onClick={() => patch({ width: layout.height, height: layout.width })}
              >
                <ArrowsLeftRight />
              </button>
            </div>
            <label className="field inline-field">
              <span>输出清晰度</span>
              <SelectControl
                aria-label="拼图输出清晰度"
                value={contactSheetSizes.includes(longEdge) ? longEdge : -1}
                onChange={(e) =>
                  patch(
                    contactSheetDimensions(
                      layout.width > 0 && layout.height > 0 ? layout.width / layout.height : 1,
                      Number(e.currentTarget.value),
                    ),
                  )
                }
              >
                <option value="-1" disabled>
                  自定义长边
                </option>
                {contactSheetSizes.map((edge) => (
                  <option key={edge} value={edge}>{`长边 ${edge} px`}</option>
                ))}
              </SelectControl>
            </label>
            <details className="contact-custom-settings contact-custom-size">
              <summary title={pixelDetail(layout)}>自定义尺寸 · {pixelLabel(layout)}</summary>
              {group(2, 4)}
            </details>
          </section>
        </>
      )}
      <section className="contact-settings-section collage-spacing">
        <h3>留白与背景</h3>
        {(["margin", "gap"] as const).map((key) => {
          const label = key === "margin" ? "页边距" : "间隔";
          return (
            <div className="sheet-spacing-row" key={key}>
              <label className="field">
                <span>{label} · px</span>
                <NumberField
                  className="text-input"
                  min={0}
                  max={key === "margin" ? 500 : 200}
                  value={layout[key]}
                  aria-label={`拼图${label}`}
                  onFocus={history.begin}
                  onRevert={history.cancel}
                  onBlur={history.end}
                  onValue={(v) => patch({ [key]: v })}
                />
              </label>
              <div className="spacing-presets" role="group" aria-label={`${label}预设`}>
                {increments[key].map((v) => (
                  <button
                    type="button"
                    key={v}
                    aria-label={`${label} ${v} px`}
                    aria-pressed={layout[key] === v}
                    onClick={() => patch({ [key]: v })}
                  >
                    {v || "无"}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        <ColorControl
          label="背景颜色"
          value={layout.background}
          photo={undefined}
          onChange={(background) => patch({ background })}
        />
      </section>
      <section className="contact-settings-section">
        <h3>所有照片</h3>
        {!layout.useTemplate && !natural && (
          <label className="field inline-field">
            <span>统一填充</span>
            <SelectControl
              aria-label="拼图照片填充"
              value={layout.fit ?? "contain"}
              onChange={(e) =>
                history.update({
                  layout: { ...layout, fit: e.currentTarget.value as PhotoFit },
                  placements: {},
                })
              }
            >
              <option value="cover">铺满格子</option>
              <option value="contain">完整显示</option>
            </SelectControl>
          </label>
        )}
        <p className="field-hint">
          {layout.useTemplate ? "自动同步每张照片的裁切、相框和水印。" : "自动同步每张照片的裁切和旋转。"}
          切换样式或统一填充会重置单张调位，可撤销。
        </p>
        <label className="check-field">
          <input
            type="checkbox"
            aria-label="拼图显示文件名"
            checked={layout.caption}
            onChange={(e) => patch({ caption: e.currentTarget.checked })}
          />
          <span>显示编号与文件名</span>
        </label>
      </section>
    </>
  );
}
