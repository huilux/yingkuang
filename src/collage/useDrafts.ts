import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ReviewSets } from "../photo-scope";
import { contactSheetIssue } from "../contact-sheet";
import { gridFor, orderedPhotos, type CollageDraft } from "./geometry";
import { rememberCollage, resumeCollage, type CollageMemory } from "./memory";
import {
  captureCollage,
  readCollage,
  nextDraftName,
  validTitle,
  type DraftEntry,
  type DraftLibrary,
} from "./library";
import { initialComposition, useComposition } from "./useComposition";

type Scope = {
  sets: ReviewSets;
  initial?: CollageMemory;
  onKeep?: (value: CollageMemory | undefined) => void;
  library: DraftLibrary;
  onLibrary: (library: DraftLibrary) => void;
  flush: RefObject<(() => boolean) | undefined>;
};

export function useDrafts({ sets, initial, library, onKeep, onLibrary, flush }: Scope) {
  const byPath = useMemo(() => new Map(sets.all.map((photo) => [photo.path, photo])), [sets.all]);
  const [start] = useState(() => {
    const recent = resumeCollage(sets, initial);
    const current = library.entries.find((entry) => entry.id === library.current);
    if (recent?.auto && current && current.id === recent.sheetId) {
      return { draft: recent.draft, id: current.id };
    }
    if (!initial && current) {
      const { draft, missing } = readCollage(current, byPath);
      if (!missing) return { draft, id: current.id };
    }
    return { draft: initialComposition(sets), previous: recent?.sheetId };
  });
  const [open, setOpen] = useState(library.entries.length > 1 || (!start.id && !!library.entries.length));
  const [message, setMessage] = useState("");
  const [pendingDelete, setPendingDelete] = useState<DraftEntry>();
  const [removed, setRemoved] = useState<{ entry: DraftEntry; at: number }>();
  const [included, setIncluded] = useState<string[]>([]);
  const [repair, setRepair] = useState<DraftEntry>();
  const [naming, setNaming] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [skipResume, setSkipResume] = useState(false);
  const book = useRef(library);
  const editing = useRef(start.id);
  const saved = useRef(start.draft);
  const active = library.entries.find((item) => item.id === editing.current);
  const previous =
    !active && !skipResume ? library.entries.find((item) => item.id === start.previous) : undefined;
  const history = useComposition(() => start.draft, publish);
  const selected = useMemo(() => {
    const ids = new Set(included);
    return library.entries.filter((entry) => ids.has(entry.id));
  }, [included, library.entries]);
  function update(next: DraftLibrary) {
    book.current = next;
    onLibrary(next);
  }
  function remember(value: CollageDraft, id: string) {
    saved.current = value;
    editing.current = id;
    onKeep?.({ ...rememberCollage(sets, value), sheetId: id });
  }
  function publish(value: CollageDraft, force = false) {
    const { entries } = book.current;
    if (!force && saved.current === value) return true;
    const current = entries.find((item) => item.id === editing.current);
    if (contactSheetIssue(value.layout) || !orderedPhotos(sets, value.range, value.ids).length) {
      setMessage("设置未完成，已保留上一版");
      return false;
    }
    try {
      const id = current?.id ?? crypto.randomUUID(),
        name = current?.name ?? nextDraftName(entries);
      const entry = captureCollage(id, name, value, sets);
      remember(value, id);
      update({
        current: id,
        entries: current ? entries.map((item) => (item.id === id ? entry : item)) : [...entries, entry],
      });
      setMessage("");
      setSkipResume(true);
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
      return false;
    }
  }
  function finish(force = false) {
    history.end();
    return publish(history.latest(), force && !editing.current);
  }
  useLayoutEffect(() => {
    flush.current = () => {
      if (finish()) return true;
      setDiscard(true);
      return false;
    };
    return () => {
      flush.current = undefined;
    };
  });

  function save() {
    if (!finish(true)) return;
    setOpen(true);
    setNaming(true);
  }
  function rename(value: string) {
    const name = value.trim();
    if (!validTitle(name)) return "请使用 1–48 个字符，避开文件名保留符号。";
    const id = editing.current;
    if (book.current.entries.some((item) => item.id !== id && item.name === name))
      return "名称已存在，请换一个名称。";
    update({
      ...book.current,
      entries: book.current.entries.map((item) => (item.id === id ? { ...item, name } : item)),
    });
    setNaming(false);
    return "";
  }
  function edit(entry: DraftEntry) {
    if (!finish()) return false;
    const { draft, missing } = readCollage(entry, byPath);
    if (missing) {
      setRepair(entry);
      return false;
    }
    history.replace(draft, editing.current, entry.id);
    remember(draft, entry.id);
    setSkipResume(true);
    setMessage("");
    update({ ...book.current, current: entry.id });
    return true;
  }
  function create(ids: string[], from?: DraftEntry) {
    if (!finish() || !ids.length) return false;
    const template = from ? readCollage(from, byPath).draft : initialComposition(sets);
    const layout =
      !from || template.layout.pattern === "auto"
        ? { ...template.layout, ...gridFor(ids.length) }
        : template.layout;
    const draft: CollageDraft = { ...template, range: "all", ids, layout };
    history.replace(draft, editing.current);
    editing.current = from?.id;
    const ok = publish(draft, true);
    if (ok) {
      setOpen(true);
      setRepair(undefined);
    }
    return ok;
  }
  function duplicate() {
    if (!finish(true)) return false;
    const original = book.current.entries.find((item) => item.id === editing.current);
    if (!original) return false;
    const copy = {
      ...original,
      id: crypto.randomUUID(),
      name: nextDraftName(book.current.entries, original.name),
    };
    update({ ...book.current, entries: [copy, ...book.current.entries] });
    return edit(copy);
  }
  function erase() {
    const entry = pendingDelete;
    if (!entry) return false;
    const old = book.current.entries;
    const at = old.findIndex((item) => item.id === entry.id);
    const entries = old.filter((item) => item.id !== entry.id);
    setPendingDelete(undefined);
    setIncluded((ids) => ids.filter((id) => id !== entry.id));
    setRemoved({ entry, at });
    setSkipResume(true);
    if (entry.id !== editing.current) {
      update({
        ...book.current,
        entries,
        current: book.current.current === entry.id ? undefined : book.current.current,
      });
      return false;
    }
    const next = [...entries.slice(at), ...entries.slice(0, at).reverse()].find(
      (item) => !readCollage(item, byPath).missing,
    );
    const draft = next ? readCollage(next, byPath).draft : initialComposition(sets);
    history.replace(draft, editing.current, next?.id);
    editing.current = next?.id;
    saved.current = draft;
    if (next) remember(draft, next.id);
    else onKeep?.(undefined);
    setMessage("");
    update({ entries, current: next?.id });
    return true;
  }
  function undoRemove() {
    if (!removed) return;
    const entries = [...book.current.entries];
    const entry = entries.some((item) => item.name === removed.entry.name)
      ? { ...removed.entry, name: nextDraftName(entries, removed.entry.name) }
      : removed.entry;
    entries.splice(removed.at, 0, entry);
    update({ ...book.current, entries });
    setRemoved(undefined);
  }
  function check(id: string) {
    setIncluded((selected) =>
      selected.includes(id) ? selected.filter((key) => key !== id) : [...selected, id],
    );
  }
  return {
    open,
    setOpen,
    history,
    previous,
    active,
    byPath,
    entries: library.entries,
    included,
    selected,
    setIncluded,
    check,
    save,
    finish,
    rename,
    naming,
    setNaming,
    edit,
    create,
    duplicate,
    erase,
    removed,
    undoRemove,
    pendingDelete,
    setPendingDelete,
    repair,
    setRepair,
    discard,
    setDiscard,
    message,
    changed: saved.current !== history.value,
  };
}
export type DraftController = ReturnType<typeof useDrafts>;
