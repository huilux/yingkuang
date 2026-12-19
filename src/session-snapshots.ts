import { parseSession, type SessionSnapshot } from "./session-storage.ts";
import { applyImportPatch, importPatch, type ImportBase } from "./import-checkpoint.ts";

const format = "yingkuang-session-snapshot-v1";
type WorkspacePosition = { activePath: string; activeCollage?: string };
type Pointer = {
  format: typeof format;
  current: string;
  previous?: string;
  patch?: string;
  priorPatch?: string;
  previousPatch?: string;
  paths: null;
  position?: WorkspacePosition;
  previousPosition?: WorkspacePosition;
};
type Call = <T>(command: string, args: Record<string, unknown>) => Promise<T>;
type FileIndex = { marker: string | null };
const indexLimit = 512 * 1024;

function fitsIndex(value: Pointer) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength <= indexLimit;
}

function isId(id: unknown): id is string {
  return typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
}

function referencedIds(ref?: Pointer) {
  if (!ref) return [];
  return [ref.current, ref.patch, ref.priorPatch, ref.previous, ref.previousPatch].filter(isId);
}

function pointer(source: string | null): Pointer | undefined {
  if (!source?.startsWith(`{"format":"${format}"`)) return;
  const value = JSON.parse(source);
  if (!isId(value.current) ||
      [value.previous, value.patch, value.priorPatch, value.previousPatch].some(id => id !== undefined && !isId(id))) {
    throw new Error("本机恢复记录索引损坏");
  }
  // Navigation is optional. Keep both verified IDs accessible for recovery
  // and leave the original serialized marker intact for backup/conflict checks.
  for (const field of ["position", "previousPosition"]) {
    const position = value[field];
    if (typeof position?.activePath !== "string" ||
        (position.activeCollage !== undefined && typeof position.activeCollage !== "string")) {
      delete value[field];
    }
  }
  return value;
}

/**
 * The desktop owns a durable current/previous index. Web storage remains a
 * compatibility mirror and a migration source for existing v2 sessions. A
 * client without an index can still use the inline and quota fallback paths.
 * paths:null prevents old releases from reading a pointer as an empty project.
 */
export function createSessionStore(
  key: string,
  call: Call,
  storage: Pick<Storage, "getItem" | "setItem"> = {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  },
) {
  let index: Pointer | undefined;
  let original: string | null = null;
  let fileIndex: FileIndex | undefined;
  let base: ImportBase | undefined;
  let unreadableIndex = false;
  let restoredWithPosition: string | undefined;
  let paused = false;
  let sequence = 0;
  let pending: Promise<void> | undefined;
  const conflict = "另一个窗口已更新本机工作记录。请另存项目，避免覆盖其他修改。";

  async function readNative(id: string, position?: WorkspacePosition, patch?: string) {
    let source = await call<string>("read_session_snapshot", { id });
    if (typeof source !== "string") throw new Error("无法读取本机恢复文件");
    if (patch) {
      source = applyImportPatch(id, source, await call<string>("read_session_snapshot", { id: patch }));
    }
    const saved = parseSession(source);
    if (!position) return source;
    if (saved.paths.includes(position.activePath)) saved.activePath = position.activePath;
    if (position.activeCollage === undefined || saved.collages?.some(sheet => sheet.id === position.activeCollage)) {
      saved.activeCollage = position.activeCollage;
    }
    return JSON.stringify(saved);
  }

  async function read() {
    base = undefined;
    restoredWithPosition = undefined;
    unreadableIndex = true;
    original = storage.getItem(key);
    fileIndex = await call<FileIndex | undefined>("read_session_index", {});
    if (fileIndex !== undefined && (!fileIndex ||
        (fileIndex.marker !== null && typeof fileIndex.marker !== "string"))) {
      throw new Error("无法读取本机恢复索引");
    }
    unreadableIndex = false;
    paused = false;
    index = pointer(fileIndex?.marker ?? original);
    if (fileIndex?.marker != null && !index) throw Error("本机恢复索引已损坏");
    if (!index) return original;
    try {
      const source = await readNative(index.current, index.position, index.patch);
      if (index.position) restoredWithPosition = source;
      return source;
    } catch (error) {
      // Retain an independent full generation as well as the last patch.
      // Corrupting the shared base must not destroy both recovery choices.
      paused = true;
      if (index.patch) {
        if (index.priorPatch) {
          try { return await readNative(index.current, undefined, index.priorPatch); }
          catch { /* Try the intact base next. */ }
        }
        try { return await readNative(index.current); }
        catch { /* Try the independent generation below. */ }
      }
      if (!index.previous) throw error;
      if (index.previousPatch) {
        try { return await readNative(index.previous, index.previousPosition, index.previousPatch); }
        catch { /* The previous base can still be valid on its own. */ }
      }
      return readNative(index.previous, index.previousPosition);
    }
  }

  async function release(id?: string) {
    if (!id || referencedIds(index).includes(id)) return;
    // Cleanup is best-effort, after publishing. Never invalidate a recovery
    // point on a failed write, interrupted migration, or failed marker update.
    await call("release_session_snapshot", { id }).catch(() => {});
  }

  // Recovery backups must remain usable if the rolling snapshot files are
  // pruned later. The original index is kept alongside readable file contents.
  async function backupSnapshots(marker: string | null) {
    // Each index can still point to readable bodies if its peer was damaged.
    // The recovery dialog also retains the original marker strings verbatim.
    const ids = new Set<string>();
    for (const source of [fileIndex?.marker, marker]) {
      if (!source) continue;
      try {
        const ref = JSON.parse(source);
        if (ref?.format === format) for (const id of referencedIds(ref)) ids.add(id);
      } catch { /* Keep looking in the other copy. */ }
    }
    if (!ids.size) return;
    const entries: Record<string, { content: string } | { error: string }> = {};
    for (const id of ids) {
      try { entries[id] = { content: await readNative(id) }; }
      catch (error) { entries[id] = { error: String(error) }; }
    }
    return entries;
  }

  function track(result: Promise<void>) {
    pending = result;
    const clear = () => {
      if (pending === result) pending = undefined;
    };
    void result.then(clear, clear);
    return result;
  }

  async function publish(next: Pointer, previousMarker: string | null) {
    const marker = JSON.stringify(next);
    if (fileIndex) {
      await call("publish_session_index", { expected: fileIndex.marker, marker });
      fileIndex.marker = marker;
      if (storage.getItem(key) !== previousMarker) throw new Error(conflict);
    }
    try {
      storage.setItem(key, marker);
      original = marker;
    } catch (error) {
      // A full compatibility store cannot invalidate a committed disk index.
      if (!fileIndex || (error as Error)?.name !== "QuotaExceededError") throw error;
    }
    index = next;
    paused = false;
  }

  function save(input: string | SessionSnapshot, recover = false): Promise<void> | undefined {
    if (unreadableIndex) throw new Error("本机恢复索引不可读，请检查存储权限后重新打开应用");
    if (paused && !recover)
      throw new Error("最新工作记录损坏，已载入上一份。请先保存项目，再备份并恢复工作记录。");
    const stored = storage.getItem(key);
    if (original !== stored) {
      if (!recover || pending) throw new Error(conflict);
      // The recovery dialog verified this exact record against its backup.
      // Do not garbage-collect files that belong to the previous writer.
      original = stored;
      index = undefined;
    }
    const importing = typeof input !== "string" && input.importProgress ? input : undefined;
    const parent = importing && !pending && fileIndex && !recover && base?.id === index?.current ? base : undefined;
    const patchSource = parent && importing ? importPatch(parent, importing) : undefined;
    const source = patchSource ?? (typeof input === "string" ? input : JSON.stringify(input));
    // Startup re-encodes the just-restored workspace. The view is already
    // durable in the marker. Writing it into a new body would evict an edit.
    const unchanged = !pending && !recover && restoredWithPosition === source;
    restoredWithPosition = undefined;
    if (unchanged) return;
    const version = ++sequence;
    if (!fileIndex && !pending && (!index || source.length < 512 * 1024)) {
      try {
        storage.setItem(key, source);
        const last = index;
        original = source;
        index = undefined;
        paused = false;
        // A quick undo can re-publish exactly the same content hash. Serialize
        // native cleanup with the next write so it cannot delete a new save.
        if (last && !recover)
          return track(Promise.all([release(last.current), release(last.previous)]).then(() => {}));
        return;
      } catch (error) {
        if ((error as Error)?.name !== "QuotaExceededError") throw error;
      }
    }
    const before = pending;
    const task = async () => {
      if (before) await before.catch(() => {});
      if (version !== sequence) return;
      const previousMarker = original;
      if (previousMarker !== storage.getItem(key)) throw new Error(conflict);
      // Validate the whole document before handing it to the native writer.
      parseSession(source);
      const written = await call<string>("write_session_snapshot", { content: source });
      if (!isId(written)) throw new Error("本机存储配额不足，无法创建恢复文件");
      const current = patchSource && parent ? parent.id : written;
      const patch = patchSource ? written : undefined;
      let backup: string | undefined;
      try {
        if (previousMarker !== storage.getItem(key)) throw new Error(conflict);
        if (!fileIndex && version !== sequence) {
          await release(written);
          return;
        }
        const last = index;
        const keepPrevious = paused || last?.current === current;
        const priorPatch = patch && (last?.patch === patch ? last?.priorPatch : last?.patch);
        let previous = keepPrevious ? last?.previous : last?.current;
        const previousPatch = keepPrevious ? last?.previousPatch : last?.patch;
        const previousPosition = keepPrevious ? last?.previousPosition : last?.position;
        if (!last && previousMarker && !recover) {
          // Preserve the last inline recovery point on migration.
          const inline = parseSession(previousMarker);
          if (inline.paths.length && previousMarker !== source) {
            backup = await call<string>("write_session_snapshot", { content: previousMarker });
            if (!isId(backup)) throw new Error("旧版工作记录迁移失败，原始记录已保留");
            if (backup !== current) previous = backup;
          }
          if (previousMarker !== storage.getItem(key)) throw new Error(conflict);
        }
        const next: Pointer = { format, current, previous, patch, priorPatch, previousPatch, paths: null, previousPosition };
        if (fileIndex && !fitsIndex(next)) delete next.previousPosition;
        try {
          await publish(next, previousMarker);
        } catch (error) {
          if (fileIndex || !previousPosition || (error as Error)?.name !== "QuotaExceededError") throw error;
          // Keeping both documents takes priority over a fallback view hint.
          delete next.previousPosition;
          await publish(next, previousMarker);
        }
        if (!patch) {
          base = importing ? { id: current, documents: importing.documentsByPath, bytes: new TextEncoder().encode(source).length } : undefined;
        }
        await Promise.all([...new Set(referencedIds(last))].map(release));
      } catch (error) {
        // The native store checks the live disk index under its publication
        // lock. A competing writer's committed versions cannot be collected.
        if (fileIndex) await Promise.all([release(written), release(backup)]);
        throw error;
      }
    };
    return track(task());
  }

  // Keep both recoverable generations intact when only the view changes.
  function savePosition(position: WorkspacePosition): boolean {
    if (paused || pending || !index) return false;
    if (storage.getItem(key) !== original) throw new Error(conflict);
    restoredWithPosition = undefined;
    const next = { ...index, position };
    if (fileIndex) {
      if (!fitsIndex(next)) delete next.previousPosition;
      if (!fitsIndex(next)) return false;
      track(publish(next, original));
      return true;
    }
    const marker = JSON.stringify(next);
    try {
      storage.setItem(key, marker);
    } catch (error) {
      // A long path can exceed the remaining inline quota. The caller can
      // still publish the position as part of a full native snapshot.
      if ((error as Error)?.name === "QuotaExceededError") return false;
      throw error;
    }
    index = next;
    original = marker;
    return true;
  }

  return {
    read,
    save,
    savePosition,
    backupSnapshots,
    get diskMarker() {
      return fileIndex?.marker;
    },
    get pending() {
      return pending;
    },
  };
}

export function sessionWriteError(error: unknown) {
  return error instanceof Error && error.name === "QuotaExceededError"
    ? "本机存储配额不足，恢复记录未更新。请保存项目到文件。"
    : `自动保存失败，原有记录仍保留。${String(error)}`;
}
