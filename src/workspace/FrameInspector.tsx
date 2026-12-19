import { useEffect, useLayoutEffect, useRef, useMemo, useState, type RefObject } from "react";
import { LinkSimple, LinkSimpleBreak } from "@phosphor-icons/react";
import { suggestWatermarkInk } from "../watermark-contrast";
import { layoutWatermarkText } from "../watermark-text";
import { adaptiveFrameSwatches, extractPhotoPalette } from "../photo-colors";
import { ColorControl } from "../ColorControl";
import { Segmented, SliderRow } from "../EditorControls";
import { SelectControl } from "../SelectControl";
import type { EditorDocument, PhotoAsset } from "../types";

const regionLabels = { top: "上", bottom: "下", left: "左", right: "右" };
const regions = Object.keys(regionLabels) as (keyof typeof regionLabels)[];
const ratios = [
  [0, "随照片和留白"],
  [1, "1:1 方形"],
  [0.8, "4:5 竖幅"],
  [2 / 3, "2:3 竖幅"],
  [1.5, "3:2 横幅"],
  [16 / 9, "16:9 横幅"],
] as const;

export function FrameInspector({
  design,
  baseline,
  photo,
  linked,
  setLinked,
  scrollPosition,
  fontRevision,
  onInk,
  collapsed,
  onToggle,
  onUpdate,
  onStart,
  onEnd,
}: {
  design: EditorDocument;
  baseline?: EditorDocument;
  photo: PhotoAsset;
  linked: boolean;
  scrollPosition: RefObject<number>;
  fontRevision: number;
  onInk: (ids: string[], color: string) => void;
  setLinked: (value: boolean) => void;
  collapsed?: string[];
  onToggle: (section: string, open: boolean) => void;
  onUpdate: (edit: (draft: EditorDocument) => void, record?: boolean) => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current!.scrollTop = scrollPosition.current;
  }, [scrollPosition]);
  const { frame } = design;
  // Do not move a slider under the pointer, or measure every intermediate
  // border geometry. Re-evaluate the ink suggestion at the end of a gesture.
  const [beforeAdjust, setBeforeAdjust] = useState<EditorDocument>();
  const stable = beforeAdjust ?? design;
  const ink = useMemo(
    () => suggestWatermarkInk(stable, photo, layoutWatermarkText),
    [stable, photo, fontRevision],
  );
  const [photoPalette, setPhotoPalette] = useState<string[]>([]);
  useEffect(() => {
    if (frame.type !== "solid" || !photo.thumbnailDataUrl) {
      setPhotoPalette(colors => colors.length ? [] : colors);
      return;
    }
    let active = true;
    void extractPhotoPalette(photo, 4).then((colors) => {
      if (active) setPhotoPalette(colors);
    });
    return () => {
      active = false;
    };
  }, [frame.type, photo.id, photo.thumbnailDataUrl, photo.crop]);
  const adaptiveSwatches = useMemo(
    () => (frame.type === "solid" ? adaptiveFrameSwatches(photoPalette) : []),
    [frame.type, photoPalette],
  );
  const colors = [
    ["亮白", "#FFFFFF"],
    ["暖白", "#F7F7F4"],
    ["浅灰", "#E0E0E0"],
    ["中灰", "#808080"],
    ["炭黑", "#202020"],
    ["纯黑", "#000000"],
  ];
  const updateColor = (color: string) => {
    if (color.toUpperCase() === frame.color.toUpperCase()) return;
    onUpdate((draft) => {
      draft.frame.color = color;
    });
  };
  const section = (name: string) => ({
    className: "inspector-section frame-section",
    open: !collapsed?.includes(name),
    onToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => onToggle(name, event.currentTarget.open),
  });
  function slider(
    property: "blur" | "brightness" | "paddingX" | "paddingY" | "radius" | "shadow" | "mountWidth",
    label: string,
    max: number,
    step = 1,
    suffix = "",
    min = 0,
  ) {
    return (
      <SliderRow
        label={label}
        displayLabel={property === "paddingX" ? "水平留白" : property === "paddingY" ? "垂直留白" : label}
        value={frame[property]??0}
        resetValue={baseline?.frame[property]}
        min={min}
        max={max}
        step={step}
        suffix={suffix}
        onStart={() => {
          setBeforeAdjust((current) => current ?? design);
          onStart();
        }}
        onEnd={() => {
          setBeforeAdjust(undefined);
          onEnd();
        }}
        onChange={(value) => {
          const start = beforeAdjust?.frame ?? frame;
          onUpdate((draft) => {
            if(property==="mountWidth"&&!value) delete draft.frame.mountWidth;
            else draft.frame[property] = value;
            if (linked && (property === "paddingX" || property === "paddingY")) {
              const other = property === "paddingX" ? "paddingY" : "paddingX";
              draft.frame[other] = value === start[property] ? start[other] : value;
            }
          }, false);
        }}
      />
    );
  }
  return (
    <div
      ref={panel}
      onScroll={(event) => {
        scrollPosition.current = event.currentTarget.scrollTop;
      }}
      className="inspector-scroll"
      id="panel-frame"
      role="tabpanel"
      aria-labelledby="tab-frame"
    >
      <details {...section("spacing")}>
        <summary className="section-heading">
          <strong>画布与留白</strong>
        </summary>
        <label className="field">
          <span title="扩展留白，保持原片比例">画布比例</span>
          <SelectControl
            aria-label="固定画布比例"
            title="通过扩展留白匹配画布比例，不会拉伸照片"
            value={frame.canvasRatio ?? 0}
            onChange={(event) => {
              const ratio = Number(event.currentTarget.value);
              onUpdate((draft) => {
                if (ratio) draft.frame.canvasRatio = ratio;
                else delete draft.frame.canvasRatio;
              });
            }}
          >
            {ratios.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            {frame.canvasRatio && !ratios.some(([ratio]) => ratio === frame.canvasRatio) && (
              <option value={frame.canvasRatio}>自定义 {frame.canvasRatio.toFixed(3)}:1</option>
            )}
          </SelectControl>
        </label>
        <div className="padding-link">
          <span>基础留白</span>
          <button
            type="button"
            title={linked ? "分开调节水平和垂直留白" : "下一次调节将同步两边的数值"}
            aria-pressed={linked}
            aria-label="同步调节留白"
            onClick={() => setLinked(!linked)}
          >
            {linked ? <LinkSimple /> : <LinkSimpleBreak />}
            {linked ? "已联动" : "联动"}
          </button>
        </div>
        {slider("paddingX", "左右基础留白", 20, 0.1, "%")}
        {slider("paddingY", "上下基础留白", 20, 0.1, "%")}
      </details>
      <details {...section("appearance")}>
        <summary className="section-heading">
          <strong>相框外观</strong>
        </summary>
        <Segmented
          label="相框类型"
          value={frame.type}
          options={[
            { value: "blur", label: "照片模糊" },
            { value: "solid", label: "纯色" },
          ]}
          onChange={(value) =>
            onUpdate((draft) => {
              draft.frame.type = value;
            })
          }
        />
        {frame.type === "blur" ? (
          <>
            {slider("blur", "模糊程度", 200)}
            {slider("brightness", "背景亮度", 200, 1, "%", 30)}
          </>
        ) : (
          <>
            <div className="frame-swatches" role="group" aria-label="中性色相框">
              {colors.map(([name, color]) => (
                <button
                  key={color}
                  type="button"
                  title={`${name} · ${color}`}
                  aria-label={`使用${name}相框`}
                  aria-pressed={frame.color.toUpperCase() === color}
                  onClick={() => updateColor(color)}
                >
                  <span style={{ backgroundColor: color }} />
                </button>
              ))}
            </div>
            {adaptiveSwatches.length > 0 && (
              <div className="frame-adaptive-swatches">
                <span className="frame-adaptive-label">照片自适应底色</span>
                <div className="frame-swatches" role="group" aria-label="照片自适应底色">
                  {adaptiveSwatches.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      title={`${swatch.label} · ${swatch.color}`}
                      aria-label={`使用${swatch.label}相框`}
                      aria-pressed={frame.color.toUpperCase() === swatch.color}
                      onClick={() => updateColor(swatch.color)}
                    >
                      <span style={{ backgroundColor: swatch.color }} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <ColorControl label="相框颜色" value={frame.color} photo={photo} onChange={updateColor} />
            {ink && (
              <div className="frame-ink" role="group" aria-label="水印可读性建议">
                <span role="status">{ink.targets.length} 项水印对比度低</span>
                <button
                  type="button"
                  title={`只调整留白处的文字颜色，保留透明度。可撤销。\n${design.layers
                    .filter((layer) => ink.targets.includes(layer.id))
                    .map((layer) => layer.name)
                    .join("、")}`}
                  onClick={() => {
                    panel.current
                      ?.querySelector<HTMLButtonElement>(
                        '.frame-swatches [aria-pressed="true"],.color-input-wrap input',
                      )
                      ?.focus({ preventScroll: true });
                    onInk(ink.targets, ink.color);
                  }}
                >
                  <span aria-hidden style={{ backgroundColor: frame.color, color: ink.color }}>
                    Aa
                  </span>
                  改为{ink.label}
                </button>
              </div>
            )}
          </>
        )}
      </details>
      <details {...section("regions")}>
        <summary className="section-heading" title="上下占整宽，左右只占照片高度。额外空间按成品短边计算">
          <strong>水印留白区</strong>
        </summary>
        <div className="region-grid">
          {regions.map((id) => {
            const settings = design.regions[id];
            return (
              <button
                type="button"
                key={id}
                className={settings.enabled ? "enabled" : ""}
                aria-pressed={settings.enabled}
                title={`${settings.enabled ? "关闭" : "开启"}${regionLabels[id]}参数区`}
                onClick={() =>
                  onUpdate((draft) => {
                    draft.regions[id].enabled = !settings.enabled;
                  })
                }
              >
                <span className="region-position">
                  <svg
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                    style={{ transform: `rotate(${{ top: 0, right: 90, bottom: 180, left: 270 }[id]}deg)` }}
                  >
                    <rect x="1.5" y="2" width="13" height="12" rx="1" stroke="currentColor" fill="none" />
                    <path d="M2 2h12v3.5H2z" fill="currentColor" />
                  </svg>
                  {regionLabels[id]}
                </span>
                <small>{settings.enabled ? `${settings.extra}%` : "关闭"}</small>
              </button>
            );
          })}
        </div>
        {regions
          .filter((id) => design.regions[id].enabled)
          .map((id) => (
            <SliderRow
              key={id}
              label={`${regionLabels[id]}区额外空间`}
              displayLabel={`${regionLabels[id]}侧留白`}
              value={design.regions[id].extra}
              resetValue={baseline?.regions[id].extra}
              min={0}
              max={30}
              step={0.1}
              suffix="%"
              onStart={onStart}
              onEnd={onEnd}
              onChange={(value) =>
                onUpdate((draft) => {
                  draft.regions[id].extra = value;
                }, false)
              }
            />
          ))}
      </details>
      <details className="inspector-section frame-section">
        <summary className="section-heading">
          <strong>更多效果</strong>
          <span className="effect-names">圆角、阴影、细边</span>
        </summary>
        <div className="frame-effects">
          {slider("radius", "照片圆角", 32, 0.1)}
          {slider("shadow", "照片阴影", 100)}
          {slider("mountWidth", "装裱黑框", 40, 0.5)}
          <SliderRow
            label="照片内细边"
            displayLabel="照片细边"
            value={frame.photoBorderWidth ?? 0}
            resetValue={baseline?.frame.photoBorderWidth ?? 0}
            min={0}
            max={20}
            step={0.5}
            onStart={() => {
              setBeforeAdjust((current) => current ?? design);
              onStart();
            }}
            onEnd={() => {
              setBeforeAdjust(undefined);
              onEnd();
            }}
            onChange={(value) => {
              onUpdate((draft) => {
                if (value > 0) {
                  draft.frame.photoBorderWidth = value;
                  if (!draft.frame.photoBorderColor) draft.frame.photoBorderColor = "#FFFFFF";
                } else {
                  delete draft.frame.photoBorderWidth;
                  delete draft.frame.photoBorderColor;
                }
              }, false);
            }}
          />
          {(frame.photoBorderWidth ?? 0) > 0 && (
            <ColorControl
              label="细边颜色"
              value={frame.photoBorderColor ?? "#FFFFFF"}
              photo={photo}
              onChange={(color) =>
                onUpdate((draft) => {
                  draft.frame.photoBorderColor = color;
                })
              }
            />
          )}
        </div>
      </details>
    </div>
  );
}
