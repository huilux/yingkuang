import { reveal, stopReveal, useSelectionMotion } from "./workspace/navigation-motion";
import { useLayoutEffect, useRef, useState } from "react";
import {
  CaretDown,
  Eye,
  EyeSlash,
  ImageSquare,
  LockSimple,
  Minus,
  Palette,
  TextT,
  Camera,
  Aperture,
  Clock,
  CalendarBlank,
  Ruler,
  Signature,
  Tag,
} from "@phosphor-icons/react";
import { isVisible } from "./canvas-camera";
import { resolveLayerText } from "./editor-model";
import { effectiveMarkOptions, effectivePaletteOptions, effectiveShapeOptions, vectorMarkPresets } from "./layer-graphics";
import { ParameterPicker } from "./ParameterPicker";
import type { LayerPatch } from "./selection-model";
import type { EditorDocument, LayerSource, PhotoAsset } from "./types";

function layerIcon(source: string) {
  if (source === "signatureImage") return ImageSquare;
  if (source === "shape") return Minus;
  if (source === "paletteStrip") return Palette;
  if (source === "vectorMark") return Aperture;
  if (source === "custom") return TextT;
  if (source === "camera" || source === "lens" || source === "model" || source === "make") return Camera;
  if (source === "aperture") return Aperture;
  if (source === "shutter") return Clock;
  if (source.startsWith("captured")) return CalendarBlank;
  if (source.startsWith("profile")) return Signature;
  if (source.startsWith("focalLength")) return Ruler;
  return Tag;
}

type Props = {
  document?: EditorDocument;
  photo?: PhotoAsset;
  selectedIds: string[];
  visible: boolean;
  compact?: boolean;
  onEdit: (id: string) => void;
  onOpenProfile: () => void;
  onSelect: (id: string, extend: boolean) => void;
  onSelectionChange: (ids: string[]) => void;
  onPatch: (patches: LayerPatch[]) => void;
  onAdd: (source: LayerSource) => void;
};

export function WatermarkLayers({
  document: design,
  photo,
  selectedIds,
  visible,
  compact,
  onEdit,
  onOpenProfile,
  onSelect,
  onSelectionChange,
  onPatch,
  onAdd,
}: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const folded = compact && collapsed && !!selectedIds.length;
  const layerList = useRef<HTMLDivElement>(null);
  const items = design?.layers ?? [];
  const layers = items.filter((layer) => selectedIds.includes(layer.id));
  const selectionKey = selectedIds.join("\0");
  const lastSelection = useRef("");
  useLayoutEffect(() => {
    const list = layerList.current;
    if (!visible || !list || !selectedIds.length) return;
    const selected = [...list.children].find(
      (row) => row.getAttribute("data-layer-id") === selectedIds[selectedIds.length - 1],
    );
    if (!selected) return;
    const bounds = list.getBoundingClientRect(),
      row = selected.getBoundingClientRect();
    const offset = row.top < bounds.top ? row.top - bounds.top : Math.max(0, row.bottom - bounds.bottom);
    reveal(list, "scrollTop", list.scrollTop + offset, !!lastSelection.current);
    lastSelection.current = selectionKey;
    return () => stopReveal(list);
  }, [selectionKey, visible, compact, folded, items.length]);
  useSelectionMotion(layerList, folded ? undefined : selectionKey, ".layer-cursor");
  return (
    <div
      className={`watermark-layers${folded ? " folded" : ""}${selectedIds.length ? " has-selection" : ""}`}
    >
      <section className="inspector-section layer-section">
        <div className="section-heading layer-heading">
          {compact && !!selectedIds.length && (
            <button
              type="button"
              className="fold-layers"
              aria-label={folded ? "展开水印图层" : "折叠水印图层"}
              aria-expanded={!folded}
              onClick={() => setCollapsed(!collapsed)}
            >
              <CaretDown />
            </button>
          )}
          <strong>
            水印图层<span className="layer-count">{items.length}</span>
          </strong>
          <div className="layer-heading-actions">
            {design && <ParameterPicker photo={photo} onAdd={onAdd} onOpenProfile={onOpenProfile} />}
          </div>
        </div>
        <div className="selection-toolbar" hidden={!design || folded}>
          <span title="按住 Shift 点选可多选">
            {layers.length ? `已选 ${layers.length} 项` : "Shift 点选多选"}
          </span>
          <button
            type="button"
            onClick={() =>
              onSelectionChange(
                design
                  ? items.filter((layer) => isVisible(layer, design.regions)).map((layer) => layer.id)
                  : [],
              )
            }
          >
            全选
          </button>
          <button type="button" disabled={!layers.length} onClick={() => onSelectionChange([])}>
            清除
          </button>
        </div>
        <div
          className="layer-list"
          hidden={folded}
          ref={layerList}
          onKeyDown={(event) => {
            if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
            const target = event.target as HTMLElement;
            const vim = target.closest('[data-keymap="vim"]');
            const delta =
              event.key === "ArrowDown" || (vim && event.key === "j")
                ? 1
                : event.key === "ArrowUp" || (vim && event.key === "k")
                  ? -1
                  : 0;
            if (!delta || !target.matches(".layer-main")) return;
            event.preventDefault();
            event.stopPropagation();
            const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(".layer-main")];
            const next = rows.indexOf(target as HTMLButtonElement) + delta;
            if (!rows[next]) return;
            rows[next].focus({ preventScroll: true });
            onSelect(items[next].id, event.shiftKey);
          }}
        >
          {!design && <p className="element-empty">导入照片后，在这里添加文字、参数或签名。</p>}
          {items.map((item) => {
            const Icon = layerIcon(item.source);
            const value =
              item.region !== "canvas" && !design?.regions[item.region].enabled
                ? "区域已关闭"
                : item.source === "signatureImage"
                  ? "PNG 签名"
                  : item.source === "shape"
                    ? (() => {
                        const s = effectiveShapeOptions(item);
                        const label = s.kind === "frame" ? "细框" : s.kind === "rect" ? "色块" : "线条";
                        return `${label} ${Math.round(s.width)}×${Math.round(s.height)}`;
                      })()
                    : item.source === "paletteStrip"
                      ? `照片主色 · ${effectivePaletteOptions(item).count} 色`
                      : item.source === "vectorMark"
                        ? (() => {
                            const m = effectiveMarkOptions(item);
                            const presetLabel = vectorMarkPresets.find((p) => p.id === m.preset)?.label;
                            return presetLabel ? `矢量徽标 · ${presetLabel}` : "自定义矢量徽标";
                          })()
                        : photo
                          ? resolveLayerText(item, photo) || "参数缺失"
                          : "";
            return (
              <div
                className={`layer-row ${selectedIds.includes(item.id) ? "selected" : ""}`}
                data-layer-id={item.id}
                key={item.id}
              >
                {selectedIds.length === 1 && selectedIds[0] === item.id && (
                  <span className="layer-cursor" aria-hidden />
                )}
                <button
                  className="layer-main"
                  type="button"
                  aria-pressed={selectedIds.includes(item.id)}
                  aria-label={`选择图层 ${item.name}`}
                  onClick={(event) => onSelect(item.id, event.shiftKey)}
                  onDoubleClick={() => {
                    if (!item.locked) onEdit(item.id);
                  }}
                >
                  <Icon aria-hidden />
                  <span>
                    <strong title={item.groupId ? `${item.name} · 组合` : item.name}>
                      {item.name}
                      {item.groupId ? " · 组合" : ""}
                    </strong>
                    <small title={value}>{value}</small>
                  </span>
                  {item.locked && <LockSimple className="layer-lock-indicator" aria-label="已锁定" />}
                </button>
                <button
                  className="layer-visibility"
                  type="button"
                  aria-label={`${item.visible ? "隐藏" : "显示"}${item.name}`}
                  onClick={() => onPatch([{ id: item.id, patch: { visible: !item.visible } }])}
                >
                  {item.visible ? <Eye /> : <EyeSlash />}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
