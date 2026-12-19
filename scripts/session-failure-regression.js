(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const moduleUrl = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(moduleUrl('react'));
  const { default: { createRoot } } = await import(moduleUrl('react-dom_client'));
  const key = 'yingkuang-session-v2';
  const saved = localStorage.getItem(key);
  const originalWrite = Storage.prototype.setItem;
  const reports = [];
  const restored = 'restored.jpg';
  mockIPC((command, args) => {
    if (command === 'load_editor_photo') return '/demo.jpg';
    if (command === 'inspect_images_resilient') {
      if (args.paths[0] !== restored) throw Error('Inspection was interrupted');
      return {items: [{id: restored, path: restored, fileName: restored, width: 600, height: 400, megapixels: .24, thumbnailDataUrl: '/demo.jpg', metadata: {}}], failures: []};
    }
  }, { shouldMockEvents: true });
  try {
    const { default: App } = await import(`/src/App.tsx?session-failure=${Date.now()}`);
    for (const mode of ['corrupt', 'quota', 'incomplete']) {
      const source = mode === 'incomplete' ? JSON.stringify({paths: [restored, 'pending.jpg'], activePath: restored}) : mode === 'corrupt' ? '{"paths":' : '{"paths":[]}';
      originalWrite.call(localStorage, key, source);
      if (mode === 'quota') Storage.prototype.setItem = function(name, value) {
        if (name === key) throw new DOMException('Storage full', 'QuotaExceededError');
        return originalWrite.call(this, name, value);
      };
      const host = document.createElement('div'); document.body.append(host);
      const root = createRoot(host);
      try {
        root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
        await t.waitFor(() => host.querySelector('.storage-notice'), `${mode} failure was not visible`);
        t.assert(!host.querySelector('.status-bar')?.title.includes('工作记录已保留'), 'Blocked recovery claims edits are saved');
        t.assert(localStorage.getItem(key) === source, `${mode} failure overwrote original session`);
        t.assert(host.querySelector('.library-import-actions button'), `${mode} failure broke editor`);
        if (mode === 'incomplete') {
          await t.waitFor(() => host.querySelectorAll('.photo-row').length === 1, 'Incomplete session did not retain the first photo');
          t.assert(host.querySelector('[aria-label="导出照片"]').disabled && host.querySelector('[aria-label="拼图"]').disabled, 'Interrupted restoration offers partial export');
        }
        reports.push({ mode, originalPreserved: true, visibleNotice: true });
      } finally { root.unmount(); host.remove(); Storage.prototype.setItem = originalWrite; }
    }
    return reports;
  } finally {
    Storage.prototype.setItem = originalWrite; clearMocks();
    if (saved === null) localStorage.removeItem(key); else localStorage.setItem(key, saved);
  }
})();
