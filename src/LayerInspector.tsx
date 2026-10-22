import { TextOptionsControls } from "./TextOptionsControls";
import { isProfileSource } from "./personal-profile";
import { FontPicker } from "./FontPicker";
import { SelectControl } from "./SelectControl";
import { useEffect, useId, useRef, useState } from "react";
import { AlignCenterHorizontal, AlignCenterVertical, CaretDown, Eye, EyeSlash, ImageSquare, LockSimple, LockSimpleOpen, TextT, Trash } from "@phosphor-icons/react";
import { selectedGroup, selectionLocked } from "./layer-groups";
import { calculateGeometry, metadataOptionForSource, metadataValue, resolveLayerText } from "./editor-model";
import { isVisible, regionNames } from "./canvas-camera";
import { SliderRow, Segmented } from "./EditorControls";
import { NumericInput } from "./NumericInput";
import { ParameterPicker } from "./ParameterPicker";
import { DistributionControls } from "./DistributionControls";
import { canPositionAlongAxis, positionPatch, type AlignReference, type ArrangeAction, type LayerPatch } from "./selection-model";
import type { EditorDocument, LayerSource, PhotoAsset, RegionId, WatermarkLayer } from "./types";

// Coordinate percentages become f32 normalized positions in the native renderer.
const isValidCoordinate = (percent: number) => Number.isFinite(Math.fround(percent / 100));

type Props = {
  document: EditorDocument;
  photo?: PhotoAsset;
  selectedIds: string[];
  editingGroupId?: string;
  onOpenProfile: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEditGroup: () => void;
  onSelect: (id: string, extend: boolean) => void;
  onSelectionChange: (ids: string[]) => void;
  onPatch: (patches: LayerPatch[], record?: boolean) => void;
  onAdd: (source: LayerSource) => void;
  onDelete: () => void;
  onStart: () => void;
  onEnd: () => void;
  onOverride: (source: LayerSource, value?: string) => void;
  onArrange: (action: ArrangeAction, reference: AlignReference) => void;
  onRange: (axis: "x" | "y", ratio: number, record?: boolean) => void;
  onClearRange: () => void;
};

export function LayerInspector({ document: design, photo, selectedIds, onOpenProfile, editingGroupId, onGroup, onUngroup, onEditGroup, onSelect, onSelectionChange, onPatch, onAdd, onDelete, onStart, onEnd, onOverride, onArrange, onRange, onClearRange }: Props) {
  const [reference, setReference] = useState<AlignReference | "region">("region");
  const [layersCollapsed,setLayersCollapsed]=useState(false);
  const [propertyTab, setPropertyTab] = useState<"common" | "layout">("common");
  const layerList=useRef<HTMLDivElement>(null);
  const layerListId=useId();
  const propertyId=useId();
  const propertyPanel=useRef<HTMLElement>(null);
  const lineHelpId = useId();
  const layers = design.layers.filter(layer => selectedIds.includes(layer.id));
  const first = layers[0];
  const single = layers.length === 1;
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
  const effectiveReference = single && reference === "selection" ? "region" : reference;
  const actualReference = effectiveReference === "region" ? (mixed("region") ? "canvas" : first?.region ?? "canvas") : effectiveReference;
  const canArrange = layers.length > 0 && layers.every(layer => isVisible(layer, design.regions)) && (actualReference === "photo" || actualReference === "selection" || available(actualReference));
  const visibleSelection = layers.length >= 2 && layers.every(layer => isVisible(layer, design.regions));
  const canAlignRow = visibleSelection && !!geometry && canPositionAlongAxis("y", layers, geometry);
  const canAlignColumn = visibleSelection && !!geometry && canPositionAlongAxis("x", layers, geometry);
  const lineNotice = !visibleSelection ? "隐藏元素或关闭区域中的元素无法参与对齐。" : !canAlignRow || !canAlignColumn ? "所属区域空间不足，请增加留白或区域额外空间。" : "";
  const verticalThirds = actualReference === "left" || actualReference === "right";
  const arrange = (action: ArrangeAction) => onArrange(action, actualReference);
  const selectedSource = single && first.source !== "custom" ? metadataOptionForSource(first.source) : null;
  const selectionKey=selectedIds.join("\0");
  useEffect(()=>{
    const list=layerList.current;
    if(layersCollapsed || !list || !selectedIds.length)return;
    const selected=[...list.children].find(row=>row.getAttribute("data-layer-id")===selectedIds[selectedIds.length-1]);
    if(!selected)return;
    const bounds=list.getBoundingClientRect(),row=selected.getBoundingClientRect();
    if(row.top<bounds.top)list.scrollTop-=bounds.top-row.top;
    else if(row.bottom>bounds.bottom)list.scrollTop+=row.bottom-bounds.bottom;
  },[selectionKey,layersCollapsed]);

  function selectPropertyTab(tab: "common" | "layout") {
    // Focusing before hiding a page also commits an active numeric draft.
    propertyPanel.current?.querySelector<HTMLButtonElement>(`[id="${propertyId}-${tab}-tab"]`)?.focus({ preventScroll: true });
    setPropertyTab(tab);
    if (propertyPanel.current) propertyPanel.current.scrollTop = 0;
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
    <section className="inspector-section layer-section">
      <div className="section-heading layer-heading">
        <strong>水印元素<span className="layer-count">{design.layers.length}</span></strong>
        <div className="layer-heading-actions">
          <button className="layer-list-toggle" type="button" aria-label={layersCollapsed ? "展开图层列表" : "收起图层列表"} title={layersCollapsed ? "展开图层列表" : "收起图层列表，为属性留出空间"} aria-expanded={!layersCollapsed} aria-controls={layerListId} onClick={() => setLayersCollapsed(value => !value)}><CaretDown aria-hidden="true" /></button>
          <ParameterPicker photo={photo} onAdd={onAdd} onOpenProfile={onOpenProfile} />
        </div>
      </div>
      <div className="selection-toolbar">
        <span title="按住 Shift 点选可多选">{layers.length ? `已选 ${layers.length} 项` : "Shift 点选多选"}</span>
        <button type="button" onClick={() => onSelectionChange(design.layers.filter(layer => isVisible(layer, design.regions)).map(layer => layer.id))}>全选</button>
        <button type="button" disabled={!layers.length} onClick={() => onSelectionChange([])}>清除</button>
      </div>
      <div className="layer-list" ref={layerList} id={layerListId} hidden={layersCollapsed}>
        {design.layers.map(item => <div className={`layer-row ${selectedIds.includes(item.id) ? "selected" : ""}`} data-layer-id={item.id} key={item.id}>
          <button className="layer-main" type="button" aria-pressed={selectedIds.includes(item.id)} aria-label={`选择图层 ${item.name}`} onClick={event => onSelect(item.id, event.shiftKey)}>
            {item.source === "signatureImage" ? <ImageSquare aria-hidden="true" /> : <TextT aria-hidden="true" />}
            <span>
              <strong title={item.groupId ? `${item.name} · 组合` : item.name}>{item.name}{item.groupId ? " · 组合" : ""}</strong>
              <small>{item.region !== "canvas" && !design.regions[item.region].enabled ? "区域已关闭" : item.source === "signatureImage" ? "PNG 签名" : photo ? resolveLayerText(item, photo) || "参数缺失" : ""}</small>
            </span>
            {item.locked && <LockSimple className="layer-lock-indicator" aria-label="已锁定" />}
          </button>
          <button className="layer-visibility" type="button" aria-label={`${item.visible ? "隐藏" : "显示"}${item.name}`} onClick={() => onPatch([{ id: item.id, patch: { visible: !item.visible } }])}>{item.visible ? <Eye /> : <EyeSlash />}</button>
        </div>)}
      </div>
    </section>
    {first && photo ? <section className="inspector-section selected-layer-panel" ref={propertyPanel}>
      <div className="selected-layer-header">
        <div className="section-heading">
          <h2 title={single ? first.name : undefined}>{single ? first.name : `已选择 ${layers.length} 个元素`}</h2>
          <div className="selected-layer-actions">
            <button type="button" className="layer-lock-action" title={locked ? "解锁所选" : "锁定所选"} aria-pressed={locked} onClick={() => patch({ locked: !locked })}>
              {locked ? <LockSimple aria-hidden="true" /> : <LockSimpleOpen aria-hidden="true" />}<span className="visually-hidden">{locked ? "解锁所选" : "锁定所选"}</span>
            </button>
            <button type="button" className="danger-action" disabled={locked} onClick={onDelete}><Trash aria-hidden="true" /> 删除</button>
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
          </div> : first.source === "custom" ? <label className="field">
            <span>文字内容</span><textarea className="text-input caption-input" aria-label="文字内容" rows={2} maxLength={2000} value={first.customValue} onChange={event => patch({ customValue: event.currentTarget.value })} />
          </label> : <div className="field metadata-value-field">
            <label><span title={selectedSource ? `来源：${selectedSource.sourceLabel}` : undefined}>当前照片显示值</span><input className="text-input" aria-label="当前照片显示值" maxLength={2000} value={photo.overrides?.[first.source] ?? metadataValue(photo, first.source) ?? ""} placeholder="未读取到，可手动补充" onChange={event => onOverride(first.source, event.currentTarget.value)} /></label>
            {photo.overrides?.[first.source] !== undefined && <button className="restore-field" type="button" onClick={() => onOverride(first.source)}>恢复原值</button>}
          </div>)}
          {!single && <p className="selection-note">{!allImages && textLayers.length !== layers.length ? "文字样式只修改文字；透明度应用到全部所选元素。" : "统一修改所选元素的样式，内容保留各自的值。"}</p>}
          {!allImages && <FontPicker value={mixed("fontFamily") ? "" : styleLayer.fontFamily} onChange={fontFamily => patch({ fontFamily })} />}
          <SliderRow label={allImages ? "签名宽度" : "字号"} suffix={allImages ? "% 照片短边" : undefined} value={styleLayer.fontSize} mixed={mixed("fontSize")} min={allImages ? 2 : 8} max={allImages ? 100 : 120} step={0.1} onStart={onStart} onEnd={onEnd} onChange={value => patch({ fontSize: value }, false)} />
          {!allImages && <div className="watermark-style-pair">
            <label className="field"><span>字重</span><SelectControl aria-label="字重" value={mixed("fontWeight") ? "" : styleLayer.fontWeight} onChange={event => patch({ fontWeight: Number(event.currentTarget.value) as WatermarkLayer["fontWeight"] })}>
              {mixed("fontWeight") && <option value="" disabled>多种字重</option>}<option value="400">常规</option><option value="500">中等</option><option value="600">半粗</option><option value="700">粗体</option>
            </SelectControl></label>
            <label className="field color-field"><span>文字颜色{mixed("color") ? " · 多种" : ""}</span><span className="color-input-wrap"><input type="color" aria-label="文字颜色" value={styleLayer.color} onChange={event => patch({ color: event.currentTarget.value })} /><code>{mixed("color") ? "多种" : styleLayer.color.toUpperCase()}</code></span></label>
          </div>}
          <SliderRow label="透明度" value={Number((first.opacity * 100).toFixed(6))} mixed={mixed("opacity")} min={0} max={100} step={0.1} suffix="%" onStart={onStart} onEnd={onEnd} onChange={value => patch({ opacity: value / 100 }, false)} />
          {single && first.source !== "signatureImage" && <TextOptionsControls key={first.id} layer={first} photo={photo} onChange={textOptions => patch({ textOptions })} />}
        </div>
        <div className="inspector-property-page" id={`${propertyId}-layout`} role="tabpanel" aria-labelledby={`${propertyId}-layout-tab`} hidden={propertyTab !== "layout"} tabIndex={0}>
          <label className="field"><span>所属区域</span><SelectControl aria-label="所属区域" value={mixed("region") ? "" : first.region} onChange={event => assignRegion(event.currentTarget.value as RegionId)}>
            {mixed("region") && <option value="" disabled>多个区域</option>}
            {(Object.keys(regionNames) as RegionId[]).map(id => <option key={id} value={id} disabled={!available(id)}>{regionNames[id]}{id !== "canvas" && !design.regions[id].enabled ? "（未启用）" : ""}</option>)}
          </SelectControl></label>
          {!single && <fieldset className="line-alignment-controls" aria-describedby={lineNotice ? lineHelpId : undefined}>
            <legend>元素互相对齐</legend>
            <div className="align-grid line-alignment-actions">
              <button type="button" disabled={!canAlignRow} title="统一纵向中心，保留每个元素的横向位置和样式" onClick={() => onArrange("center-y", "selection")}><AlignCenterVertical aria-hidden="true" />对齐成一行</button>
              <button type="button" disabled={!canAlignColumn} title="统一横向中心，保留每个元素的纵向位置和样式" onClick={() => onArrange("center-x", "selection")}><AlignCenterHorizontal aria-hidden="true" />对齐成一列</button>
            </div>
            {lineNotice && <p className="selection-note" id={lineHelpId}>{lineNotice}</p>}
          </fieldset>}
          <label className="field"><span>对齐参照</span><SelectControl aria-label="对齐参照" value={effectiveReference} onChange={event => setReference(event.currentTarget.value as AlignReference | "region")}>
            <option value="region">所属区域{mixed("region") ? "（当前为画布）" : ""}</option>
            {!single && <option value="selection">所选元素</option>}
            <option value="canvas">整个画布</option><option value="photo">照片</option>
            {(["top", "bottom", "left", "right"] as const).map(id => <option key={id} value={id} disabled={!available(id)}>{regionNames[id]}</option>)}
          </SelectControl></label>
          <div className="align-grid basic-alignment-actions" role="group" aria-label="基础对齐">
            {([["left", "左对齐"], ["center-x", "水平居中"], ["right", "右对齐"], ["top", "顶部对齐"], ["center-y", "垂直居中"], ["bottom", "底部对齐"]] as const).map(([action, label]) => <button key={action} type="button" disabled={!canArrange} onClick={() => arrange(action)}>{label}</button>)}
          </div>
          {!canArrange && <p className="selection-note">隐藏元素或关闭的区域不参与画布排版。</p>}
          {!single && effectiveReference === "selection" && <p className="selection-note">逐项对齐到选区边界。</p>}
          {layers.length >= 3 && <div className="align-grid" role="group" aria-label="等间距分布">
            <button type="button" disabled={!canArrange} title="保持两端位置，均分文字边界间的空隙" onClick={() => arrange("distribute-x")}>横向等间距</button>
            <button type="button" disabled={!canArrange} title="保持两端位置，均分文字边界间的空隙" onClick={() => arrange("distribute-y")}>纵向等间距</button>
          </div>}
          {!single && <DistributionControls key={`${photo.id}:${[...selectedIds].sort().join(",")}`} document={design} photo={photo} ids={selectedIds} onRange={onRange} onClear={onClearRange} onStart={onStart} onEnd={onEnd} />}
          {single && <>
            <div className="coordinate-inputs">
              <label>X · 区域 %<NumericInput key={`${first.id}-x`} label="X 坐标" isValid={isValidCoordinate} value={Number((first.x * 100).toFixed(2))} step={0.1} onCommit={value => patch({ x: value / 100 })} /></label>
              <label>Y · 区域 %<NumericInput key={`${first.id}-y`} label="Y 坐标" isValid={isValidCoordinate} value={Number((first.y * 100).toFixed(2))} step={0.1} onCommit={value => patch({ y: value / 100 })} /></label>
            </div>
            {(first.x < 0 || first.x > 1 || first.y < 0 || first.y > 1) && <p className="selection-note">元素已移出所属区域，可对齐居中找回。</p>}
          </>}
          <Segmented label="旋转" value={mixed("rotation") ? "" : String(first.rotation)} options={[{ value: "0", label: "不旋转" }, { value: "-90", label: "左转" }, { value: "90", label: "右转" }]} onChange={value => patch({ rotation: Number(value) as WatermarkLayer["rotation"] })} />
          <details className="watermark-more-layout"><summary>更多排版</summary><div className="align-grid">
            <button type="button" disabled={!canArrange} onClick={() => arrange("third-1")}>第 1 {verticalThirds ? "列" : "行"} · 1/3</button>
            <button type="button" disabled={!canArrange} onClick={() => arrange("third-2")}>第 2 {verticalThirds ? "列" : "行"} · 2/3</button>
          </div></details>
        </div>
      </fieldset>
    </section> : <section className="inspector-section muted-section"><strong>选择水印元素</strong><p>点击画布或上方列表开始编辑。按住 Shift 点选可多选，也可通过「添加水印」新增文字、参数或签名。</p></section>}
  </div>;
}
