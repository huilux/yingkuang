import {motionFor} from "./workspace/motion";
import { PhotoColorPicker } from "./PhotoColorPicker";
import { ColorControl } from "./ColorControl";
import { TextContentEditor } from "./TextContentEditor";
import { TextOptionsControls } from "./TextOptionsControls";
import { isProfileSource } from "./personal-profile";
import { FontPicker } from "./FontPicker";
import { SelectControl } from "./SelectControl";
import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { LockSimple, LockSimpleOpen, Trash, AlignLeftSimple, AlignRightSimple, AlignTopSimple, AlignBottomSimple, AlignCenterHorizontalSimple, AlignCenterVerticalSimple } from "@phosphor-icons/react";
import { selectedGroup, selectionLocked } from "./layer-groups";
import { calculateGeometry, metadataOptionForSource, metadataValue, resolveLayerText } from "./editor-model";
import { isVisible, regionNames } from "./canvas-camera";
import { SliderRow, Segmented } from "./EditorControls";
import { NumericInput } from "./NumericInput";
import { DistributionControls } from "./DistributionControls";
import { arrangementAxis, canPositionAlongAxis, positionPatch, type AlignReference, type ArrangeAction, type LayerPatch } from "./selection-model";
import type { EditorDocument, LayerSource, PhotoAsset, RegionId, WatermarkLayer } from "./types";

// Coordinate percentages become f32 normalized positions in the native renderer.
const isValidCoordinate = (percent: number) => Number.isFinite(Math.fround(percent / 100));

export type LayerView = {tab:"common"|"layout";common:number;layout:number;focus:number};
type Props = {
  view?: RefObject<LayerView>;
  document: EditorDocument;
  photo?: PhotoAsset;
  selectedIds: string[];
  editingGroupId?: string;
  draft: boolean;
  focusRequest: number;
  onCancelDraft: () => void;
  onOpenProfile: () => void;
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

export function LayerInspector({ view, document: design, photo, selectedIds, draft, focusRequest, onCancelDraft, onOpenProfile, editingGroupId, onGroup, onUngroup, onEditGroup, onPatch, onDelete, onStart, onEnd, onOverride, onArrange, onRange, onClearRange }: Props) {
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
  const textLayers = layers.filter(layer=>layer.source !== "signatureImage");
  const styleLayer = textLayers[0] ?? first;
  const group = selectedGroup(design, selectedIds);
  const locked = selectionLocked(design, selectedIds);
  const hasGroup = layers.some(layer => layer.groupId);
  const textStyle = (key: string) => ["fontFamily", "fontSize", "fontWeight", "color"].includes(key);
  const mixed = (key: keyof WatermarkLayer) => {
    const targets = textStyle(key) && textLayers.length ? textLayers : layers;
    return targets.some(layer => layer[key] !== targets[0]?.[key]);
  };
  const patch = (values: Partial<WatermarkLayer>, record = true) => onPatch(layers.filter(layer=>allImages || layer.source !== "signatureImage" || !Object.keys(values).every(textStyle)).map(layer => ({ id: layer.id, patch: values })), record);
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
      <fieldset className="layer-edit-fields" disabled={locked}>
        <div className="inspector-property-page" id={`${propertyId}-common`} role="tabpanel" aria-labelledby={`${propertyId}-common-tab`} hidden={propertyTab !== "common"} tabIndex={0}>
          {single && (isProfileSource(first.source) ? <div className="field profile-source-field">
            <span>{first.source === "signatureImage" ? "引用本机当前 PNG 签名" : (resolveLayerText(first, photo) || `未设置${first.name}`)}</span>
            <button className="button secondary" type="button" onClick={onOpenProfile}>管理个人署名</button>
          </div> : first.source === "custom" ? <TextContentEditor key={`content-${first.id}`} layer={first} photo={photo} onChange={patch} onCancel={draft ? onCancelDraft : undefined} /> : <div className="field metadata-value-field">
            <label><span title={selectedSource ? `来源：${selectedSource.sourceLabel}` : undefined}>当前照片显示值</span><input className="text-input" aria-label="当前照片显示值" maxLength={2000} value={photo.overrides?.[first.source] ?? metadataValue(photo, first.source) ?? ""} placeholder="未读取到，可手动补充" onChange={event => onOverride(first.source, event.currentTarget.value)} /></label>
            {photo.overrides?.[first.source] !== undefined && <button className="restore-field" type="button" onClick={() => onOverride(first.source)}>恢复原值</button>}
          </div>)}
          {!single && <p className="selection-note">{!allImages && textLayers.length !== layers.length ? "文字样式只修改文字；透明度应用到全部所选元素。" : "统一修改所选元素的样式，内容保留各自的值。"}</p>}
          {!allImages && <FontPicker value={mixed("fontFamily") ? "" : styleLayer.fontFamily} onChange={fontFamily => patch({ fontFamily })} />}
          <SliderRow label={allImages ? "签名宽度" : "字号"} suffix={allImages ? "% 照片短边" : undefined} value={styleLayer.fontSize} mixed={mixed("fontSize")} min={allImages ? 2 : 8} max={allImages ? 100 : 120} step={0.1} onStart={onStart} onEnd={onEnd} onChange={value => patch({ fontSize: value }, false)} />
          {!allImages && <><div className="watermark-style-pair">
            <label className="field"><span>字重</span><SelectControl aria-label="字重" value={mixed("fontWeight") ? "" : styleLayer.fontWeight} onChange={event => patch({ fontWeight: Number(event.currentTarget.value) as WatermarkLayer["fontWeight"] })}>
              {mixed("fontWeight") && <option value="" disabled>多种字重</option>}<option value="400">常规</option><option value="500">中等</option><option value="600">半粗</option><option value="700">粗体</option>
            </SelectControl></label>
            <ColorControl label="文字颜色" value={styleLayer.color} mixed={mixed("color")} onChange={color=>patch({color})} />
          </div><PhotoColorPicker photo={photo} onChange={color=>patch({color})} /></>}
          <SliderRow label="透明度" value={Number((first.opacity * 100).toFixed(6))} mixed={mixed("opacity")} min={0} max={100} step={0.1} suffix="%" onStart={onStart} onEnd={onEnd} onChange={value => patch({ opacity: value / 100 }, false)} />
          {single && first.source !== "signatureImage" && <TextOptionsControls key={first.id} layer={first} photo={photo} onChange={textOptions => patch({ textOptions })} />}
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
