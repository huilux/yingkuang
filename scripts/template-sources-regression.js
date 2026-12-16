(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource = name => performance.getEntriesByType('resource').find(e => e.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource('react'));
  const { default: { createRoot } } = await import(resource('react-dom_client'));
  const { bundledCatalog } = await import('/src/builtin-template-catalog.ts');
  const { serializeTemplateBackup } = await import('/src/template-library.ts');

  const keys = ['yingkuang-session-v2', 'yingkuang-templates-v3', 'yingkuang-default-template-v1', 'yingkuang-template-prefs-v2'];
  const saved = keys.map(key => [key, localStorage.getItem(key)]);
  keys.forEach(key => localStorage.removeItem(key));
  localStorage.setItem(keys[0], JSON.stringify({ paths: ['source-photo.jpg'], activePath: 'source-photo.jpg' }));

  const baseTpl = structuredClone(bundledCatalog().templates[0]);
  const remoteTpl = {
    ...structuredClone(baseTpl),
    id: 'cdn-film-01',
    name: 'CDN 胶片宽幅',
    description: '来自个人 Cloudflare R2 源',
    builtIn: false,
    category: 'film',
    tags: ['胶片', 'CDN'],
  };
  const remoteCatalog = serializeTemplateBackup([remoteTpl], remoteTpl.id);

  let mirrorUrl = null;
  let customSources = [];
  let testCalls = 0;

  const makeSnapshot = () => ({
    officialBaseUrl: 'https://huilux.github.io/yingkuang/',
    officialMirrorUrl: mirrorUrl,
    sources: structuredClone(customSources),
  });

  mockIPC((command, args) => {
    if (command === 'inspect_images_resilient') {
      return {
        items: [{
          id: 'source-photo', path: 'source-photo.jpg', fileName: 'source-photo.jpg',
          width: 600, height: 400, megapixels: 0.24, thumbnailDataUrl: '/demo.jpg', metadata: {},
        }],
        failures: [],
      };
    }
    if (command === 'load_editor_photo') return '/demo.jpg';
    if (command === 'list_fonts') return { fonts: [], errors: [] };
    if (command === 'read_official_templates') return { current: null, previousVersion: null, issue: null };
    if (command === 'list_template_sources') return makeSnapshot();
    if (command === 'set_official_mirror') {
      mirrorUrl = args.url ? (args.url.endsWith('/') ? args.url : `${args.url}/`) : null;
      return makeSnapshot();
    }
    if (command === 'test_template_source') {
      testCalls++;
      return {
        ok: true, latencyMs: 42, version: '2026.12.1', templateCount: 1,
        signed: false, mode: 'https-feed', message: '连接正常：发现 1 个模板（2026.12.1，HTTPS 校验通过）',
      };
    }
    if (command === 'save_template_source') {
      const idx = customSources.findIndex(item => item.config.id === args.config.id);
      if (idx >= 0) customSources[idx].config = structuredClone(args.config);
      else customSources.push({ config: structuredClone(args.config), current: null, previousVersion: null, issue: null });
      return makeSnapshot();
    }
    if (command === 'sync_template_source') {
      const target = customSources.find(item => item.config.id === args.id);
      target.issue = null;
      target.current = {
        format: 'yingkuang-source-cache', version: 1, sourceId: args.id,
        feedVersion: '2026.12.1', revision: 1, notes: '测试 CDN 同步',
        sha256: 'a'.repeat(64), etag: '"v1"', syncedAt: Date.now(),
        verifiedSignature: false, mode: 'https-feed', catalog: remoteCatalog, templateCount: 1,
      };
      return structuredClone(target);
    }
    if (command === 'remove_template_source') {
      customSources = customSources.filter(item => item.config.id !== args.id);
      return makeSnapshot();
    }
  }, { shouldMockEvents: true });

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:2500';
  document.body.append(host);
  const root = createRoot(host);
  const button = (text, scope = host) => [...scope.querySelectorAll('button')].find(b => b.textContent.trim() === text);
  const manager = () => host.querySelector('.template-manager');

  try {
    const { default: App } = await import(`/src/App.tsx?template-sources=${Date.now()}`);
    root.render(React.createElement(App));
    await t.browseTemplates(host);
    await t.waitFor(() => button('管理模板库'), 'Manage button missing');
    button('管理模板库').click();
    await t.waitFor(manager, 'Manager missing');

    // Open Sources Management view from bottom-left source summary card.
    manager().querySelector('.template-source-summary').click();
    await t.waitFor(() => manager().querySelector('.template-sources-view'), 'Sources view did not open');

    // Configure Official Mirror URL.
    button('设置镜像', manager()).click();
    await t.frame();
    const mirrorInput = manager().querySelector('input[aria-label="官方源镜像地址"]');
    t.change(mirrorInput, 'https://r2.example.com/yingkuang');
    await t.frame();
    button('保存镜像', manager()).click();
    await t.waitFor(() => manager().textContent.includes('https://r2.example.com/yingkuang/'), 'Mirror URL not saved');

    // Add, test, and sync a custom CDN source.
    button('添加模板源', manager()).click();
    await t.waitFor(() => manager().querySelector('.template-source-form'), 'Add source form missing');
    const inputs = manager().querySelectorAll('.template-source-form .template-source-form-grid input');
    t.change(inputs[0], '我的 R2 胶片源');
    t.change(inputs[1], 'https://pub-demo.r2.dev/film-feed/');
    await t.frame();

    button('测试连接', manager()).click();
    await t.waitFor(() => testCalls === 1 && manager().querySelector('.template-source-test-ok'), 'Connection test feedback missing');

    button('保存并同步', manager()).click();
    await t.waitFor(() => manager().querySelector('[data-source-id]')?.textContent.includes('1 个模板'), 'Custom source did not sync');

    // Return to Template Library and verify the synced source appears in nav & gallery.
    button('返回模板库', manager()).click();
    await t.waitFor(() => manager().querySelector('.template-manager-workspace'), 'Did not return to workspace');
    const sourceNav = [...manager().querySelectorAll('.template-nav-item')].find(el => el.textContent.includes('我的 R2 胶片源'));
    t.assert(sourceNav, 'Custom source missing from left navigation');
    sourceNav.click();
    await t.frame();
    const rows = [...manager().querySelectorAll('.template-manager-row')];
    t.assert(rows.length === 1 && rows[0].textContent.includes('CDN 胶片宽幅'), 'Synced template not shown under source filter');

    const sourceDefault = 'src_' + customSources[0].config.id + '__' + remoteTpl.id;
    const defaultField = () => host.querySelector('select[aria-label="新照片使用模板"]');
    defaultField().value = sourceDefault;
    defaultField().dispatchEvent(new Event('change', {bubbles:true}));
    await t.waitFor(() => localStorage.getItem(keys[2]) === sourceDefault, 'Could not set source default');
    // A failed cache validation still returns the configured source in a successful IPC response.
    customSources[0].current = null;
    customSources[0].issue = '缓存不可用，请重新同步';
    root.render(null);
    await t.frame();
    root.render(React.createElement(App, {key:'restart'}));
    await t.browseTemplates(host);
    await t.waitFor(() => defaultField() && !host.querySelector('[aria-label="项目管理"]').disabled, 'Restart did not finish');
    button('管理模板库').click();
    await t.waitFor(manager, 'Manager missing after source cache failure');
    manager().querySelector('.template-source-summary').click();
    await t.waitFor(() => manager().textContent.includes('缓存不可用'), 'Missing cache warning');
    t.assert(localStorage.getItem(keys[2]) === sourceDefault && defaultField().value !== sourceDefault,
      'A temporary fallback overwrote the saved source default');
    button('立即同步', manager()).click();
    await t.waitFor(() => defaultField().value === sourceDefault, 'Sync did not restore the preferred source template');
    button('返回模板库', manager()).click();
    await t.waitFor(() => manager().querySelector('.template-manager-workspace'), 'Cannot return after sync');
    [...manager().querySelectorAll('.template-nav-item')].find(el => el.textContent.includes('我的 R2 胶片源')).click();
    await t.frame();
    // Star the synced template, then delete the source while keeping favorites as personal templates.
    manager().querySelector('.template-manager-row .template-card-fav').click();
    await t.frame();
    manager().querySelector('.template-source-summary').click();
    await t.waitFor(() => manager().querySelector('.template-sources-view'), 'Sources view did not reopen');
    manager().querySelector('button[aria-label="移除模板源 我的 R2 胶片源"]').click();
    await t.waitFor(() => manager().textContent.includes('转存为我的模板'), 'Keep favorites option missing on delete');
    button('确认移除', manager()).click();
    await t.waitFor(() => !manager().querySelector('[data-source-id]'), 'Source was not removed');

    button('返回模板库', manager()).click();
    await t.waitFor(() => manager().querySelector('.template-manager-workspace'), 'Did not return after delete');
    const personalNav = [...manager().querySelectorAll('.template-nav-item')].find(el => el.querySelector('span')?.textContent.trim() === '我的模板');
    personalNav.click();
    await t.frame();
    const personalRows = [...manager().querySelectorAll('.template-manager-row')];
    t.assert(personalRows.length === 1 && personalRows[0].textContent.includes('CDN 胶片宽幅'), 'Favorited template was not preserved as personal copy');

    return {
      sourceDefaultRecovered: true,
      mirrorConfigured: true,
      customSourceTestedAndSynced: true,
      syncedTemplateBrowsableBySource: true,
      favoritesPreservedOnSourceRemoval: true,
    };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    saved.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  }
})();
