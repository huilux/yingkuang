import { layoutIssues } from "./document-layout";
import { layoutWatermarkText } from "./watermark-text";
import {BrandControls} from "./BrandMarks";
import {motionFor} from "./workspace/motion";
import { PhotoColorPicker } from "./PhotoColorPicker";
import { ColorControl } from "./ColorControl";
import { TextContentEditor } from "./TextContentEditor";
import { TextOptionsControls } from "./TextOptionsControls";
import { isProfileSource } from "./personal-profile";
import {
  effectiveMarkOptions,
  effectivePaletteOptions,
  effectiveShapeOptions,
  isGraphicSource,
  isNonTextSource,
  vectorMarkPresets,
} from "./layer-graphics";
import { FontPicker } from "./FontPicker";
import { SelectControl } from "./SelectControl";
import { useId, useMemo, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { LockSimple, LockSimpleOpen, Trash, AlignLeftSimple, AlignRightSimple, AlignTopSimple, AlignBottomSimple, AlignCenterHorizontalSimple, AlignCenterVerticalSimple } from "@phosphor-icons/react";
import { selectedGroup, selectionLocked } from "./layer-groups";
import { calculateGeometry, metadataOptionForSource, metadataValue, resolveLayerText } from "./editor-model";
import { isVisible, regionNames } from "./canvas-camera";
import { SliderRow, Segmented } from "./EditorControls";
import { NumericInput } from "./NumericInput";
import { DistributionControls } from "./DistributionControls";
import { arrangementAxis, canPositionAlongAxis, positionPatch, type AlignReference, type ArrangeAction, type LayerPatch } from "./selection-model";
import type { EditorDocument, LayerSource, PhotoAsset, RegionId, ShapeKind, TextAlign, VectorMarkPreset, WatermarkLayer } from "./types";

// Coordinate percentages become f32 normalized positions in the native renderer.
const isValidCoordinate = (percent: number) => Number.isFinite(Math.fround(percent / 100));

export type LayerView = {tab:"common"|"layout";common:number;layout:number;focus:number};
type Props = {
  view?: RefObject<LayerView>;
  document: EditorDocument;
  authored?: EditorDocument;
  photo?: PhotoAsset;
  selectedIds: string[];
  editingGroupId?: string;
  draft: boolean;
  focusRequest: number;
  onCancelDraft: () => void;
  onOpenProfile: (marks?:boolean) => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEditGroup: () => void;
  onPatch: (patches: LayerPatch[], record?: boolean) => void;
  onDelete: () => void;
  onStart: () => void;
  onEnd: () => void;
  onOverride: (source: LayerSource, value?: string) => void;
  onArrange: (action: ArrangeAction, reference: AlignReference) => void;
  onRange: (axis: "x" | "y", ratio: number, record?: boolean) => void;
  onClearRange: () => void;
};

export function LayerInspector({ view, document: design, authored, photo, selectedIds, draft, focusRequest, onCancelDraft, onOpenProfile, editingGroupId, onGroup, onUngroup, onEditGroup, onPatch, onDelete, onStart, onEnd, onOverride, onArrange, onRange, onClearRange }: Props) {
  const [singleReference, setSingleReference] = useState<AlignReference | "region">("region");
  const [multipleReference, setMultipleReference] = useState<AlignReference | "region">("selection");
  const fallback=useRef<LayerView>({tab:"common",common:0,layout:0,focus:0});
  const memory=view??fallback;
  const [propertyTab, setPropertyTab] = useState<"common" | "layout">(memory.current.tab);
  const [division, setDivision] = useState<"2" | "3" | "4" | "5">("3");
  const propertyId=useId();
  const divisionHelpId = useId();
  const propertyPanel=useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!focusRequest || focusRequest===memory.current.focus) return;
    memory.current.focus=focusRequest;
    memory.current.common=0;
    setPropertyTab("common");
    if (propertyPanel.current) propertyPanel.current.scrollTop = 0;
  }, [focusRequest]);
  const layers = design.layers.filter(layer => selectedIds.includes(layer.id));
  const first = layers[0];
  // Use rendered coordinates for positioning, but edit the original options.
  // Changing height must not store a width fitted to the current crop.
  const original = first && (authored?.layers.find(layer => layer.id === first.id) ?? first);
  useLayoutEffect(()=>{
    const panel=propertyPanel.current;
    if(!panel)return;
    memory.current.tab=propertyTab;
    panel.scrollTop=memory.current[propertyTab];
  },[memory,propertyTab,!!first]);
  const lastSelected=useRef<string|undefined>(undefined);
  const selectionKey=selectedIds.join("\0");
  useLayoutEffect(()=>{
    const panel=propertyPanel.current;
    const before=lastSelected.current;
    lastSelected.current=selectionKey;
    if(!panel || !before || before===selectionKey)return;
    const name=panel.querySelector("h2");
    if(name && motionFor(name)!=="off")name.animate?.([{opacity:.5},{opacity:1}],{duration:130,easing:"ease-out"});
  },[selectionKey]);
  const single = layers.length === 1;
  const reference = single ? singleReference : multipleReference;
  const setReference = single ? setSingleReference : setMultipleReference;
  const allImages = layers.length > 0 && layers.every(layer=>layer.source === "signatureImage");
  const allNonText = layers.length > 0 && layers.every(layer=>isNonTextSource(layer.source)||layer.source==="brandMark"&&layer.brandOptions?.mode==="image");
  const textLayers = layers.filter(layer=>!isNonTextSource(layer.source));
  const styleLayer = textLayers[0] ?? first;
  const group = selectedGroup(design, selectedIds);
  const locked = selectionLocked(design, selectedIds);
  const hasGroup = layers.some(layer => layer.groupId);
  const warning = useMemo(() => {
    if(!first || !photo || draft) return;
    try {
      return layoutIssues(design,photo,layoutWatermarkText)[0]?.message;
    } catch {
      // Asset and font errors have their own messages in the photo checker.
      return;
    }
  },[design,photo,first,draft]);
  const textStyle = (key: string) => ["fontFamily", "fontSize", "fontWeight", "color", "letterSpacing", "lineHeight", "textAlign"].includes(key);
  const mixed = (key: keyof WatermarkLayer) => {
    const targets = textStyle(key) && textLayers.length
      ? layers.filter(layer=>!isNonTextSource(layer.source) || (key === "color" && layer.shapeOptions?.kind === "dot")) : layers;
    return targets.some(layer => layer[key] !== targets[0]?.[key]);
  };
  const patch = (values: Partial<WatermarkLayer>, record = true) => onPatch(layers.filter(layer=>allNonText || !isNonTextSource(layer.source) || (layer.shapeOptions?.kind === "dot" && values.color !== undefined) || !Object.keys(values).every(textStyle)).map(layer => ({ id: layer.id, patch: values })), record);
  const geometry = photo ? calculateGeometry(photo, design) : null;
  const available = (id: RegionId) => id === "canvas" || (design.regions[id].enabled && !!geometry && geometry.regions[id].width >= 1 && geometry.regions[id].height >= 1);
  const actualReference = reference === "region" ? (mixed("region") ? "canvas" : first?.region ?? "canvas") : reference;
  const canArrange = layers.length > 0 && layers.every(layer => isVisible(layer, design.regions)) && (actualReference === "photo" || actualReference === "selection" || available(actualReference));
  const canArrangeAction = (action: ArrangeAction) => canArrange && !!geometry && canPositionAlongAxis(arrangementAxis(action, actualReference), layers, geometry);
  const divisionColumns = actualReference === "left" || actualReference === "right";
  const alignmentButtons=[
    ["left","左对齐",AlignLeftSimple],
    ["center-x",reference==="selection"?"对齐成一列":"水平居中",AlignCenterHorizontalSimple],
    ["right","右对齐",AlignRightSimple],
    ["top","顶部对齐",AlignTopSimple],
    ["center-y",reference==="selection"?"对齐成一行":"垂直居中",AlignCenterVerticalSimple],
    ["bottom","底部对齐",AlignBottomSimple],
  ] as const;
  const divisionActions = {
    "2": [divisionColumns ? "center-x" : "center-y"],
    "3": ["third-1", "third-2"],
    "4": ["quarter-1", "quarter-2", "quarter-3"],
    "5": ["fifth-1", "fifth-2", "fifth-3", "fifth-4"],
  } as const;
  const arrange = (action: ArrangeAction) => onArrange(action, actualReference);
  const selectedSource = single && first.source !== "custom" ? metadataOptionForSource(first.source) : null;
  function selectPropertyTab(tab: "common" | "layout") {
    // Focusing before hiding a page also commits an active numeric draft.
    propertyPanel.current?.querySelector<HTMLButtonElement>(`[id="${propertyId}-${tab}-tab"]`)?.focus({ preventScroll: true });
    if(propertyPanel.current)memory.current[propertyTab]=propertyPanel.current.scrollTop;
    setPropertyTab(tab);
  }

  function assignRegion(region: RegionId) {
    if (!photo || !layers.length) return;
    const geometry = calculateGeometry(photo, design);
    const points = layers.map(layer => {
      const bounds = geometry.regions[layer.region];
      return { x: bounds.x + layer.x * bounds.width, y: bounds.y + layer.y * bounds.height };
    });
    const target = geometry.regions[region];
    if (target.width < 1 || target.height < 1) return;
    const center = { x: points.reduce((sum, point) => sum + point.x, 0) / points.length, y: points.reduce((sum, point) => sum + point.y, 0) / points.length };
    onPatch(layers.map((layer, index) => {
      const point = region === "canvas" ? points[index] : { x: target.x + target.width / 2 + points[index].x - center.x, y: target.y + target.height / 2 + points[index].y - center.y };
      return { id: layer.id, patch: { ...positionPatch({ ...layer, region }, point, geometry).patch, region } };
    }));
    setReference("region");
  }

  return <div className="inspector-scroll watermark-inspector" id="panel-watermark" role="tabpanel" aria-labelledby="tab-watermark">
    {first && photo ? <section className={`inspector-section selected-layer-panel${draft ? " caption-draft" : ""}`} ref={propertyPanel} onScroll={event=>{memory.current[propertyTab]=event.currentTarget.scrollTop}}>
      <div className="selected-layer-header">
        <div className="section-heading">
          <h2 title={single ? first.name : undefined}>{single ? first.name : `已选择 ${layers.length} 个元素`}</h2>
          {single&&!draft&&<span className="layer-location">{regionNames[first.region]}</span>}
          <div className="selected-layer-actions">
            {!draft && <button type="button" className="layer-lock-action" title={locked ? "解锁所选" : "锁定所选"} aria-pressed={locked} onClick={() => patch({ locked: !locked })}>
              {locked ? <LockSimple aria-hidden="true" /> : <LockSimpleOpen aria-hidden="true" />}<span className="visually-hidden">{locked ? "解锁所选" : "锁定所选"}</span>
            </button>}
            <button type="button" className="danger-action" title={draft?"取消":"删除"} disabled={locked} onClick={onDelete}>{draft ? "取消" : <><Trash aria-hidden /><span className="visually-hidden">删除</span></>}</button>
          </div>
        </div>
        <div className="inspector-property-nav" role="tablist" aria-label="水印属性" onKeyDown={event => {
          const tabs = ["common", "layout"] as const;
          const index = tabs.indexOf(propertyTab);
          const next = event.key === "ArrowRight" ? tabs[(index + 1) % tabs.length]
            : event.key === "ArrowLeft" ? tabs[(index + tabs.length - 1) % tabs.length]
              : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[1] : null;
          if (!next || event.nativeEvent.isComposing) return;
          event.preventDefault(); event.stopPropagation();
          selectPropertyTab(next);
        }}>
          {([["common", "常用"], ["layout", "排版"]] as const).map(([tab, label]) => <button key={tab} type="button" id={`${propertyId}-${tab}-tab`} role="tab" aria-selected={propertyTab === tab} tabIndex={propertyTab === tab ? 0 : -1} aria-controls={`${propertyId}-${tab}`} onClick={() => selectPropertyTab(tab)}>{label}</button>)}
        </div>
      </div>
      {((layers.length >= 2 && !group && !editingGroupId) || hasGroup || editingGroupId) && <div className="group-controls" role="group" aria-label="组合操作">
        {layers.length >= 2 && !group && !editingGroupId && <button type="button" disabled={locked} onClick={onGroup}>组成组合</button>}
        {hasGroup && <button type="button" disabled={locked} onClick={onUngroup}>解除组合</button>}
        {(group || editingGroupId) && <button type="button" aria-pressed={!!editingGroupId} onClick={onEditGroup}>{editingGroupId ? "退出组内编辑" : "进入组内编辑"}</button>}
      </div>}
      {(editingGroupId || locked) && <p className="selection-note" role="status">{editingGroupId ? "正在组内编辑，点击成员可单独修改。" : ""}{locked ? "所选元素已锁定，请先解锁后编辑。" : ""}</p>}
      {warning && <p role="status" className="selection-note field-message">{warning}</p>}
      <fieldset className="layer-edit-fields" disabled={locked}>
        <div className="inspector-property-page" id={`${propertyId}-common`} role="tabpanel" aria-labelledby={`${propertyId}-common-tab`} hidden={propertyTab !== "common"} tabIndex={0}>
          {single && !isGraphicSource(first.source) && (first.source==="brandMark"?<BrandControls layer={first} photo={photo} onManage={()=>onOpenProfile(true)} onChange={patch} onStart={onStart} onEnd={onEnd}/>:isProfileSource(first.source) ? <div className="field profile-source-field">
            <span>{first.source === "signatureImage" ? "引用本机当前图片签名" : (resolveLayerText(first, photo) || `未设置${first.name}`)}</span>
            <button className="button secondary" type="button" onClick={()=>onOpenProfile()}>管理个人署名</button>
          </div> : first.source === "custom" ? <TextContentEditor key={`content-${first.id}`} layer={first} photo={photo} onChange={patch} onCancel={draft ? onCancelDraft : undefined} /> : <div className="field metadata-value-field">
            <label><span title={selectedSource ? `来源：${selectedSource.sourceLabel}` : undefined}>当前照片显示值</span><input className="text-input" aria-label="当前照片显示值" maxLength={2000} value={photo.overrides?.[first.source] ?? metadataValue(photo, first.source) ?? ""} placeholder="未读取到，可手动补充" onChange={event => onOverride(first.source, event.currentTarget.value)} /></label>
            {photo.overrides?.[first.source] !== undefined && <button className="restore-field" type="button" onClick={() => onOverride(first.source)}>恢复原值</button>}
          </div>)}
          {!single && <p className="selection-note">{!allNonText && textLayers.length !== layers.length ? "文字样式只修改文字；透明度应用到全部所选元素。" : "统一修改所选元素的样式，内容保留各自的值。"}</p>}
          {single && first.source === "shape" && (() => {
            const shape = effectiveShapeOptions(original);
            const patchShape = (next: Partial<typeof shape>, record = true) => patch({ shapeOptions: { ...shape, ...next } }, record);
            return <>
              {shape.kind === "dot" ? <>
                <SliderRow label="圆点直径" value={shape.width} min={1} max={200} step={0.1} onStart={onStart} onEnd={onEnd} onChange={width => patchShape({width, height:width},false)} />
                <p className="selection-note">分隔点直径至少为 2 像素，JPEG 质量低于 10 时至少为 4.5 像素。缺少相邻内容时自动隐藏。</p>
              </> : <>
              <Segmented label="形状样式" value={shape.kind} options={[{ value: "line", label: "线条" }, { value: "rect", label: "色块" }, { value: "frame", label: "细框" }]} onChange={kind => patchShape({ kind: kind as ShapeKind })} />
              <div className="graphic-presets" role="group" aria-label="快捷尺寸预设">
                <button type="button" onClick={() => patchShape({ kind: "line", width: 260, height: 2, cornerRadius: 0 })}>横细线</button>
                <button type="button" onClick={() => patchShape({ kind: "line", width: 2, height: 48, cornerRadius: 0 })}>竖分隔</button>
                <button type="button" onClick={() => patchShape({ kind: "rect", width: 120, height: 28, cornerRadius: 14 })}>圆角胶囊</button>
                <button type="button" onClick={() => patchShape({ kind: "frame", width: 220, height: 64, strokeWidth: 2, cornerRadius: 4 })}>细线框</button>
              </div>
              <label className="brand-round"><input type="checkbox" checked={shape.fullWidth} onChange={event=>patchShape({fullWidth:event.currentTarget.checked,width:Math.min(1600,shape.width)})}/>铺满画布宽度</label>
              {!shape.fullWidth&&<SliderRow label="宽度" value={shape.width} min={1} max={1600} step={1} onStart={onStart} onEnd={onEnd} onChange={width => patchShape({ width }, false)} />}
              <SliderRow label="高度" value={shape.height} min={1} max={1600} step={1} onStart={onStart} onEnd={onEnd} onChange={height => patchShape({ height }, false)} />
              {shape.kind === "frame" && <SliderRow label="线宽" value={shape.strokeWidth} min={0.5} max={40} step={0.5} onStart={onStart} onEnd={onEnd} onChange={strokeWidth => patchShape({ strokeWidth }, false)} />}
              <SliderRow label="圆角" value={shape.cornerRadius} min={0} max={200} step={1} onStart={onStart} onEnd={onEnd} onChange={cornerRadius => patchShape({ cornerRadius }, false)} />
              </>}
              <ColorControl label="颜色" value={first.color} onChange={color => patch({ color })} />
              <PhotoColorPicker photo={photo} onChange={color => patch({ color })} />
            </>;
          })()}
          {single && first.source === "paletteStrip" && (() => {
            const palette = effectivePaletteOptions(original);
            const patchPalette = (next: Partial<typeof palette>, record = true) => patch({ paletteOptions: { ...palette, ...next } }, record);
            return <>
              <p className="selection-note">自动提取当前照片主色，随照片实时更新。</p>
              <SliderRow label="色块数量" value={palette.count} min={3} max={8} step={1} onStart={onStart} onEnd={onEnd} onChange={count => patchPalette({ count: Math.round(count) }, false)} />
              <SliderRow label="色块宽度" value={palette.swatchWidth} min={8} max={200} step={1} onStart={onStart} onEnd={onEnd} onChange={swatchWidth => patchPalette({ swatchWidth }, false)} />
              <SliderRow label="色块高度" value={palette.swatchHeight} min={4} max={120} step={1} onStart={onStart} onEnd={onEnd} onChange={swatchHeight => patchPalette({ swatchHeight }, false)} />
              <SliderRow label="色块间距" value={palette.gap} min={0} max={60} step={1} onStart={onStart} onEnd={onEnd} onChange={gap => patchPalette({ gap }, false)} />
              <SliderRow label="圆角" value={palette.cornerRadius ?? 2} min={0} max={60} step={1} onStart={onStart} onEnd={onEnd} onChange={cornerRadius => patchPalette({ cornerRadius }, false)} />
              <SliderRow label="细边" value={palette.borderWidth ?? 0} min={0} max={6} step={0.5} onStart={onStart} onEnd={onEnd} onChange={borderWidth => patchPalette({ borderWidth }, false)} />
              {(palette.borderWidth ?? 0) > 0 && <ColorControl label="细边颜色" value={first.color} onChange={color => patch({ color })} />}
            </>;
          })()}
          {single && first.source === "vectorMark" && (() => {
            const mark = effectiveMarkOptions(first);
            const patchMark = (next: Partial<NonNullable<WatermarkLayer["markOptions"]>>, record = true) =>
              patch({ markOptions: { ...(first.markOptions ?? { width: mark.width, preset: mark.preset }), ...next } }, record);
            return <>
              <div className="field">
                <span>矢量徽标</span>
                <div className="vector-mark-grid" role="group" aria-label="选择内置矢量徽标">
                  {vectorMarkPresets.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-label={item.label}
                      aria-pressed={mark.preset === item.id && !first.markOptions?.primitives?.length}
                      onClick={() => patch({ markOptions: { width: mark.width, ...(first.markOptions?.height ? { height: first.markOptions.height } : {}), preset: item.id as VectorMarkPreset } })}
                    >
                      <svg viewBox="0 0 100 100" aria-hidden="true">
                        {item.primitives.map((prim, idx) =>
                          prim.type === "rect" ? (
                            <rect key={idx} x={prim.x} y={prim.y} width={prim.width} height={prim.height} rx={prim.rx} fill={prim.strokeWidth ? "none" : "currentColor"} stroke={prim.strokeWidth ? "currentColor" : "none"} strokeWidth={prim.strokeWidth} strokeLinejoin="round" />
                          ) : prim.type === "circle" ? (
                            <circle key={idx} cx={prim.cx} cy={prim.cy} r={prim.r} fill={prim.strokeWidth ? "none" : "currentColor"} stroke={prim.strokeWidth ? "currentColor" : "none"} strokeWidth={prim.strokeWidth} />
                          ) : prim.type === "line" ? (
                            <line key={idx} x1={prim.x1} y1={prim.y1} x2={prim.x2} y2={prim.y2} stroke="currentColor" strokeWidth={prim.strokeWidth} strokeLinecap="round" />
                          ) : (
                            <polygon key={idx} points={prim.points.map(p => p.join(",")).join(" ")} fill={prim.strokeWidth ? "none" : "currentColor"} stroke={prim.strokeWidth ? "currentColor" : "none"} strokeWidth={prim.strokeWidth} strokeLinejoin="round" />
                          ),
                        )}
                      </svg>
                    </button>
                  ))}
                </div>
              </div>
              <SliderRow label="徽标尺寸" value={mark.width} min={8} max={600} step={1} onStart={onStart} onEnd={onEnd} onChange={width => patchMark({ width, ...(first.markOptions?.height !== undefined ? { height: width } : {}) }, false)} />
              <ColorControl label="徽标颜色" value={first.color} onChange={color => patch({ color })} />
              <PhotoColorPicker photo={photo} onChange={color => patch({ color })} />
            </>;
          })()}
          {!allNonText && <FontPicker value={mixed("fontFamily") ? "" : styleLayer.fontFamily} onChange={fontFamily => patch({ fontFamily })} />}
          {(!allNonText || allImages) && <SliderRow label={allImages ? "签名宽度" : "字号"} suffix={allImages ? "% 照片短边" : undefined} value={styleLayer.fontSize} mixed={mixed("fontSize")} min={allImages ? 2 : 8} max={allImages ? 100 : 120} step={0.1} onStart={onStart} onEnd={onEnd} onChange={value => patch({ fontSize: value }, false)} />}
          {!allNonText && <><div className="watermark-style-pair">
            <label className="field"><span>字重</span><SelectControl aria-label="字重" value={mixed("fontWeight") ? "" : styleLayer.fontWeight} onChange={event => patch({ fontWeight: Number(event.currentTarget.value) as WatermarkLayer["fontWeight"] })}>
              {mixed("fontWeight") && <option value="" disabled>多种字重</option>}<option value="400">常规</option><option value="500">中等</option><option value="600">半粗</option><option value="700">粗体</option>
            </SelectControl></label>
            <ColorControl label="文字颜色" value={styleLayer.color} mixed={mixed("color")} onChange={color=>patch({color})} />
          </div><PhotoColorPicker photo={photo} onChange={color=>patch({color})} /></>}
          {!single && allNonText && !allImages && layers.every(layer => layer.source === "shape" || layer.source === "vectorMark") && <>
            <ColorControl label="图形颜色" value={first.color} mixed={mixed("color")} onChange={color => patch({ color })} />
            <PhotoColorPicker photo={photo} onChange={color => patch({ color })} />
          </>}
          <SliderRow label="透明度" value={Number((first.opacity * 100).toFixed(6))} mixed={mixed("opacity")} min={0} max={100} step={0.1} suffix="%" onStart={onStart} onEnd={onEnd} onChange={value => patch({ opacity: value / 100 }, false)} />
          {!allNonText && (
            <details className="typography-controls">
              <summary>字距与行高</summary>
              <SliderRow label="字距" value={styleLayer.letterSpacing ?? 0} mixed={mixed("letterSpacing")} min={-0.1} max={1.5} step={0.02} suffix="em" onStart={onStart} onEnd={onEnd} onChange={letterSpacing => patch({ letterSpacing: Math.abs(letterSpacing) < 1e-4 ? undefined : letterSpacing }, false)} />
              <SliderRow label="行高" value={styleLayer.lineHeight ?? 1} mixed={mixed("lineHeight")} min={0.8} max={3} step={0.05} suffix="×" onStart={onStart} onEnd={onEnd} onChange={lineHeight => patch({ lineHeight: Math.abs(lineHeight - 1) < 1e-4 ? undefined : lineHeight }, false)} />
              <Segmented label="多行对齐" value={mixed("textAlign") ? "" : (styleLayer.textAlign ?? "left")} options={[{ value: "left", label: "左对齐" }, { value: "center", label: "居中" }, { value: "right", label: "右对齐" }]} onChange={textAlign => patch({ textAlign: textAlign === "left" ? undefined : textAlign as TextAlign })} />
            </details>
          )}
          {single && first.source!=="brandMark" && !allNonText && !isNonTextSource(first.source) && <TextOptionsControls key={first.id} layer={first} photo={photo} onStart={onStart} onEnd={onEnd} onChange={(textOptions, record) => patch({ textOptions }, record)} />}
        </div>
        <div className="inspector-property-page" id={`${propertyId}-layout`} role="tabpanel" aria-labelledby={`${propertyId}-layout-tab`} hidden={propertyTab !== "layout"} tabIndex={0}>
          <label className="field alignment-target-field"><span>放置区域</span><SelectControl aria-label="放置区域" value={mixed("region") ? "" : first.region} onChange={event => assignRegion(event.currentTarget.value as RegionId)}>
            {mixed("region") && <option value="" disabled>多个区域</option>}
            {(Object.keys(regionNames) as RegionId[]).map(id => <option key={id} value={id} disabled={!available(id)}>{`${regionNames[id]}${id !== "canvas" && !design.regions[id].enabled ? "（未启用）" : ""}`}</option>)}
          </SelectControl></label>
          <label className="field alignment-target-field"><span>对齐到</span><SelectControl aria-label="对齐到" value={reference} onChange={event => setReference(event.currentTarget.value as AlignReference | "region")}>
            {!single && <option value="selection">所选元素</option>}
            <option value="region">{`所属区域${mixed("region") ? "（当前为画布）" : ""}`}</option>
            <option value="canvas">整个画布</option><option value="photo">照片</option>
            {(["top", "bottom", "left", "right"] as const).map(id => <option key={id} value={id} disabled={!available(id)}>{regionNames[id]}</option>)}
          </SelectControl></label>
          <p className="selection-note">{reference === "selection" ? "按选区边界或中心线逐项对齐。" : single ? "将元素定位到所选参照。" : "整组定位，保留内部间距。"}</p>
          <div className="align-grid basic-alignment-actions" role="group" aria-label="基础对齐">
            {alignmentButtons.map(([action,label,Icon])=><button type="button" key={action}
              title={label} aria-label={label} disabled={!canArrangeAction(action)} onClick={()=>arrange(action)}>
              <Icon/><span className="visually-hidden">{label}</span>
            </button>)}
          </div>
          {!canArrange && <p className="selection-note">隐藏元素或关闭的区域不参与画布排版。</p>}
          {canArrange && (!canArrangeAction("center-x") || !canArrangeAction("center-y")) && <p className="selection-note">放置区域空间不足，请增加留白或区域额外空间。</p>}
          {single && <>
            <div className="coordinate-inputs">
              <label>X · 区域 %<NumericInput key={`${first.id}-x`} label="X 坐标" isValid={isValidCoordinate} value={Number((first.x * 100).toFixed(2))} step={0.1} onCommit={value => patch({ x: value / 100 })} /></label>
              <label>Y · 区域 %<NumericInput key={`${first.id}-y`} label="Y 坐标" isValid={isValidCoordinate} value={Number((first.y * 100).toFixed(2))} step={0.1} onCommit={value => patch({ y: value / 100 })} /></label>
            </div>
            {(first.x < 0 || first.x > 1 || first.y < 0 || first.y > 1) && <p className="selection-note">元素已移出放置区域，可对齐居中找回。</p>}
          </>}
          <label className="field alignment-target-field"><span>等分定位</span><SelectControl aria-label="等分定位" aria-describedby={reference === "selection" ? divisionHelpId : undefined} disabled={reference === "selection"} value={division} onChange={event => setDivision(event.currentTarget.value as typeof division)}>
            {([["2", "二"], ["3", "三"], ["4", "四"], ["5", "五"]] as const).map(([value, label]) => <option key={value} value={value}>{`${label}等分${divisionColumns ? "列" : "行"}`}</option>)}
          </SelectControl></label>
          <div className="align-grid division-alignment-actions" role="group" aria-label={`${divisionColumns ? "水平" : "垂直"}等分点`} style={{ gridTemplateColumns: `repeat(${divisionActions[division].length}, minmax(0, 1fr))` }}>
            {divisionActions[division].map((action, index) => <button key={action} type="button" title={`第 ${index + 1} ${divisionColumns ? "列" : "行"} · ${index + 1}/${division}`} aria-label={`定位到第 ${index + 1} ${divisionColumns ? "列" : "行"} · ${index + 1}/${division}`} aria-describedby={reference === "selection" ? divisionHelpId : undefined} disabled={reference === "selection" || !canArrangeAction(action)} onClick={() => arrange(action)}>{index + 1}/{division}</button>)}
          </div>
          {reference === "selection" && <p id={divisionHelpId} className="selection-note">等分定位需先将“对齐到”切换为照片、画布或参数区。</p>}
          {layers.length >= 3 && canArrange && <div className="align-grid" role="group" aria-label="等间距分布">
            <button type="button" disabled={!canArrangeAction("distribute-x")} title="保持两端位置，均分文字边界间的空隙" onClick={() => arrange("distribute-x")}>横向等间距</button>
            <button type="button" disabled={!canArrangeAction("distribute-y")} title="保持两端位置，均分文字边界间的空隙" onClick={() => arrange("distribute-y")}>纵向等间距</button>
          </div>}
          {!single && <DistributionControls key={`${photo.id}:${[...selectedIds].sort().join(",")}`} document={design} photo={photo} ids={selectedIds} onRange={onRange} onClear={onClearRange} onStart={onStart} onEnd={onEnd} />}
          <Segmented label="旋转" value={mixed("rotation") ? "" : String(first.rotation)} options={[{ value: "0", label: "不旋转" }, { value: "-90", label: "左转" }, { value: "90", label: "右转" }]} onChange={value => patch({ rotation: Number(value) as WatermarkLayer["rotation"] })} />
        </div>
      </fieldset>
    </section> : <section className="inspector-section muted-section"><strong>选择水印元素</strong><p>{design.layers.length ? "点选水印以编辑内容和样式。" : "点击「添加水印」创建文字、拍摄参数或签名。"}</p></section>}
  </div>;
}
