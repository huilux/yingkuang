import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isVisible } from "./canvas-camera";
import { isNonTextSource } from "./layer-graphics";
import { memoizeLayout } from "./layout-cache";
import { ensureFontsLoaded, fontMetricsRevision } from "./font-library";
import { prepareExportDocument } from "./browser-export-text";
import { processedCount, runExportBatch } from "./export-batch";
import type { ExportJob } from "./export-presets";
import type { ExportPreflight, ExportProgress, ExportSummary, PhotoAsset } from "./types";

type ActiveTask = {
  stopped: boolean;
  cancelRequested: boolean;
  runId?: string;
  checkingOffset?: number;
  latest?: Pick<ExportProgress, "succeeded" | "failed" | "skipped">;
  previous?: Pick<ExportSummary, "succeeded" | "failed" | "skipped"> & { name: string };
};

type TaskView = {
  checking: boolean;
  stopping: boolean;
  startedAt: number;
  progress: ExportProgress;
};

type Outcome =
  | { kind: "stopped" }
  | { kind: "rejected"; errors: string[]; changedSources?: string[] }
  | { kind: "finished"; summary: ExportSummary; retries: ExportJob[] };

// Only fresh photo batches need evaluation. Retries and sheet cells already
// hold their frozen text at the correct output size.
async function freezePhotos(jobs: ExportJob[], photos: PhotoAsset[], task: ActiveTask, report: (n: number) => void) {
  const fonts = new Set<string>();
  for (const { request } of jobs) for (const { document } of request.items) {
    for (const layer of document.layers) {
      if (!isNonTextSource(layer.source) && isVisible(layer, document.regions)) fonts.add(layer.fontFamily);
    }
  }
  await ensureFontsLoaded([...fonts]);
  const byPath = new Map(photos.map(photo => [photo.path, photo]));
  let start = performance.now(), lastProgress = start, completed = 0;
  // The dialog owns the immutable input plan. Never write evaluated layers
  // into it, even if a stopped job is immediately restarted.
  const frozen: ExportJob[] = [];
  for (const { name, request } of jobs) {
    const settings = { ...request.settings };
    if (settings.suffixMode === "template") settings.suffix = "";
    const items: typeof request.items = [];
    frozen.push({ name, request: { items, settings } });
    const prepare = memoizeLayout(
      (doc, photo) => prepareExportDocument(doc, photo, settings), fontMetricsRevision,
    );
    for (const item of request.items) {
      // Let the stop button receive input even during a long layout pass.
      if (performance.now() - start >= 12) {
        if (performance.now() - lastProgress >= 90) {
          report(completed);
          lastProgress = performance.now();
        }
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
      if (task.stopped) return;
      const photo = byPath.get(item.path);
      if (!photo) throw Error("无法找到预检照片，请重新选择导出范围");
      items.push({
        ...item,
        document: prepare(item.document, {
          ...photo, overrides: item.overrides, crop: item.crop,
        }),
      });
      completed++;
    }
  }
  return frozen;
}

// A small command and a large payload can arrive out of order. Wait for the
// reservation first. During that wait a stop is entirely local: no payload
// has been handed to the worker yet.
async function dispatch<T>(task: ActiveTask, command: "preflight_export" | "export_images", job: ExportJob) {
  if (task.stopped || task.cancelRequested) return;
  const runId = crypto.randomUUID();
  try {
    await invoke("begin_export_task", { runId });
    if (task.stopped) return;
    task.runId = runId;
    const { items, settings, assets } = job.request;
    if (items.length <= 64) return await invoke<T>(command, { runId, request: job.request });
    // Staging changes transport only. Native receives one logical request,
    // so same-name checks and output numbering never reset between slices.
    for (let offset = 0; offset < items.length; offset += 64) {
      await invoke("stage_export_items", {runId, offset, items: items.slice(offset, offset + 64)});
      if (task.stopped || task.cancelRequested) return;
    }
    return await invoke<T>(command, { runId, request: { settings, items: [], assets }, itemCount: items.length });
  } catch (error) {
    // A stop may reach the native reservation before the last upload does.
    // No worker started in that case. The entire slice is still unprocessed.
    if (task.stopped) return;
    // A serialization failure can leave a partial upload in the reservation.
    if (task.runId) await invoke("cancel_export", {runId}).catch(() => {});
    throw error;
  } finally {
    task.runId = undefined;
  }
}

export function useExportTask(enabled: boolean, notify: (text: string) => void) {
  const active = useRef<ActiveTask | null>(null);
  const [view, setView] = useState<TaskView>();

  useEffect(() => {
    if (!enabled) return;
    let dispose: (() => void) | undefined;
    let disposed = false;
    void listen<ExportProgress>("export-progress", ({ payload }) => {
      const task = active.current;
      if (disposed || !task || !payload.runId || task.runId !== payload.runId) return;
      task.latest = payload;
      if (task.stopped) return;
      if (payload.stage === "preflight" && task.checkingOffset !== undefined) {
        const completed = task.checkingOffset + payload.completed;
        setView(current => current?.checking ? {
          ...current,
          progress: { ...current.progress, fileName: "核对原片", current: completed, completed },
        } : current);
        return;
      }
      const previous = task?.previous;
      if (!previous || payload.stage === "preflight") return;
      const offset = processedCount(previous);
      setView(current => current && {
        ...current,
        progress: {
          ...payload,
          total: current.progress.total,
          current: offset + payload.current,
          completed: offset + payload.completed,
          succeeded: previous.succeeded + payload.succeeded,
          failed: previous.failed + payload.failed,
          skipped: previous.skipped + payload.skipped,
          fileName: previous.name ? previous.name + " · " + payload.fileName : payload.fileName,
        },
      });
    }).then(unlisten => {
      if (disposed) unlisten();
      else dispose = unlisten;
    }).catch(error => {
      if (!disposed) notify("导出进度监听失败：" + String(error));
    });
    return () => {
      disposed = true;
      dispose?.();
      const task = active.current;
      if (task) {
        task.stopped = true;
        if (task.runId) void invoke("cancel_export", { runId: task.runId }).catch(() => {});
      }
    };
  }, [enabled, notify]);

  async function cancel() {
    const task = active.current;
    if (!task || view?.stopping) return;
    task.cancelRequested = true;
    setView(current => current && { ...current, stopping: true });
    const { runId } = task;
    if (!runId) return;
    try {
      await invoke("cancel_export", { runId });
      if (active.current === task && task.runId === runId) {
        task.stopped = true;
        task.cancelRequested = false;
      }
    } catch (error) {
      // A late rejection must not re-enable or clear the next task's button.
      if (active.current !== task || task.runId !== runId) return;
      task.cancelRequested = false;
      setView(current => current && { ...current, stopping: false });
      notify("取消失败，请重试：" + String(error));
    }
  }

  async function run(jobs: ExportJob[], photos: PhotoAsset[] | undefined, onReady: () => void): Promise<Outcome> {
    if (active.current) throw Error("已有导出任务正在运行");
    const task: ActiveTask = { stopped: false, cancelRequested: false };
    active.current = task;
    const total = jobs.reduce((sum, job) => sum + job.request.items.length, 0);
    const progress: ExportProgress = {
      total, current: 1, completed: 0, succeeded: 0, failed: 0, skipped: 0,
      stage: "preflight", fileName: "准备导出",
    };
    const warnings: string[] = [];
    setView({ checking: true, stopping: false, startedAt: performance.now(), progress });
    try {
      const update = (fileName: string, completed: number) => setView(current => current?.checking
        ? { ...current, progress: { ...current.progress, fileName, current: completed, completed } }
        : current);
      if (photos) {
        if (total >= 64) await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (task.stopped) return { kind: "stopped" };
        const prepared = await freezePhotos(jobs, photos, task, n => update("准备排版", n));
        if (!prepared || task.stopped) return { kind: "stopped" };
        jobs = prepared;
      }
      task.checkingOffset = 0;
      update("核对原片", 0);
      for (const job of jobs) {
        const check = await dispatch<ExportPreflight>(task, "preflight_export", job);
        if (task.stopped) return { kind: "stopped" };
        if (!check) throw Error("没有收到预检结果");
        if (!check.ready) {
          const errors = check.errors.length ? check.errors : ["导出预检未通过"];
          return {
            kind: "rejected", changedSources: check.changedSources,
            errors: errors.map(error => job.name ? job.name + "：" + error : error),
          };
        }
        warnings.push(...check.warnings);
        task.checkingOffset += job.request.items.length;
      }
      task.checkingOffset = undefined;
      if (task.stopped) return { kind: "stopped" };
      onReady();
      setView({ checking: false, stopping: false, startedAt: performance.now(), progress });
      const result = await runExportBatch(jobs, {
        cancelled: () => task.stopped,
        warnings,
        onStart: (job, summary) => {
          const { succeeded, failed, skipped } = summary;
          task.previous = { succeeded, failed, skipped, name: job.name };
        },
        execute: async job => {
          const summary = await dispatch<ExportSummary>(task, "export_images", job);
          if (summary) return summary;
          if (!task.stopped) throw Error("没有收到导出结果");
          const latest = task.latest ?? { succeeded: 0, failed: 0, skipped: 0 };
          return {
            total: job.request.items.length, succeeded: latest.succeeded, failed: latest.failed,
            skipped: latest.skipped, cancelled: true,
            elapsedMs: 0, outputDirectory: job.request.settings.directory, failures: [], warnings: [],
          };
        },
      });
      return { kind: "finished", ...result };
    } catch (error) {
      if (task.stopped) return { kind: "stopped" };
      return { kind: "rejected", errors: ["预检失败：" + String(error)] };
    } finally {
      active.current = null;
      setView(undefined);
    }
  }

  return {
    busy: active, run, cancel, checking: !!view?.checking, running: !!view && !view.checking,
    cancelling: !!view?.stopping, progress: view?.progress, startedAt: view?.startedAt ?? 0,
  };
}
