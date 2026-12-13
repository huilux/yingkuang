import { orderedPhotos, type CollageDraft } from "./geometry.ts";
import type { ReviewSets } from "../photo-scope";

// A lightweight cursor for the current session. The persistent library
// stores member indices, while this record detects changes in the filmstrip.
export type CollageMemory = {
  draft: CollageDraft;
  sheetId?: string;
  members: string[];
  checked: string[];
};

export function rememberCollage(sets: ReviewSets, draft: CollageDraft): CollageMemory {
  return {
    draft,
    members: orderedPhotos(sets, draft.range, draft.ids).map((photo) => photo.id),
    checked: sets.selected.map((photo) => photo.id),
  };
}
export function resumeCollage(sets: ReviewSets, memory?: CollageMemory) {
  if (!memory?.members.length) return;
  const { members, draft, checked } = memory;
  const all = new Set(sets.all.map((photo) => photo.id));
  if (members.some((id) => !all.has(id))) return;
  const sameChecks =
    checked.length === sets.selected.length && checked.every((id, i) => sets.selected[i].id === id);
  const live = orderedPhotos(sets, draft.range, draft.ids);
  const sameScope = live.length === members.length && members.every((id, i) => live[i]?.id === id);
  return {
    sheetId: memory.sheetId,
    auto: sameChecks && sameScope,
    draft: sameScope ? draft : { ...draft, ids: members },
  };
}
