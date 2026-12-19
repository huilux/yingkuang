// Recreate the editor with only what was durable when inspection was interrupted.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const { React, createRoot } = await t.testReact();
  const { createDefaultDocument } = await import("/src/editor-model.ts");
  const key = "yingkuang-session-v2", saved = localStorage.getItem(key);
  const existing = "existing.jpg", incoming = "incoming.jpg", pending = "pending.jpg";
  const doc = createDefaultDocument();
  doc.frame.blur = 30;
  localStorage.setItem(key, JSON.stringify({
    paths: [existing], activePath: existing, checkedPaths: [existing], documentsByPath: { [existing]: doc },
  }));
  const first = "first.jpg", slow = "slow.jpg", fast = "fast.jpg", last = "last.jpg", bad = "bad.jpg";
  let selection = [incoming, pending], release, releaseSlow, releaseLast, waiting = false;
  const files = new Map();
  const writtenDocuments = [];
  let disk = null, serial = 0, commits = 0, version = "before";
  const snapshot = () => {
    if (!disk) return JSON.parse(localStorage.getItem(key));
    const { current, patch } = JSON.parse(disk);
    return JSON.parse(files.get(patch ?? current));
  };
  const burst = Array.from({ length: 10 }, (_, i) => "burst-" + i + ".jpg");
  const gates = new Map();
  const gate = new Promise(resolve => { release = resolve; });
  const slowGate = new Promise(resolve => { releaseSlow = resolve; });
  const lastGate = new Promise(resolve => { releaseLast = resolve; });
  mockIPC(async (command, args) => {
    if (command === "read_session_index") return { marker: disk };
    if (command === "write_session_snapshot") {
      writtenDocuments.push(Object.keys(JSON.parse(args.content).documentsByPath ?? {}));
      const id = String(++serial).padStart(64, "0");
      files.set(id, args.content);
      return id;
    }
    if (command === "publish_session_index") {
      t.assert(args.expected === disk, "Concurrent writer overwrote a checkpoint");
      disk = args.marker;
      commits++;
    }
    if (command === "read_session_snapshot") return files.get(args.id);
    if (command === "release_session_snapshot") files.delete(args.id);
    if (command === "plugin:dialog|open") return selection;
    if (command === "load_editor_photo") return "/demo.jpg";
    if (command === "inspect_images_resilient") {
      if (args.paths.includes(bad)) return { items: [], failures: [{ path: bad, reason: "bad photo" }] };
      if (args.paths.includes(pending)) {
        waiting = true;
        await gate;
      }
      if (args.paths.includes(slow)) await slowGate;
      if (args.paths.includes(fast)) await new Promise(resolve => setTimeout(resolve, 110));
      if (args.paths.includes(last)) await lastGate;
      if (selection === burst && burst.includes(args.paths[0])) await new Promise(resolve => gates.set(args.paths[0], resolve));
      return {
        items: args.paths.map(path => ({
          id: path, path, fileName: path, width: 600, height: 400, megapixels: 0.24,
          thumbnailDataUrl: "/demo.jpg", metadata: {}, sourceRevision: path === incoming ? version : "untouched",
        })), failures: [],
      };
    }
  }, { shouldMockEvents: true });
  const host = document.createElement("div");
  document.body.append(host);
  const q = selector => host.querySelector(selector);
  const button = label => [...host.querySelectorAll("button")].find(b => b.textContent.trim() === label);
  const active = path => q(".project-title strong")?.textContent.includes(path);
  const slider = () => q('[aria-label="模糊程度"]');
  const edit = async value => {
    slider().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    t.change(slider(), value);
    await t.frame();
    slider().dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    await t.frame();
    t.assert(Number(slider().value) === value, "Frame edit was not applied");
  };
  const select = async (index, path) => {
    host.querySelectorAll(".photo-open-button")[index].click();
    await t.waitFor(() => active(path), "Did not select " + path);
  };
  let root;
  try {
    const { default: App } = await import(`/src/App.tsx?interrupted-import=${Date.now()}`);
    const mount = async () => {
      root = createRoot(host);
      root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
      await t.waitFor(() => q('[aria-label="项目管理"]:enabled') && q(".photo-row"), "Restore did not finish");
      q("#tab-frame").click();
      await t.waitFor(slider);
    };
    await mount();
    const browserBefore = localStorage.getItem(key);
    button("添加照片").click();
    await t.waitFor(() => waiting && active(incoming) && q(".import-progress"), "Incoming photo not editable");
    await t.waitFor(() => snapshot().paths.includes(incoming), "No initial checkpoint");
    const beforeEdit = writtenDocuments.length;
    await edit(45);
    await t.waitFor(() => writtenDocuments.length > beforeEdit, "Committed edit not handed to storage");
    t.assert(!writtenDocuments.at(-1).includes(existing), "Import edit rewrote the unchanged document");
    await select(0, existing);
    await edit(52);
    await t.waitFor(() => {
      const s = snapshot();
      return s?.documentsByPath?.[existing]?.frame.blur === 52 &&
        s.documentsByPath[incoming]?.frame.blur === 45;
    }, "Interrupted import would lose the incoming photo and the existing photo edit");
    t.assert(q(".import-progress") && q('[aria-label="导出照片"]').disabled, "Checkpoint ended the import");
    root.unmount();
    release();
    await t.frame();
    // Simulate the browser process retaining an older, unflushed marker.
    localStorage.setItem(key, browserBefore);
    await mount();
    t.assert(host.querySelectorAll(".photo-row").length === 2, "Restored a pending or duplicate original");
    t.assert(active(existing) && Number(slider().value) === 52, "Lost edits on the existing photo");
    await select(1, incoming);
    t.assert(Number(slider().value) === 45, "Lost edits on the new photo");

    // Checkpointing the first results must not make completion order permanent.
    selection = [first, bad, slow, fast, last];
    button("添加照片").click();
    await t.waitFor(() => snapshot().paths.includes(fast), "No periodic import checkpoint");
    t.assert(!snapshot().paths.includes(slow), "Unread paths were checkpointed");
    // The slow original was selected before the fast one. Selecting the same
    // batch after a restart should fill its gap and leave old photos in place.
    root.unmount();
    await t.frame();
    await mount();
    t.assert(q(".status-bar").textContent.includes("导入中断"), "Missing interrupted import notice");
    t.assert(q(".import-notice")?.textContent.includes("导入中断"),
      "The interrupted import has no reminder after the transient status expires");
    button("查看导入详情").click();
    await t.waitFor(() => q(".import-report"));
    t.assert(q(".import-report").textContent.includes("待补齐 3 张") &&
      q(".import-notice").textContent.includes("待补齐 3 张"), "Count lost an unreadable file");
    t.assert(q(".import-report").textContent.includes("重新选择") && !q(".import-report").textContent.includes("主动停止"),
      "An interrupted import was reported as an intentional stop");
    q('[aria-label="关闭导入详情"]').click();
    await t.frame();
    await edit(48);
    await t.waitFor(() => snapshot().documentsByPath[first]?.frame.blur === 48);
    root.unmount();
    await mount();
    t.assert(q(".import-notice")?.textContent.includes("导入中断"), "Second restart forgot the unfinished batch");
    button("添加照片").click();
    await t.waitFor(() => q(".import-progress"), "Could not resume the selected batch");
    releaseSlow();
    await t.waitFor(() => snapshot().paths.includes(slow), "Late photo missing in checkpoint", 1200);
    const ordered = [existing, incoming, first, slow, fast];
    t.assert(snapshot().paths.join() === ordered.join(), "Checkpoint used completion order");
    releaseLast();
    await t.waitFor(() => !q(".import-progress") && snapshot().paths.includes(last));
    t.assert(snapshot().paths.join() === [...ordered, last].join(), "Final session lost input order");
    // Keep the last decoder blocked. Progress must be recorded while the input
    // stream is live without writing an entire recovery file per thumbnail.
    selection = burst;
    button("添加照片").click();
    await t.waitFor(() => gates.has(burst[0]));
    const start = commits;
    for (const [i, name] of burst.slice(0, -1).entries()) {
      await t.waitFor(() => gates.has(name));
      gates.get(name)();
      await t.waitFor(() => q(".import-progress progress")?.value === i + 1);
    }
    await t.waitFor(() => snapshot().paths.includes(burst.at(-2)), "No checkpoint while importing");
    t.assert(commits - start < burst.length - 1, "Full snapshot written for every import result");
    t.assert(!snapshot().paths.includes(burst.at(-1)), "Checkpoint included uninspected photo");
    button("停止后续导入").click();
    gates.get(burst.at(-1))();
    await t.waitFor(() => !q(".import-progress"));
    const checkpoints = commits - start;
    root.unmount();
    selection = [];
    version = "other-photo";
    await mount();
    const locate = q('[aria-label="重新定位 incoming.jpg"]');
    t.assert(locate && q(".missing-photos").textContent.includes("原图已变化"),
      "A different original with the same path and size silently inherited the old edits");
    t.assert(snapshot().documentsByPath[incoming].frame.blur === 45, "Unconfirmed edits were discarded");
    q(".missing-photos").open = true;
    selection = incoming;
    locate.click();
    await t.waitFor(() => button("使用此照片恢复"));
    button("使用此照片恢复").click();
    await t.waitFor(() => active(incoming) && Number(slider().value) === 45);
    return { existing: 52, incoming: 45, pendingExcluded: true, orderPreserved: true, checkpoints, versionChecked: true };
  } finally {
    release();
    releaseSlow();
    releaseLast();
    for (const resolve of gates.values()) resolve();
    root?.unmount();
    host.remove();
    clearMocks();
    saved === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved);
  }
})();
