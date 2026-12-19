import type { EditorDocument, FrameSettings, PhotoAsset, PhotoCrop } from "./types";
import { sameLayoutValue } from "./template-layout.ts";

export type HistoryEntry = {
  label?: string;
  documents: Record<string, EditorDocument>;
  overrides: Record<string, PhotoAsset["overrides"]>;
  templates: Record<string, string | undefined>;
  crops: Record<string, PhotoCrop | undefined>;
};

/** Capturing the inverse must succeed before either history stack is changed. */
export class EditHistory<T extends object> {
  private past: T[] = [];
  private future: T[] = [];
  private readonly limit: number;
  constructor(limit = 80) { this.limit = limit; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  get position() { return this.past.length; }
  get timeline() { return this.past.concat([...this.future].reverse()); }
  moveTo(position: number, capture: (entry: T) => T) {
    if (!Number.isInteger(position) || position < 0 || position > this.past.length + this.future.length) {
      throw new RangeError("历史位置无效");
    }
    // Stage the entire jump before publishing either stack.
    const past = this.past.slice(), future = this.future.slice();
    while (past.length > position) future.push(capture(past.pop()!));
    while (past.length < position) past.push(capture(future.pop()!));
    this.past = past;
    this.future = future;
  }
  clear() { this.past = []; this.future = []; }
  record(entry: T) {
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
  undo(capture: (entry: T) => T): T | undefined {
    const entry = this.past[this.past.length - 1]; if (!entry) return;
    const inverse = capture(entry);
    this.past.pop(); this.future.push(inverse); return entry;
  }
  redo(capture: (entry: T) => T): T | undefined {
    const entry = this.future[this.future.length - 1]; if (!entry) return;
    const inverse = capture(entry);
    this.future.pop(); this.past.push(inverse); return entry;
  }
  retain(keep: (entry: T) => boolean) {
    this.past = this.past.filter(keep);
    this.future = this.future.filter(keep);
  }
  updateEntries(update: (entry: T) => void) { for (const entry of [...this.past, ...this.future]) update(entry); }
}

// The editor only renders the final state of a jump. For overlapping entries,
// capture the intermediate state from the preceding step, not the live canvas.
export function moveWorkspaceHistory(
  history: EditHistory<HistoryEntry>,
  position: number,
  capture: (ids: string[]) => HistoryEntry,
) {
  const result: HistoryEntry = { documents: {}, crops: {}, templates: {}, overrides: {} };
  history.moveTo(position, entry => {
    const ids = Object.keys(entry.documents);
    const inverse = capture(ids.filter(id => !result.documents[id]));
    inverse.label = entry.label;
    for (const id of ids) {
      if (result.documents[id]) {
        inverse.documents[id] = result.documents[id];
        inverse.crops[id] = result.crops[id];
        inverse.templates[id] = result.templates[id];
        inverse.overrides[id] = result.overrides[id];
      }
      result.documents[id] = entry.documents[id];
      result.crops[id] = entry.crops[id];
      result.templates[id] = entry.templates[id];
      result.overrides[id] = entry.overrides[id];
    }
    return inverse;
  });
  return result;
}

const frameLabels: Record<keyof FrameSettings, string> = {
  canvasRatio: "画布比例", type: "相框类型", color: "相框颜色", blur: "模糊程度",
  brightness: "背景亮度", paddingX: "水平留白", paddingY: "垂直留白", radius: "圆角",
  mountWidth: "装裱黑框", shadow: "阴影", photoBorderWidth: "描边宽度", photoBorderColor: "描边颜色",
};

export function describeEdit(before: EditorDocument, after: EditorDocument) {
  const fields = (Object.keys(frameLabels) as (keyof FrameSettings)[])
    .filter(key => before.frame[key] !== after.frame[key]);
  if (fields.length) {
    const key = fields[0], from = before.frame[key], to = after.frame[key];
    if (fields.length === 1 && key !== "canvasRatio" && typeof from === "number" && typeof to === "number") {
      return frameLabels[key] + "  " + from + " → " + to;
    }
    return "调整" + fields.map(field => frameLabels[field]).join("、");
  }
  if (!sameLayoutValue(before.regions, after.regions)) return "调整水印留白区";
  if (after.layers.length > before.layers.length) return "添加水印 · " + after.layers[after.layers.length - 1].name;
  if (after.layers.length < before.layers.length) return "删除水印";
  const changed = after.layers.filter((layer, i) => !sameLayoutValue(layer, before.layers[i]));
  if (changed.length === 1) {
    const layer = changed[0], old = before.layers.find(item => item.id === layer.id);
    if (old && old.visible !== layer.visible) return (layer.visible ? "显示" : "隐藏") + " · " + layer.name;
    if (old && old.locked !== layer.locked) return (layer.locked ? "锁定" : "解锁") + " · " + layer.name;
    return "调整水印 · " + layer.name;
  }
  return changed.length ? "调整 " + changed.length + " 个水印" : "调整水印排版";
}

/** A removed path may be imported again. Do not let old history follow it. */
export function retainHistoryPhotos(entry: HistoryEntry, removed: ReadonlySet<string>) {
  for (const id of Object.keys(entry.documents)) {
    if (!removed.has(id)) continue;
    delete entry.documents[id];
    delete entry.crops[id];
    delete entry.templates[id];
    delete entry.overrides[id];
  }
  return Object.keys(entry.documents).length > 0;
}
