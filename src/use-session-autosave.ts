import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DraftLibrary } from "./collage/library";
import { createWorkspaceDigest } from "./project-files";
import { sessionWriteError, type createSessionStore } from "./session-snapshots";
import type { ProjectInfo, SessionSnapshot } from "./session-storage";
import { encodeWorkspaceBody } from "./workspace-snapshot";

type Autosave = {
  enabled: boolean;
  importing: boolean;
  interrupted: boolean;
  editing: RefObject<unknown>;
  historyRevision: number;
  photoCount: number;
  activePath: string;
  library: DraftLibrary;
  revision: symbol;
  projectInfo?: ProjectInfo;
  restored: RefObject<SessionSnapshot>;
  store: ReturnType<typeof createSessionStore>;
  capture: () => SessionSnapshot;
  onDirty: (dirty: boolean) => void;
  onError: (message: string) => void;
};

type Revision = { revision: symbol; info?: ProjectInfo };
type CachedBody = { snapshot: SessionSnapshot; encode: ReturnType<typeof encodeWorkspaceBody> };

// The caller owns the editable workspace. This hook owns scheduling, the last
// published body and which revision may update the save/dirty indicators.
export function useSessionAutosave({
  enabled, importing, interrupted, editing, historyRevision, photoCount, activePath, library, revision,
  projectInfo, restored, store, capture, onDirty, onError,
}: Autosave) {
  const [digest] = useState(createWorkspaceDigest);
  const [saving, setSaving] = useState(false);
  const error = useRef("");
  const digestTarget = useRef<Revision | null>(null);
  const digestTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cache = useRef<CachedBody | null>(null);
  const previous = useRef({ photoCount, importing, interrupted, historyRevision, entries: library.entries });
  const generation = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const deadline = useRef(0);

  function flush() {
    clearTimeout(timer.current);
    timer.current = undefined;
    const persist = pending.current;
    pending.current = null;
    persist?.();
  }

  function schedule(delay: number, keepDeadline: boolean) {
    setSaving(true);
    const due = performance.now() + delay;
    // Import results replace the pending snapshot, never push back an older
    // checkpoint or an edit that is already due.
    if (keepDeadline && timer.current !== undefined && deadline.current <= due) return;
    clearTimeout(timer.current);
    deadline.current = due;
    timer.current = setTimeout(flush, delay);
  }

  function checkDirty(snapshot: SessionSnapshot) {
    const target = { revision, info: projectInfo };
    digestTarget.current = target;
    clearTimeout(digestTimer.current);
    if (importing || !projectInfo?.savedDigest) {
      onDirty(snapshot.paths.length > 0 || !!snapshot.collages?.length);
      return;
    }
    digestTimer.current = setTimeout(() => {
      if (digestTarget.current !== target) return;
      void digest(snapshot).then(value => {
        if (digestTarget.current === target) onDirty(value !== projectInfo.savedDigest);
      }).catch(() => {
        if (digestTarget.current === target) onDirty(true);
      });
    }, 300);
  }

  useLayoutEffect(() => {
    if (!enabled) return;
    const prior = previous.current;
    previous.current = { photoCount, importing, interrupted, historyRevision, entries: library.entries };
    const navigationOnly = !importing && !prior.importing && interrupted === prior.interrupted &&
      digestTarget.current?.revision === revision && digestTarget.current.info === projectInfo;
    const epoch = ++generation.current;
    pending.current = () => {
      const cached = navigationOnly && cache.current?.snapshot === restored.current ? cache.current : null;
      cache.current = null;
      function settled(message = "") {
        if (generation.current !== epoch) return;
        error.current = message;
        setSaving(false);
        onError(message);
      }
      try {
        const snapshot = cached
          ? { ...cached.snapshot, activePath, activeCollage: library.current }
          : capture();
        if (!navigationOnly) checkDirty(snapshot);
        const encode = cached?.encode ?? (!importing && photoCount >= 250 ? encodeWorkspaceBody(snapshot) : undefined);
        const positioned = cached && store.savePosition({ activePath, activeCollage: snapshot.activeCollage });
        const write = positioned ? store.pending : store.save(
          importing ? snapshot : encode ? encode(snapshot) : JSON.stringify(snapshot),
        );
        // Missing originals retain their edits. During an append, an interim
        // set of paths must never become the ordering baseline for late photos.
        if (!importing) restored.current = snapshot;
        const remember = () => {
          if (encode && generation.current === epoch) cache.current = { snapshot, encode };
          settled();
        };
        if (!write) return remember();
        setSaving(true);
        void write.then(remember, cause => settled(sessionWriteError(cause)));
      } catch (cause) {
        settled(sessionWriteError(cause));
      }
    };

    const progressOnly = importing && prior.historyRevision === historyRevision &&
      (!prior.importing || photoCount > prior.photoCount);
    if (prior.entries !== library.entries) flush();
    else if (editing.current) schedule(400, progressOnly);
    else if (progressOnly) {
      // Coalesce decodes for 250 ms on small shoots. Scale up to one second
      // for larger documents, but never postpone a committed user edit.
      schedule(Math.max(250, Math.min(1000, photoCount)), true);
    } else if (photoCount >= 250 && !prior.importing) {
      schedule(navigationOnly ? 250 : 120, false);
    } else flush();
  }, [enabled, importing, interrupted, photoCount, activePath, revision, projectInfo, library.current, library.entries]);

  useEffect(() => () => {
    flush();
    clearTimeout(digestTimer.current);
    digestTarget.current = null;
    generation.current++;
  }, []);

  function markSaved(info: ProjectInfo) {
    digestTarget.current = { revision, info };
  }

  return { flush, saving, error, markSaved };
}
