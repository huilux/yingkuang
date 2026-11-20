// Recover moved originals through the UI, preserving edits across export and restart.
(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const moduleUrl = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(moduleUrl('react'));
  const { default: { createRoot } } = await import(moduleUrl('react-dom_client'));
  const { createDefaultDocument } = await import('/src/editor-model.ts');
  const key = 'yingkuang-session-v2', previous = localStorage.getItem(key);
  const old = '/old/checked.jpg', unchecked = '/old/unchecked.jpg', moved = '/new/portrait.jpg', second = '/new/unchecked.jpg', existing = '/photos/existing.jpg';
  const returned = '/photos/renamed-copy.jpg', fresh = '/photos/fresh.jpg';
  const document = createDefaultDocument(); document.frame.paddingX = 17;
  localStorage.setItem(key, JSON.stringify({ paths: [returned, existing, old, unchecked], activePath: existing, checkedPaths: [old],
    documentsByPath: { [returned]: document, [old]: document, [unchecked]: document }, fileNamesByPath: { [returned]: 'Original Title.jpg' },
    overridesByPath: { [returned]: { camera: 'Original Camera' }, [old]: { camera: 'Recovered Camera' }, [unchecked]: { camera: '' } },
    templateIdsByPath: { [returned]: 'solid-white', [old]: 'wide-float' }, dimensionsByPath: { [old]: { width: 6000, height: 4000 } },
    cropsByPath: { [returned]: { x: .12, y: .2, width: .7, height: .65, rotation: -90 }, [old]: { x: .1, y: .2, width: .5, height: .5, rotation: -103.7 } },
    exportSettings: { directory: '/output', range: 'current' } }));
  let selection = null;
  const unavailable = new Set([old, unchecked, returned, '/broken.jpg']);
  const inspections = [], exports = [];
  mockIPC((command, args) => {
    if (command === 'plugin:dialog|open') return selection;
    if (command === 'inspect_images_resilient') {
      inspections.push(...args.paths);
      return { items: args.paths.filter(path => !unavailable.has(path)).map(path => ({ id: path, path, fileName: path.split('/').pop(), width: path === moved ? 300 : 600, height: path === moved ? 450 : 400, megapixels: 0.24, thumbnailDataUrl: '/demo.jpg', metadata: {} })),
        failures: args.paths.filter(path => unavailable.has(path)).map(path => ({ path, reason: '无法解码照片' })) };
    }
    if (command === 'preflight_export') return { ready: true, warnings: [], errors: [] };
    if (command === 'export_images') {
      exports.push(args.request);
      return { total: 1, succeeded: 1, failed: 0, skipped: 0, cancelled: false, elapsedMs: 10, outputDirectory: '/output', warnings: [], failures: [] };
    }
  }, { shouldMockEvents: true });
  const host = window.document.createElement('div'); window.document.body.append(host);
  let root = createRoot(host);
  const button = label => [...host.querySelectorAll('button')].find(button => button.textContent.includes(label));
  const saved = () => JSON.parse(localStorage.getItem(key));
  const locate = name => host.querySelector(`[aria-label="重新定位 ${name}"]`);
  const ready = async () => { await t.waitFor(() => host.querySelector('.missing-photos')); host.querySelector('.missing-photos').open = true; await t.frame(); };
  try {
    const { default: App } = await import(`/src/App.tsx?photo-relink=${Date.now()}`);
    root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await ready();
    const before = localStorage.getItem(key);
    locate('checked.jpg').click(); await t.frame();
    t.assert(localStorage.getItem(key) === before, 'Cancelling the picker changed session data');
    selection = existing;
    const count = inspections.length;
    locate('checked.jpg').click(); await t.waitFor(() => host.querySelector('.missing-photos [role="alert"]'));
    t.assert(inspections.length === count, 'Duplicate existing photo was unnecessarily decoded');
    t.assert(localStorage.getItem(key) === before, 'Duplicate selection overwrote session');
    selection = '/broken.jpg'; locate('checked.jpg').click();
    await t.waitFor(() => host.querySelector('.missing-photos [role="alert"]')?.textContent.includes('无法解码'));
    t.assert(localStorage.getItem(key) === before, 'Broken selection overwrote session');
    selection = moved; locate('checked.jpg').click();
    await t.waitFor(() => host.querySelector('.relink-dialog'));
    t.assert(host.querySelector('.relink-dialog').textContent.includes('6000 × 4000') && host.querySelector('.relink-dialog').textContent.includes('300 × 450'), 'Old and replacement dimensions missing');
    host.querySelector('.relink-dialog [data-modal-initial]').click(); await t.frame();
    t.assert(localStorage.getItem(key) === before, 'Cancelling confirmation changed session');
    locate('checked.jpg').click(); await t.waitFor(() => host.querySelector('.relink-dialog'));
    button('使用此照片恢复').click();
    await t.waitFor(() => saved().paths.includes(moved) && !host.querySelector('.relink-dialog'));
    t.assert(saved().paths.join() === [returned, existing, moved, unchecked].join(), 'Photo order was lost');
    t.assert(saved().documentsByPath[moved].frame.paddingX === 17 && saved().overridesByPath[moved].camera === 'Recovered Camera', 'Edits were not recovered');
    t.assert(saved().checkedPaths.includes(moved) && !saved().checkedPaths.includes(old), 'Checked selection was not moved');
    t.assert(saved().templateIdsByPath[moved] === 'wide-float', 'Template association was lost');
    t.assert(saved().dimensionsByPath[moved].width === 300, 'New dimensions were not saved');
    t.assert(saved().cropsByPath[moved]?.x === .1 && saved().cropsByPath[moved]?.rotation === -103.7 && !saved().cropsByPath[old], 'Crop was not relocated');
    await t.openExport(host, 'current'); await t.waitFor(() => host.querySelector('.export-dialog'));
    button('预检并开始导出').click(); await t.waitFor(() => host.querySelector('.result-dialog'));
    t.assert(exports[0].items[0].path === moved && exports[0].items[0].document.frame.paddingX === 17 && exports[0].items[0].overrides.camera === 'Recovered Camera', 'Export did not use the recovered original and edits');
    t.assert(exports[0].items[0].crop?.width === .5 && exports[0].items[0].crop?.rotation === -103.7, 'Export lost relocated crop');
    host.querySelector('.result-dialog [aria-label="关闭"]').click(); await t.frame();
    selection = second; locate('unchecked.jpg').click(); await t.waitFor(() => host.querySelector('.relink-dialog'));
    button('使用此照片恢复').click(); await t.waitFor(() => saved().paths.includes(second));
    t.assert(!saved().checkedPaths.includes(second) && saved().overridesByPath[second].camera === '', 'Unchecked state or empty override was lost');
    unavailable.delete(returned);
    selection = [fresh, returned];
    button('添加照片').click();
    await t.waitFor(() => host.querySelector('.status-bar').textContent.includes('已导入 2 张照片'));
    const filmstrip = [...host.querySelectorAll('.photo-open-button')].map(row => row.getAttribute('aria-label'));
    t.assert(filmstrip[0] === '预览 Original Title.jpg' && filmstrip.at(-1) === '预览 fresh.jpg', `Reimport lost the original slot or display name: ${filmstrip.join(', ')}`);
    t.assert(saved().documentsByPath[returned].frame.paddingX === 17 && saved().fileNamesByPath[returned] === 'Original Title.jpg' && !saved().checkedPaths.includes(returned), 'Reimport lost saved edits, display name or selection');
    root.unmount(); root = createRoot(host); root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await t.waitFor(() => host.querySelectorAll('.photo-row').length === 5 && host.querySelector('.status-bar').textContent.includes('已恢复'));
    t.assert(!host.querySelector('.missing-photos') && saved().documentsByPath[moved].frame.paddingX === 17 && saved().checkedPaths.join() === [moved, fresh].join(), 'Restart did not retain recovered edits and selection');
    t.assert(saved().cropsByPath[moved]?.height === .5 && saved().cropsByPath[moved]?.rotation === -103.7, 'Restart lost relocated crop');
    const restored = saved();
    t.assert(restored.paths.join() === [returned, existing, moved, second, fresh].join() && host.querySelector('.photo-open-button').getAttribute('aria-label') === '预览 Original Title.jpg', 'Restart lost the reimported slot or display name');
    t.assert(restored.documentsByPath[returned].frame.paddingX === 17 && restored.templateIdsByPath[returned] === 'solid-white' && restored.overridesByPath[returned].camera === 'Original Camera' && restored.cropsByPath[returned]?.width === .7 && restored.cropsByPath[returned]?.rotation === -90, 'Restart lost the reimported edits, template, overrides or crop');
    return { pickerCancelSafe: true, duplicateBlocked: true, unreadableBlocked: true, confirmationCancelSafe: true, dimensionsVisible: true,
      orderPreserved: true, editsAndSelectionPreserved: true, exportedNewPath: true, reimportPreservesSlotAndName: true, restartRecovered: true };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
  }
})();
