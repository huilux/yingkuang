/** Best-effort cleanup of retired export records; never delay application startup. */
export function removeRetiredExportRecords(): void {
  try {
    const request = globalThis.indexedDB?.deleteDatabase("yingkuang-export-history-v1");
    if (request) request.onerror = event => event.preventDefault();
  } catch {
    // Storage may be unavailable. Retry on the next launch without blocking editing.
  }
}
