import type { EditorDocument } from "./types";

/** Groups are flat, disjoint selection units. Editing inside one bypasses expansion. */
export function groupMembers(document: EditorDocument, id: string, editingGroupId?: string): string[] {
  const layer = document.layers.find(item => item.id === id);
  if (!layer) return [];
  return layer.groupId && layer.groupId !== editingGroupId
    ? document.layers.filter(item => item.groupId === layer.groupId).map(item => item.id) : [id];
}

export function selectGroupedLayer(document: EditorDocument, current: string[], id: string, extend = false, preserve = false, editingGroupId?: string): string[] {
  const members = groupMembers(document, id, editingGroupId);
  if (extend && current.length) return members.every(member => current.includes(member))
    ? current.filter(member => !members.includes(member)) : [...new Set([...current, ...members])];
  if (preserve && current.length > members.length && members.every(member => current.includes(member))) return current;
  // The first id is the member to focus when entering a group.
  return members.length > 1 ? [id, ...members.filter(member => member !== id)] : members;
}

export function selectedGroup(document: EditorDocument, ids: string[]): string | undefined {
  const members = document.layers.filter(layer => ids.includes(layer.id));
  const group = members[0]?.groupId;
  return group && members.every(layer => layer.groupId === group) &&
    document.layers.filter(layer => layer.groupId === group).length === members.length ? group : undefined;
}

export function selectionLocked(document: EditorDocument, ids: string[]): boolean {
  return document.layers.some(layer => ids.includes(layer.id) && layer.locked);
}

export function pruneLayerGroups(document: EditorDocument) {
  const sizes = new Map<string, number>();
  for (const layer of document.layers) if (layer.groupId) sizes.set(layer.groupId, (sizes.get(layer.groupId) ?? 0) + 1);
  for (const layer of document.layers) if (layer.groupId && sizes.get(layer.groupId)! < 2) delete layer.groupId;
}

export function groupLayers(document: EditorDocument, ids: string[], groupId: string): boolean {
  if (selectionLocked(document, ids)) return false;
  // Joining existing groups includes their other members, so no group is split accidentally.
  const members = new Set(ids.flatMap(id => groupMembers(document, id)));
  if (members.size < 2 || selectionLocked(document, [...members])) return false;
  for (const layer of document.layers) if (members.has(layer.id)) layer.groupId = groupId;
  pruneLayerGroups(document);
  return true;
}

export function ungroupLayers(document: EditorDocument, ids: string[]): boolean {
  const groups = new Set(document.layers.filter(layer => ids.includes(layer.id)).map(layer => layer.groupId).filter(Boolean));
  const members = document.layers.filter(layer => layer.groupId && groups.has(layer.groupId));
  if (!members.length || members.some(layer => layer.locked)) return false;
  for (const layer of members) delete layer.groupId;
  return true;
}
