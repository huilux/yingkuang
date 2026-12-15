// Both native import dialogs share a directory, including after remount and cancellation.
(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const moduleUrl = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(moduleUrl('react'));
  const { default: { createRoot } } = await import(moduleUrl('react-dom_client'));
  const keys = ['yingkuang-session-v2', 'yingkuang-import-directory-v1', 'yingkuang-default-template-v1'];
  const saved = keys.map(key => localStorage.getItem(key));
  keys.forEach(key => localStorage.removeItem(key));
  const calls = [];
  let finishDelayedImport;
  const selections = [['/photos/trip/first.JPG'], null, '/photos/empty', ['/photos/next/second.png'], null];
  mockIPC((command, args) => {
    if (command === 'plugin:dialog|open') { calls.push(args.options); return selections.shift(); }
    if (command === 'list_image_files') return [];
    if (command === 'open_example_photo') return {
      id: 'example', path: '/examples/demo.jpg', fileName: 'demo.jpg', width: 1920, height: 1280,
      megapixels: 2.46, thumbnailDataUrl: '/demo.jpg', metadata: {},
    };
    if (command === 'inspect_images_resilient' && args.paths[0] === '/photos/delayed.jpg') {
      return new Promise(resolve => {
        finishDelayedImport = () => resolve({ items: [{
          id: args.paths[0], path: args.paths[0], fileName: 'delayed.jpg', width: 600, height: 400,
          megapixels: .24, thumbnailDataUrl: '/demo.jpg', metadata: { exposureBias: '-0.333 EV' },
        }], failures: [] });
      });
    }
    if (command === 'inspect_images_resilient') return { items: args.paths.map(path => ({ id: path, path, fileName: path.split('/').pop(), width: 600, height: 400, megapixels: .24, thumbnailDataUrl: '/demo.jpg', metadata: {} })), failures: [] };
  }, { shouldMockEvents: true });
  const host = document.createElement('div'); document.body.append(host);
  let root = createRoot(host);
  const button = label => [...host.querySelectorAll('button')].find(button => button.textContent.includes(label));
  try {
    const { default: App } = await import(`/src/App.tsx?import-location=${Date.now()}`);
    root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await t.waitFor(() => button('导入照片') && !button('导入照片').disabled, 'App not ready');
    const choices=host.querySelectorAll('.welcome-templates button');
    t.assert(!host.querySelector('[aria-label="新照片使用模板"]') && choices.length>1, 'Empty batch duplicated or lost its default template list');
    t.assert(button('导入文件夹').getClientRects().length && button('导入文件夹').closest('.welcome-actions'), 'Empty state should offer direct folder import');
    const card=[...choices].find(node=>node.getAttribute('aria-pressed')==='false');card.click();await t.frame();
    const chosenDefault=localStorage.getItem(keys[2]);t.assert(card.getAttribute('aria-pressed')==='true' && host.querySelectorAll('.welcome-templates [aria-pressed=true]').length===1 && host.querySelector('.welcome-stepping strong').textContent===card.title,'Choosing a default template did not update the list and main proof');
    t.assert(choices.length <= 8, 'Welcome should only show a short selection of templates');
    button('编辑示例照片').click();
    await t.waitFor(() => host.querySelector('.design-canvas'), 'Example did not open');
    const example = JSON.parse(localStorage.getItem(keys[0]));
    t.assert(example.templateIdsByPath['/examples/demo.jpg'] === chosenDefault &&
      example.overridesByPath['/examples/demo.jpg'].iso === 'ISO100', 'Example lost chosen layout or demonstration data');
    await t.photoActionMenu(host, '更多照片移除操作');
    button('移除当前照片').click(); await t.frame();
    button('确认移除').click(); await t.frame();
    button('导入照片').click();
    await t.waitFor(() => host.querySelectorAll('.photo-row').length === 1 && !button('添加照片').disabled, 'Photo not imported');
    await t.browseTemplates(host);
    t.assert(host.querySelector('select[aria-label="新照片使用模板"]').value===chosenDefault&&JSON.parse(localStorage.getItem(keys[0])).templateIdsByPath['/photos/trip/first.JPG']===chosenDefault, 'Import did not use the template chosen in the empty batch');
    await t.photoActionMenu(host, '更多照片导入方式');
    button('导入文件夹').focus();button('导入文件夹').click(); await t.frame();
    t.assert(!host.querySelector('.library-import-actions details').open, 'Import menu stays open over the native picker');
    t.assert(document.activeElement===host.querySelector('summary[aria-label="更多照片导入方式"]'), 'Cancelling folder import lost keyboard focus');
    t.assert(calls[1].defaultPath === '/photos/trip', 'Folder picker did not remember file picker directory');
    t.assert(localStorage.getItem(keys[1]) === '/photos/trip', 'Cancellation changed the saved directory');
    await t.photoActionMenu(host, '更多照片导入方式');button('导入文件夹').click(); await t.frame();
    t.assert(localStorage.getItem(keys[1]) === '/photos/empty', 'Empty folder choice was not remembered');
    button('添加照片').click();
    await t.waitFor(() => host.querySelectorAll('.photo-row').length === 2 && !button('添加照片').disabled, 'Second photo not imported');
    t.assert(calls[3].defaultPath === '/photos/empty', 'File picker did not use the last folder');
    root.unmount(); root = createRoot(host);
    root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await t.waitFor(() => button('添加照片') && !button('添加照片').disabled, 'Restored app not ready');
    button('添加照片').click(); await t.frame();
    t.assert(calls[4].defaultPath === '/photos/next', 'Directory did not survive restarting the app');
    // Complete a pending import while the previous photo's fill dialog is open.
    const session = () => JSON.parse(localStorage.getItem(keys[0]));
    const source = session().activePath;
    host.querySelector('#tab-watermark').click(); await t.frame();
    selections.push(['/photos/delayed.jpg']);
    button('添加照片').click();
    await t.waitFor(() => finishDelayedImport && button('手动填写'), 'Delayed import never started');
    button('手动填写').click(); await t.frame();
    const field = host.querySelector('.metadata-form input');
    t.assert(field && host.querySelector('.metadata-form').textContent.includes(source.split('/').pop()), 'Fill target not identified');
    t.change(field, '35mm'); await t.frame();
    finishDelayedImport();
    await t.waitFor(() => session().activePath === '/photos/delayed.jpg', 'New photo did not activate');
    button('应用到此照片').click();
    await t.waitFor(() => Object.values(session().overridesByPath?.[source] ?? {}).includes('35mm'), 'The original photo did not receive its value');
    t.assert(!session().overridesByPath?.['/photos/delayed.jpg'], 'Import redirected a pending edit');
    t.assert(host.querySelector('.shot-summary').textContent.includes('-0.33 EV'), 'EV-only metadata reported as absent');
    host.querySelector('[aria-label="撤销"]').click(); await t.frame();
    t.assert(!session().overridesByPath?.[source], 'Undo did not restore the original target');
    return { delayedFill: true, sharedDirectory: true, cancellationPreservesDirectory: true, emptyFolderRemembered: true, restartRemembered: true };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    keys.forEach((key, index) => saved[index] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[index]));
  }
})();
