import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { officialTemplateConfig } from "./official-templates";
import {
  unpackSourceTemplates,
  type SourceState,
  type SourcesSnapshot,
  type SourceTestResult,
  type TemplateSourceConfig,
} from "./template-sources";
import type { TemplateRecord } from "./types";

export type TemplateSourcesController = ReturnType<typeof useTemplateSources>;

export function useTemplateSources() {
  const native = "__TAURI_INTERNALS__" in window;
  const alive = useRef(true);
  const [ready, setReady] = useState(!native);
  const [officialBaseUrl, setOfficialBaseUrl] = useState(officialTemplateConfig.baseUrl);
  const [officialMirrorUrl, setOfficialMirrorUrl] = useState<string | null>(null);
  const [sources, setSources] = useState<SourceState[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const applySnapshot = useCallback((snapshot: SourcesSnapshot | undefined) => {
    if (!snapshot || !alive.current) return;
    setReady(true);
    setOfficialBaseUrl(snapshot.officialBaseUrl || officialTemplateConfig.baseUrl);
    setOfficialMirrorUrl(snapshot.officialMirrorUrl ?? null);
    setSources(Array.isArray(snapshot.sources) ? snapshot.sources : []);
  }, []);

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    if (native) {
      void invoke<SourcesSnapshot>("list_template_sources")
        .then((snapshot) => {
          if (cancelled) return;
          if (snapshot) applySnapshot(snapshot);
          else setReady(true);
        })
        .catch((cause) => {
          // Do not replace a stored external default with a fallback on a failed read.
          if (!cancelled) setError(String(cause));
        });
    }
    return () => {
      cancelled = true;
      alive.current = false;
    };
  }, [native, applySnapshot]);

  const syncedTemplates = useMemo<TemplateRecord[]>(() => {
    const out: TemplateRecord[] = [];
    for (const state of sources) {
      if (!state.config.enabled) continue;
      out.push(...unpackSourceTemplates(state));
    }
    return out;
  }, [sources]);

  async function runTask<T>(id: string, work: () => Promise<T>): Promise<T | undefined> {
    if (!native) return undefined;
    setBusyId(id);
    setError("");
    setMessage("");
    try {
      return await work();
    } catch (cause) {
      if (alive.current) setError(String(cause));
      return undefined;
    } finally {
      if (alive.current) setBusyId(null);
    }
  }

  async function setOfficialMirror(url: string | null) {
    const cleaned = url?.trim() ? url.trim() : null;
    const snap = await runTask("official-mirror", () =>
      invoke<SourcesSnapshot>("set_official_mirror", { url: cleaned }),
    );
    if (snap) {
      applySnapshot(snap);
      if (alive.current) {
        setMessage(cleaned ? "已保存官方源镜像地址（仍使用官方公钥验签）" : "已恢复默认官方源地址");
      }
      return true;
    }
    return false;
  }

  async function saveSource(config: TemplateSourceConfig, autoSync = false) {
    const snap = await runTask(`save:${config.id}`, () =>
      invoke<SourcesSnapshot>("save_template_source", { config }),
    );
    if (!snap) return false;
    applySnapshot(snap);
    if (autoSync && config.enabled) {
      await syncSource(config.id);
    } else if (alive.current) {
      setMessage(`已保存模板源“${config.name}”`);
    }
    return true;
  }

  async function toggleSource(id: string, enabled: boolean) {
    const existing = sources.find((item) => item.config.id === id);
    if (!existing) return false;
    const snap = await runTask(`toggle:${id}`, () =>
      invoke<SourcesSnapshot>("save_template_source", { config: { ...existing.config, enabled } }),
    );
    if (snap) {
      applySnapshot(snap);
      if (alive.current) {
        setMessage(enabled ? `已启用模板源“${existing.config.name}”` : `已停用模板源“${existing.config.name}”`);
      }
      return true;
    }
    return false;
  }

  async function removeSource(id: string) {
    const existing = sources.find((item) => item.config.id === id);
    const snap = await runTask(`remove:${id}`, () =>
      invoke<SourcesSnapshot>("remove_template_source", { id }),
    );
    if (snap) {
      applySnapshot(snap);
      if (alive.current) {
        setMessage(`已移除模板源${existing ? `“${existing.config.name}”` : ""}`);
      }
      return true;
    }
    return false;
  }

  async function syncSource(id: string) {
    const updated = await runTask(`sync:${id}`, () =>
      invoke<SourceState>("sync_template_source", { id }),
    );
    if (updated && alive.current) {
      setSources((current) => current.map((item) => (item.config.id === id ? updated : item)));
      const count = updated.current?.templateCount ?? 0;
      const version = updated.current?.feedVersion ?? "";
      setMessage(`已同步“${updated.config.name}”：${count} 个模板${version ? `（${version}）` : ""}`);
      return true;
    }
    return false;
  }

  async function syncAllSources() {
    if (!native) return;
    const enabled = sources.filter((item) => item.config.enabled);
    if (!enabled.length) {
      setMessage("没有已启用的自定义模板源");
      return;
    }
    setBusyId("sync-all");
    setError("");
    setMessage("");
    let ok = 0;
    const failures: string[] = [];
    for (const item of enabled) {
      try {
        const updated = await invoke<SourceState>("sync_template_source", { id: item.config.id });
        if (!alive.current) return;
        setSources((current) => current.map((row) => (row.config.id === item.config.id ? updated : row)));
        ok++;
      } catch (cause) {
        failures.push(`${item.config.name}：${String(cause)}`);
      }
    }
    if (!alive.current) return;
    setBusyId(null);
    if (failures.length) {
      setError(`部分模板源同步失败（成功 ${ok}/${enabled.length}）：\n${failures.join("\n")}`);
    } else {
      setMessage(`已同步全部 ${ok} 个自定义模板源`);
    }
  }

  async function rollbackSource(id: string) {
    const updated = await runTask(`rollback:${id}`, () =>
      invoke<SourceState>("rollback_template_source", { id }),
    );
    if (updated && alive.current) {
      setSources((current) => current.map((item) => (item.config.id === id ? updated : item)));
      setMessage(`已将“${updated.config.name}”恢复至上一版（${updated.current?.feedVersion ?? ""}）`);
      return true;
    }
    return false;
  }

  async function testSource(config: TemplateSourceConfig): Promise<SourceTestResult | undefined> {
    return runTask("test", () => invoke<SourceTestResult>("test_template_source", { config }));
  }

  function clearFeedback() {
    setMessage("");
    setError("");
  }

  return {
    native,
    ready,
    busyId,
    officialBaseUrl,
    officialMirrorUrl,
    sources,
    syncedTemplates,
    message,
    error,
    setOfficialMirror,
    saveSource,
    toggleSource,
    removeSource,
    syncSource,
    syncAllSources,
    rollbackSource,
    testSource,
    clearFeedback,
  };
}
