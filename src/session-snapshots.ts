import { parseSession } from "./session-storage.ts";

const format = "yingkuang-session-snapshot-v1";
type WorkspacePosition = { activePath: string; activeCollage?: string };
type Pointer = {
  format: typeof format;
  current: string;
  previous?: string;
  paths: null;
  position?: WorkspacePosition;
  previousPosition?: WorkspacePosition;
};
type Call = <T>(command: string, args: Record<string, unknown>) => Promise<T>;

function isId(id: unknown): id is string {
  return typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
}

function pointer(source: string | null): Pointer | undefined {
  if (!source?.startsWith(`{"format":"${format}"`)) return;
  const value = JSON.parse(source);
  if (!isId(value.current) || (value.previous !== undefined && !isId(value.previous))) {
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
 * Ordinary sessions keep the v2 localStorage path. On overflow, publish only
 * the IDs of verified, immutable native snapshots. paths:null intentionally
 * prevents old releases from interpreting the pointer as an empty project.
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
  let restoredWithPosition: string | undefined;
  let paused = false;
  let sequence = 0;
  let pending: Promise<void> | undefined;
  const conflict = "另一个窗口已更新本机工作记录。请另存项目，避免覆盖其他修改。";

  async function readNative(id: string, position?: WorkspacePosition) {
    const source = await call<string>("read_session_snapshot", { id });
    if (typeof source !== "string") throw new Error("无法读取本机恢复文件");
    const saved = parseSession(source);
    if (!position) return source;
    if (saved.paths.includes(position.activePath)) saved.activePath = position.activePath;
    if (position.activeCollage === undefined || saved.collages?.some(sheet => sheet.id === position.activeCollage)) {
      saved.activeCollage = position.activeCollage;
    }
    return JSON.stringify(saved);
  }

  async function read() {
    restoredWithPosition = undefined;
    original = storage.getItem(key);
    index = pointer(original);
    if (!index) return original;
    try {
      const source = await readNative(index.current, index.position);
      if (index.position) restoredWithPosition = source;
      return source;
    } catch (error) {
      if (!index.previous) throw error;
      const source = await readNative(index.previous, index.previousPosition);
      paused = true;
      return source;
    }
  }

  async function release(id?: string) {
    if (!id || id === index?.current || id === index?.previous) return;
    // Cleanup is best-effort, after publishing. Never invalidate a recovery
    // point on a failed write, interrupted migration, or failed marker update.
    await call("release_session_snapshot", { id }).catch(() => {});
  }

  // Recovery backups must remain usable if the rolling snapshot files are
  // pruned later. The original index is kept alongside readable file contents.
  async function backupSnapshots(marker: string | null) {
    let ref: Pointer | undefined;
    try { ref = pointer(marker); } catch { return; } // Preserve malformed markers verbatim.
    if (!ref) return;
    const entries: Record<string, { content: string } | { error: string }> = {};
    for (const id of new Set([ref.current, ref.previous])) {
      if (!id) continue;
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

  function save(source: string, recover = false): Promise<void> | undefined {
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
    // Startup re-encodes the just-restored workspace. The view is already
    // durable in the marker. Writing it into a new body would evict an edit.
    const unchanged = !pending && !recover && restoredWithPosition === source;
    restoredWithPosition = undefined;
    if (unchanged) return;
    const version = ++sequence;
    if (!pending && (!index || source.length < 512 * 1024)) {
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
      // Avoid another complete validation pass for same-version, synchronous
      // small saves. The large-store boundary is validated in both runtimes.
      parseSession(source);
      const current = await call<string>("write_session_snapshot", { content: source });
      if (!isId(current)) throw new Error("本机存储配额不足，无法创建大批次恢复文件");
      if (previousMarker !== storage.getItem(key)) throw new Error(conflict);
      if (version !== sequence) {
        await release(current);
        return;
      }
      const last = index;
      const keepPrevious = paused || last?.current === current;
      let previous = keepPrevious ? last?.previous : last?.current;
      const previousPosition = keepPrevious ? last?.previousPosition : last?.position;
      if (!last && previousMarker && !recover) {
        // The first migration also preserves the last inline recovery point.
        const inline = parseSession(previousMarker);
        if (inline.paths.length) {
          const backup = await call<string>("write_session_snapshot", { content: previousMarker });
          if (!isId(backup)) throw new Error("旧版工作记录迁移失败，原始记录已保留");
          previous = backup;
        }
        if (previousMarker !== storage.getItem(key)) throw new Error(conflict);
      }
      const next: Pointer = { format, current, previous, paths: null, previousPosition };
      let marker = JSON.stringify(next);
      try {
        storage.setItem(key, marker);
      } catch (error) {
        if (!previousPosition || (error as Error)?.name !== "QuotaExceededError") throw error;
        // Keeping both documents takes priority over a fallback view hint.
        delete next.previousPosition;
        marker = JSON.stringify(next);
        storage.setItem(key, marker);
      }
      index = next;
      original = marker;
      paused = false;
      await release(last?.previous);
    };
    return track(task());
  }

  // Keep both recoverable generations intact when only the view changes.
  function savePosition(position: WorkspacePosition): boolean {
    if (paused || pending || !index) return false;
    if (storage.getItem(key) !== original) throw new Error(conflict);
    restoredWithPosition = undefined;
    const next = { ...index, position };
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
