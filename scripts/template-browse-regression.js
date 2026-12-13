(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource('react'));
  const { default: { createRoot } } = await import(resource('react-dom_client'));
  const orgKey = 'yingkuang-template-organization-v1', sessionKey = 'yingkuang-session-v2';
  const saved = [orgKey, sessionKey].map(key => [key, localStorage.getItem(key)]);
  // Retired preferences, including damaged records, must not affect browsing.
  localStorage.setItem(orgKey, '{broken');
  localStorage.setItem(sessionKey, JSON.stringify({ paths: ['/templates/a.jpg', '/templates/b.jpg'], activePath: '/templates/a.jpg', checkedPaths: ['/templates/a.jpg'] }));
  mockIPC((command, args) => {
    if (command === 'inspect_images_resilient') return { items: args.paths.map(path => ({ id: path, path, fileName: path.endsWith('b.jpg') ? 'b.jpg' : 'a.jpg', width: path.endsWith('b.jpg') ? 400 : 600, height: path.endsWith('b.jpg') ? 600 : 400, megapixels: .24, thumbnailDataUrl: '/demo.jpg', metadata: { camera: 'TEST' } })), failures: [] };
    if (command === 'load_editor_photo') return '/demo.jpg';
    if (command === 'list_fonts') return { fonts: [], errors: [] };
  }, { shouldMockEvents: true });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:2500';
  document.body.append(host);
  const root = createRoot(host);
  const manager = () => host.querySelector('.template-manager');
  const button = (text, scope = host) => [...scope.querySelectorAll('button')].find(node => node.textContent.trim() === text);
  const rows = () => [...manager().querySelectorAll('.template-manager-row')];
  const orientation = async (scope, portrait) => {
    await t.waitFor(() => {
      const image = scope.querySelector('.template-preview img');
      return image?.naturalWidth && (portrait ? image.naturalHeight > image.naturalWidth : image.naturalWidth > image.naturalHeight);
    }, 'Preview did not follow the current photo orientation');
  };
  const simplified = scope => {
    t.assert(!scope.querySelector('input[type="search"], input[type="checkbox"], .template-tag-edit'), 'Retired template organization controls remain');
    t.assert(![...scope.querySelectorAll('button')].some(node => /收藏|标签|清除模板筛选/.test(node.textContent)), 'Retired template actions remain');
    t.assert(!scope.querySelector('[role="alert"]'), 'Retired preferences blocked browsing');
    t.assert(!scope.querySelector('[aria-label="模板预览方向"], [aria-label="重新加载模板预览"]'), 'Normal browsing still shows orientation or retry controls');
  };
  try {
    const { default: App } = await import(`/src/App.tsx?browse=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(() => host.querySelector('.design-canvas') && !host.querySelector('[aria-label="项目管理"]').disabled, 'Template browser project not ready');
    const docs = JSON.stringify(JSON.parse(localStorage.getItem(sessionKey)).documentsByPath);
    await t.browseTemplates(host);
    const sidebar = host.querySelector('.template-section');
    simplified(sidebar);
    const count = sidebar.querySelectorAll('.template-list .template-card').length;
    t.assert(count > 0, 'Template sidebar is empty');
    t.assert(!host.querySelector('.header-actions').textContent.includes('模板库'), 'Duplicate header entry remains');
    await orientation(sidebar, false);
    const defaultField = host.querySelector('select[aria-label="新照片使用模板"]');
    const nextDefault = [...defaultField.options].find(option => option.value !== defaultField.value).value;
    defaultField.value = nextDefault; defaultField.dispatchEvent(new Event('change', { bubbles: true })); await t.frame();
    const library = localStorage.getItem('yingkuang-templates-v3');
    button('管理模板库').click();
    await t.waitFor(manager, 'Manager missing');
    simplified(manager());
    t.assert(manager().querySelector('.template-update-panel').hidden, 'Update details start expanded');
    t.assert(!manager().querySelector('.template-default-button') && !manager().textContent.includes('导出内置文件'), 'Retired management actions remain');
    t.assert(!manager().querySelector('.template-more-menu').open, 'Backup menu starts expanded');
    t.assert(defaultField.value === nextDefault, 'Opening manager changed the import default');
    t.assert(rows().length === count, 'Manager hides templates shown in the sidebar');
    button('官方模板', manager()).click(); await t.frame();
    const officialCount = rows().length;
    t.assert(officialCount > 0 && rows().every(row => row.textContent.includes('官方模板')), 'Official source filter failed');
    button('我的模板', manager()).click(); await t.frame();
    const personalCount = rows().length;
    t.assert(rows().every(row => row.textContent.includes('自定义模板')), 'Personal source filter failed');
    if (!personalCount) t.assert(manager().textContent.includes('还没有个人模板'), 'Personal empty state has no next step');
    t.assert(officialCount + personalCount === count, 'Source filters lost templates');
    button('全部', manager()).click(); await t.frame();
    t.assert(rows().length === count, 'All templates did not return');
    await orientation(manager(), false);
    manager().querySelector('[aria-label="关闭模板库"]').click(); await t.frame();
    host.querySelector('[aria-label="预览 b.jpg"]').click(); await t.frame();
    await orientation(sidebar, true);
    button('管理模板库').click(); await t.waitFor(manager, 'Manager did not reopen');
    await orientation(manager(), true);
    t.assert(defaultField.value === nextDefault, 'Browsing another photo changed the import default');
    t.assert(JSON.stringify(JSON.parse(localStorage.getItem(sessionKey)).documentsByPath) === docs && localStorage.getItem('yingkuang-templates-v3') === library, 'Browsing modified photo or template documents');
    t.assert(localStorage.getItem(orgKey) === '{broken', 'Browsing rewrote retired preferences');
    return { simplifiedControls: true, sourceFilters: true, automaticPhotoOrientation: true, defaultConfiguredOnLeft: true, collapsedManagementActions: true, retiredPreferencesIgnored: true, documentsUnmodified: true };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    saved.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  }
})();
