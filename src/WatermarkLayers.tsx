import { useEffect, useRef } from "react";
import { Eye, EyeSlash, ImageSquare, LockSimple, TextT } from "@phosphor-icons/react";
import { isVisible } from "./canvas-camera";
import { resolveLayerText } from "./editor-model";
import { ParameterPicker } from "./ParameterPicker";
import type { LayerPatch } from "./selection-model";
import type { EditorDocument, LayerSource, PhotoAsset } from "./types";

type Props = {
  document?: EditorDocument;
  photo?: PhotoAsset;
  selectedIds: string[];
  visible: boolean;
  onOpenProfile: () => void;
  onSelect: (id: string, extend: boolean) => void;
  onSelectionChange: (ids: string[]) => void;
  onPatch: (patches: LayerPatch[]) => void;
  onAdd: (source: LayerSource) => void;
};

export function WatermarkLayers({ document: design, photo, selectedIds, visible, onOpenProfile, onSelect, onSelectionChange, onPatch, onAdd }: Props) {
  const layerList = useRef<HTMLDivElement>(null);
  const items = design?.layers ?? [];
  const layers = items.filter(layer => selectedIds.includes(layer.id));
  const selectionKey = selectedIds.join("\0");
  useEffect(() => {
    const list = layerList.current;
    if (!visible || !list || !selectedIds.length) return;
    const selected = [...list.children].find(row => row.getAttribute("data-layer-id") === selectedIds[selectedIds.length - 1]);
    if (!selected) return;
    const bounds = list.getBoundingClientRect(), row = selected.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [selectionKey, visible]);
  return <div className="watermark-layers">
    <section className="inspector-section layer-section">
      <div className="section-heading layer-heading">
        <strong>水印元素<span className="layer-count">{items.length}</span></strong>
        <div className="layer-heading-actions">
          {design && <ParameterPicker photo={photo} onAdd={onAdd} onOpenProfile={onOpenProfile} />}
        </div>
      </div>
      <div className="selection-toolbar" hidden={!design}>
        <span title="按住 Shift 点选可多选">{layers.length ? `已选 ${layers.length} 项` : "Shift 点选多选"}</span>
        <button type="button" onClick={() => onSelectionChange(design ? items.filter(layer => isVisible(layer, design.regions)).map(layer => layer.id) : [])}>全选</button>
        <button type="button" disabled={!layers.length} onClick={() => onSelectionChange([])}>清除</button>
      </div>
      <div className="layer-list" ref={layerList}>
        {!design && <p className="element-empty">导入照片后，在这里添加文字、参数或签名。</p>}
        {items.map(item => <div className={`layer-row ${selectedIds.includes(item.id) ? "selected" : ""}`} data-layer-id={item.id} key={item.id}>
          <button className="layer-main" type="button" aria-pressed={selectedIds.includes(item.id)} aria-label={`选择图层 ${item.name}`} onClick={event => onSelect(item.id, event.shiftKey)}>
            {item.source === "signatureImage" ? <ImageSquare aria-hidden="true" /> : <TextT aria-hidden="true" />}
            <span>
              <strong title={item.groupId ? `${item.name} · 组合` : item.name}>{item.name}{item.groupId ? " · 组合" : ""}</strong>
              <small>{item.region !== "canvas" && !design?.regions[item.region].enabled ? "区域已关闭" : item.source === "signatureImage" ? "PNG 签名" : photo ? resolveLayerText(item, photo) || "参数缺失" : ""}</small>
            </span>
            {item.locked && <LockSimple className="layer-lock-indicator" aria-label="已锁定" />}
          </button>
          <button className="layer-visibility" type="button" aria-label={`${item.visible ? "隐藏" : "显示"}${item.name}`} onClick={() => onPatch([{ id: item.id, patch: { visible: !item.visible } }])}>{item.visible ? <Eye /> : <EyeSlash />}</button>
        </div>)}
      </div>
    </section>
  </div>;
}
