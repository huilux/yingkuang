import type { EditorDocument, PhotoAsset, PhotoCrop } from "./types";

export type HistoryEntry = {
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
