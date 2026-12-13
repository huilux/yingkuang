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
  const selections = [['/photos/trip/first.JPG'], null, '/photos/empty', ['/photos/next/second.png'], null];
  mockIPC((command, args) => {
    if (command === 'plugin:dialog|open') { calls.push(args.options); return selections.shift(); }
    if (command === 'list_image_files') return [];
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
    return { sharedDirectory: true, cancellationPreservesDirectory: true, emptyFolderRemembered: true, restartRemembered: true };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    keys.forEach((key, index) => saved[index] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[index]));
  }
})();
