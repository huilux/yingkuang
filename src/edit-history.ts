import type { EditorDocument, PhotoAsset, PhotoCrop } from "./types";

export type HistoryEntry = {
  documents: Record<string, EditorDocument>;
  overrides: Record<string, PhotoAsset["overrides"]>;
  templates: Record<string, string | undefined>;
  crops: Record<string, PhotoCrop | undefined>;
  snapshotRefs: Record<string, string | undefined>;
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
  updateEntries(update: (entry: T) => void) { for (const entry of [...this.past, ...this.future]) update(entry); }
}
