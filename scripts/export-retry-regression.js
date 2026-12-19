// Retry must remain attached to the failed request even when the active photo changes.
(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const moduleUrl = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(moduleUrl('react'));
  const { default: { createRoot } } = await import(moduleUrl('react-dom_client'));
  const { createDefaultDocument } = await import('/src/editor-model.ts');
  const key = 'yingkuang-session-v2';
  const saved = localStorage.getItem(key);
  const requests = [];
  const preflights = [];
  let directoryAvailable = true;
  localStorage.setItem(key, JSON.stringify({
    paths: ['retry-first.jpg', 'retry-second.jpg'], activePath: 'retry-first.jpg', checkedPaths: ['retry-first.jpg'],
    documentsByPath: { 'retry-first.jpg': createDefaultDocument(), 'retry-second.jpg': createDefaultDocument() },
    exportSettings: { directory: '/original-output', range: 'current' },
  }));
  let finish, retryId;
  const { emit } = await import('/node_modules/@tauri-apps/api/event.js');
  mockIPC((command, args) => {
    if (command === 'inspect_images_resilient') return {
      items: args.paths.map(path => ({ id: path, path, fileName: path, width: 6000, height: 4000, megapixels: 24, thumbnailDataUrl: '/demo.jpg', metadata: {} })), failures: [],
    };
    if (command === 'preflight_export') {
      preflights.push(structuredClone(args.request));
      if (!directoryAvailable) {
        retryId=args.runId;
        return new Promise(resolve=>{finish=()=>resolve({ready:false,errors:['输出目录不存在'],warnings:[]});});
      }
      return { ready: directoryAvailable, total: 1, warnings: [], errors: directoryAvailable ? [] : ['输出目录不存在'] };
    }
    if (command === 'export_images') {
      requests.push(structuredClone(args.request));
      return { total: 1, succeeded: requests.length === 1 ? 0 : 1, failed: requests.length === 1 ? 1 : 0, skipped: 0, cancelled: false,
        outputDirectory: args.request.settings.directory, warnings: [],
        failures: requests.length === 1 ? [{ path: 'retry-first.jpg', fileName: 'retry-first.jpg', reason: '临时写入失败' }] : [] };
    }
  }, { shouldMockEvents: true });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:1000';
  document.body.append(host);
  const root = createRoot(host);
  const button = label => [...host.querySelectorAll('button')].find(button => button.textContent.includes(label));
  try {
    const { default: App } = await import(`/src/App.tsx?export-retry=${Date.now()}`);
    root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await t.waitFor(() => host.querySelectorAll('.photo-row').length === 2, 'Photos were not restored');
    await t.openExport(host, 'current');
    await t.waitFor(() => host.querySelector('.export-dialog'), 'Export settings missing');
    button('预检并开始导出').click();
    await t.waitFor(() => button('重试失败项'), 'Failed export result missing');
    // Simulate subsequent editor selection; retry must not derive its scope from it.
    host.querySelectorAll('.photo-row')[1].querySelector('.photo-open-button').click();
    await t.frame();
    directoryAvailable = false;
    button('重试失败项').click();
    await t.waitFor(() => host.querySelector('.progress-dialog')?.innerText.includes('核对原片'), 'Retry preflight did not show its progress');
    t.assert(host.querySelector('.progress-dialog').innerText.match(/[0-9]+ \/ [0-9]+/), 'Retry preflight omitted its count');
    finish();
    await t.waitFor(() => host.querySelector('.result-dialog [role="alert"]')?.textContent.includes('输出目录不存在'), 'Retry preflight failure discarded the result dialog');
    t.assert(!host.querySelector('.export-dialog') && requests.length === 1, 'Retry failure opened a new request or started image processing');
    directoryAvailable = true;
    button('重试失败项').click();
    await t.waitFor(() => requests.length === 2, 'Retry did not run after active photo changed');
    t.assert(preflights.length === 3 && [...preflights, ...requests].every(request => JSON.stringify(request) === JSON.stringify(requests[0])), 'Retry changed the original document or export settings');
    return { retriesOriginalPhoto: true, preservesDocumentAndSettings: true, retriesAfterPreflightFailure: true, requests: requests.length };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    if (saved === null) localStorage.removeItem(key); else localStorage.setItem(key, saved);
  }
})();
