// Export dialog must validate before IPC and behave as a keyboard-modal workflow.
(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const moduleUrl = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(moduleUrl('react'));
  const { default: { createRoot } } = await import(moduleUrl('react-dom_client'));
  const { createDefaultDocument } = await import('/src/editor-model.ts');
  const key = 'yingkuang-session-v2';
  const saved = localStorage.getItem(key);
  const available = ['export-workflow.jpg', 'another.jpg'];
  const missing = ['checked-missing.jpg', 'unchecked-missing.jpg'];
  let exported;
  localStorage.setItem(key, JSON.stringify({
    paths: [...available, ...missing],
    activePath: available[0],
    checkedPaths: [available[0], missing[0]],
    documentsByPath: Object.fromEntries(available.map(path => [path, createDefaultDocument()])),
    exportSettings: { directory: '/tmp', range: 'current' },
  }));
  mockIPC((command, args) => {
    if (command === 'inspect_images_resilient') return {
      items: available.filter(path => args.paths.includes(path)).map(path => ({ id: path, path, fileName: path, width: 600, height: 400,
        megapixels: .24, thumbnailDataUrl: '/demo.jpg', metadata: {} })),
      failures: missing.filter(path => args.paths.includes(path)).map(path => ({path, reason: '原图不存在'})),
    };
    if (command === 'load_editor_photo') return '/demo.jpg';
    if (command === 'preflight_export') return { ready: true, warnings: [], errors: [] };
    if (command === 'export_images') {
      exported = args.request;
      return { total: 2, succeeded: 2, failed: 0, skipped: 0, cancelled: false, outputDirectory: '/tmp', failures: [], warnings: [] };
    }
  }, { shouldMockEvents: true });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:1000';
  document.body.append(host);
  const root = createRoot(host);
  try {
    const { default: App } = await import(`/src/App.tsx?export-workflow=${Date.now()}`);
    root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await t.waitFor(() => host.querySelector('.design-canvas') && host.querySelector('.missing-photos summary')?.textContent.includes('2 张'), 'Photos were not restored');
    const trigger = [...host.querySelectorAll('button')].find(button => button.textContent.includes('导出'));
    trigger.focus();
    trigger.click();
    await t.waitFor(() => host.querySelector('.export-dialog'), 'Export dialog did not open');
    await t.waitFor(() => host.querySelector('.export-dialog').contains(document.activeElement), 'Focus did not enter export dialog');
    const dialog = host.querySelector('.export-dialog');
    const size = [...dialog.querySelectorAll('label')].find(label => label.textContent.includes('成品尺寸')).querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(size, 'long-edge');
    size.dispatchEvent(new Event('change', { bubbles: true }));
    await t.waitFor(() => [...dialog.querySelectorAll('label')].some(label => label.textContent.includes('成品长边像素')), 'Long-edge input missing');
    const longEdge = [...dialog.querySelectorAll('label')].find(label => label.textContent.includes('成品长边像素')).querySelector('input');
    t.change(longEdge, 0);
    await t.frame();
    const submit = [...dialog.querySelectorAll('button')].find(button => button.textContent.includes('开始导出'));
    t.assert(submit.disabled, 'Invalid long edge did not block export');
    t.assert(dialog.textContent.includes('800–30000'), 'Long-edge validation is not visible');
    t.change(longEdge, 1200);
    dialog.querySelector('#export-tab-naming').click(); await t.frame();
    const suffix = [...dialog.querySelectorAll('label')].find(label => label.textContent.includes('文件名后缀')).querySelector('input');
    t.change(suffix, '../escape');
    await t.frame();
    t.assert(submit.disabled, 'Unsafe filename suffix did not block export');
    t.assert(dialog.textContent.includes('系统保留字符'), 'Suffix validation is not visible');
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await t.waitFor(() => !host.querySelector('.export-dialog'), 'Escape did not close export dialog');
    await t.waitFor(() => document.activeElement === trigger, 'Focus did not return to export trigger');
    await t.openExport(host, 'current');
    const notice = () => host.querySelector('.export-missing-notice')?.textContent ?? '';
    const scope = n => host.querySelector('fieldset[aria-label="导出范围"], .export-destination fieldset').querySelectorAll('button')[n];
    t.assert(!notice(), 'Current export counted unrelated missing originals');
    scope(1).click();await t.frame();
    t.assert(notice().includes('1 张原图缺失') && !notice().includes('2 张'), 'Selected export does not explain one checked missing original');
    scope(2).click();await t.frame();
    t.assert(notice().includes('2 张原图缺失') && host.querySelector('#export-title').textContent.includes('2 张'), 'All export does not explain both missing originals and keep the available count');
    host.querySelector('#export-tab-naming').click();await t.frame();
    t.change(host.querySelector('[aria-label="文件名后缀"]'), '-相框');await t.frame();
    const exportButton = host.querySelector('.export-dialog-footer .primary');
    t.assert(!exportButton.disabled, 'Missing originals blocked export of available photos');
    exportButton.click();await t.waitFor(() => exported && host.querySelector('.result-dialog'), 'Available originals did not export');
    t.assert(JSON.stringify(exported.items.map(item => item.path)) === JSON.stringify(available), 'Export request did not match the available photos');
    t.assert(JSON.parse(localStorage.getItem(key)).checkedPaths.includes(missing[0]), 'Export changed missing originals in the saved selection');
    host.querySelector('.result-dialog [aria-label="关闭"]').click();await t.frame();
    await t.openExport(host, 'selected');
    host.querySelector('[data-export-close]').click();await t.frame();
    host.querySelector(`[aria-label="取消勾选 ${available[0]}"]`).click();await t.frame();
    trigger.click();await t.waitFor(() => host.querySelector('.export-dialog'));
    t.assert(scope(1).getAttribute('aria-pressed') === 'true' && notice().includes('1 张原图缺失') && host.querySelector('.export-dialog-footer .primary').disabled, 'A checked missing original fell back to exporting an unchecked photo');
    return { focusEntered: true, invalidLongEdgeBlocked: true, unsafeSuffixBlocked: true, escapeClosed: true, focusRestored: true, explainsMissingByScope: true, retainsMissingOnlySelection: true };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    if (saved === null) localStorage.removeItem(key); else localStorage.setItem(key, saved);
  }
})();
