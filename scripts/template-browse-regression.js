(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource('react'));
  const { default: { createRoot } } = await import(resource('react-dom_client'));
  const { builtInTemplates } = await import('/src/builtin-template-catalog.ts');
  const bundled = builtInTemplates();
  const retiredOrgKey = 'yingkuang-template-organization-v1';
  const prefsKey = 'yingkuang-template-prefs-v2';
  const sessionKey = 'yingkuang-session-v2';
  const templatesKey = 'yingkuang-templates-v3';
  const saved = [retiredOrgKey, prefsKey, sessionKey, templatesKey].map(key => [key, localStorage.getItem(key)]);
  // Retired preferences, including damaged records, must never affect browsing.
  localStorage.setItem(retiredOrgKey, '{broken');
  localStorage.removeItem(prefsKey);
  localStorage.removeItem(templatesKey);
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
  const navButton = (label, scope = manager()) => [...scope.querySelectorAll('.template-nav-item')].find(node => node.querySelector('span')?.textContent.trim() === label);
  const rows = () => [...manager().querySelectorAll('.template-manager-row')];
  const checkGallery = () => {
    const cards = rows();
    const first = cards[0].getBoundingClientRect();
    const topRow = cards.filter(card => Math.abs(card.getBoundingClientRect().top - first.top) < 1);
    const gallery = manager().querySelector('.template-manager-list');
    t.near(topRow.at(-1).getBoundingClientRect().right, gallery.getBoundingClientRect().right,
      'Template row did not fill the available width', topRow.length + 1);
    const expectedHeight = cards[0].querySelector('.template-card-stage').offsetHeight;
    for (const card of topRow) {
      const stage = card.querySelector('.template-card-stage');
      const preview = stage.querySelector('.template-preview');
      t.near(preview.clientWidth, card.clientWidth, 'Gallery preview is inset horizontally', 1);
      t.near(preview.clientHeight, stage.clientHeight, 'Gallery preview is inset vertically', 1);
      t.near(stage.offsetHeight, expectedHeight, 'Gallery frame heights differ', 2);
      for (const element of [stage, preview]) {
        t.assert(getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)', 'Gallery added a backdrop');
        t.assert(getComputedStyle(element).borderRadius === '0px', 'Gallery clipped the frame corners');
      }
      const image = preview.querySelector('img');
      if (image?.naturalWidth) {
        t.near(image.clientWidth, stage.clientWidth, 'Extra space beside gallery frame', 1);
        t.near(stage.clientHeight, stage.clientWidth * image.naturalHeight / image.naturalWidth,
          'Gallery changed the frame ratio', 2);
      }
    }
  };
  const orientation = async (scope, portrait) => {
    await t.waitFor(() => {
      const image = scope.querySelector('.template-preview img');
      return image?.naturalWidth && (portrait ? image.naturalHeight > image.naturalWidth : image.naturalWidth > image.naturalHeight);
    }, 'Preview did not follow the current photo orientation');
  };
  const checkSidebarPreview = (sidebar) => {
    const image = sidebar.querySelector('.template-preview img');
    const preview = image.closest('.template-preview');
    t.near(image.offsetWidth, preview.clientWidth, 'Extra space beside the frame', 1);
    t.near(preview.clientHeight, preview.clientWidth * image.naturalHeight / image.naturalWidth,
      'Frame preview ratio changed', 2);
    t.assert(getComputedStyle(preview).borderRadius === '0px'
      && getComputedStyle(image.closest('.template-card')).borderRadius === '0px', 'Template corners are rounded');
    if (!sidebar.querySelector('.template-rows')) {
      t.near(preview.offsetWidth, image.closest('.template-card').clientWidth, 'Grid frame is inset', 1);
      // Include deferred previews. Offscreen cards must already have their final dimensions.
      const cards = sidebar.querySelectorAll('.template-card');
      let paired = 0;
      for (let i = 0; i + 1 < cards.length; i += 2) {
        const left = cards[i], right = cards[i + 1];
        if (left.parentElement.offsetTop !== right.parentElement.offsetTop) continue;
        paired++;
        t.near(left.querySelector('.template-preview').offsetHeight, right.querySelector('.template-preview').offsetHeight,
          'Uneven preview heights at ' + left.textContent, 1);
        t.near(left.querySelector('.template-card-copy').offsetTop, right.querySelector('.template-card-copy').offsetTop,
          'Uneven label positions at ' + left.textContent, 1);
      }
      t.assert(paired > 0, 'Default sidebar lost the two-column preview layout');
      if (cards.length % 2) {
        const last = cards[cards.length - 1];
        t.near(last.offsetWidth, (cards[0].offsetWidth + cards[1].offsetWidth) / 2, 'Last frame fills the row', 1);
      }
    }
  };
  try {
    const { default: App } = await import(`/src/App.tsx?browse=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(() => host.querySelector('.design-canvas') && !host.querySelector('[aria-label="项目管理"]').disabled, 'Template browser project not ready');
    const docs = JSON.stringify(JSON.parse(localStorage.getItem(sessionKey)).documentsByPath);
    await t.browseTemplates(host);
    const sidebar = host.querySelector('.template-section');
    t.assert(!sidebar.querySelector('[role="alert"]'), 'Retired preferences blocked browsing');
    t.assert(!sidebar.querySelector('[aria-label="重新加载模板预览"]'), 'Normal browsing shows retry control');
    const count = sidebar.querySelectorAll('.template-list .template-card').length;
    t.assert(count > 0, 'Template sidebar is empty');
    t.assert(!host.querySelector('.header-actions').textContent.includes('模板库'), 'Duplicate header entry remains');
    await orientation(sidebar, false);
    checkSidebarPreview(sidebar);
    // Match the native package check: every preview is available when scrolled
    // into view, even though the complete gallery need not be resident at once.
    for (const card of sidebar.querySelectorAll('.template-list .template-card')) {
      card.scrollIntoView({block: 'nearest', behavior: 'instant'});
      await t.waitFor(() => card.querySelector('.template-preview img')?.naturalWidth, 'Missing preview: ' + card.textContent);
    }
    sidebar.querySelector('.template-list').scrollTo({top: 0, behavior: 'instant'});
    await t.waitFor(() => sidebar.querySelector('.template-card')?.querySelector('img')?.naturalWidth, 'First preview did not reload');
    sidebar.querySelector('.template-view').click(); await t.frame();
    await orientation(sidebar, false);
    checkSidebarPreview(sidebar);
    sidebar.querySelector('.template-view').click(); await t.frame();

    // Search includes the second line of a grid label and composes with the style filter.
    const sidebarSearch = sidebar.querySelector('input[aria-label="筛选模板"]');
    const sidebarStyle = sidebar.querySelector('select[aria-label="模板风格分类"]');
    const resultCount = () => parseInt(sidebar.querySelector('.template-count').textContent, 10);
    t.change(sidebarSearch, '松下'); await t.frame();
    t.assert(resultCount() === 4, 'LUMIX layouts are missing in the sidebar');
    t.change(sidebarSearch, '双栏参数'); await t.frame();
    const matches = [...sidebar.querySelectorAll('.template-card-copy')];
    t.assert(resultCount() === 2 && ['经典底栏', '镜语'].every(name => matches.some(card =>
      card.querySelector('strong').textContent === name && card.querySelector('small').textContent === '双栏参数')),
      'Grid subtitle search must show both matching official templates');
    sidebarStyle.value = 'blur';
    sidebarStyle.dispatchEvent(new Event('change', { bubbles: true })); await t.frame();
    t.assert(resultCount() === 0 && sidebar.querySelector('.template-browser-empty'), 'Sidebar filters did not compose');
    button('清除筛选', sidebar).click(); await t.frame();
    t.assert(resultCount() === count && !sidebarSearch.value && sidebarStyle.value === 'all', 'Sidebar reset lost templates');

    // Default template chosen in sidebar menu remains intact across manager visits.
    const defaultField = host.querySelector('select[aria-label="新照片使用模板"]');
    const nextDefault = [...defaultField.options].find(option => option.value !== defaultField.value).value;
    defaultField.value = nextDefault; defaultField.dispatchEvent(new Event('change', { bubbles: true })); await t.frame();
    const library = localStorage.getItem(templatesKey);

    // Open studio three-pane TemplateManager.
    button('管理模板库').click();
    await t.waitFor(manager, 'Manager missing');
    t.assert(manager().querySelector('.template-update-panel').hidden, 'Update details start expanded');
    t.assert(!manager().querySelector('.template-more-menu').open, 'Backup menu starts expanded');
    t.assert(manager().querySelector('.template-detail-pane'), 'Detail inspector pane missing');
    t.assert(defaultField.value === nextDefault, 'Opening manager changed the import default');
    t.assert(rows().length === count, 'Manager hides templates shown in the sidebar');

    // Source filtering in left navigation rail.
    navButton('官方模板').click(); await t.frame();
    const officialCount = rows().length;
    t.assert(officialCount === bundled.length && rows().every(row => row.textContent.includes('官方模板')), 'Official source filter failed');
    t.assert(!manager().textContent.includes('精选扩展库'), 'Retired source remains in the manager');
    const tagSearch = manager().querySelector('input[aria-label="搜索模板"]');
    t.change(tagSearch, '精选'); await t.frame();
    t.assert(rows().length === bundled.filter(t => t.tags?.includes('精选')).length, 'Featured tag should narrow the official catalog');
    t.change(tagSearch, '松下'); await t.frame();
    t.assert(rows().length === 4 && rows().every(row => row.textContent.includes('官方模板')), 'LUMIX source mismatch');
    t.change(tagSearch, ''); await t.frame();
    navButton('我的模板').click(); await t.frame();
    const personalCount = rows().length;
    t.assert(rows().every(row => row.textContent.includes('自定义模板')), 'Personal source filter failed');
    if (!personalCount) t.assert(manager().textContent.includes('还没有个人模板'), 'Personal empty state has no next step');
    t.assert(officialCount + personalCount === count, 'Source filters lost templates');
    navButton('全部').click(); await t.frame();
    t.assert(rows().length === count, 'All templates did not return');

    // Category filter & search.
    navButton('模糊光影').click(); await t.frame();
    const blurCount = rows().length;
    t.assert(blurCount > 0 && blurCount < count, 'Category filter did not narrow results');
    navButton('全部风格').click(); await t.frame();
    t.assert(rows().length === count, 'Resetting category did not restore all templates');

    const search = manager().querySelector('input[aria-label="搜索模板"]');
    t.change(search, '素白'); await t.frame();
    t.assert(rows().length === 2 && ['solid-white', 'wm-001'].every(id => rows().some(row => row.dataset.templateId === id)),
      'Search did not find both white-frame layouts');
    for (const query of ['摄影水印', '无参数']) {
      t.change(search, query); await t.frame();
      const expected = bundled.filter(template => template.tags?.includes(query));
      t.assert(expected.length > 0 && rows().length === expected.length &&
        expected.every(item => rows().some(row => row.dataset.templateId === item.id)), 'Missing official collection '+query);
    }
    t.change(search, '纯白相框'); await t.frame();
    t.assert(rows().length === 2, 'Original white-frame search no longer finds both layouts');
    t.change(search, '色卡'); await t.frame();
    t.assert(rows().length >= 4 && rows().length < count, 'Curated tag/title search did not filter templates');
    manager().querySelector('[aria-label="清空搜索"]').click(); await t.frame();
    t.assert(rows().length === count, 'Clearing search did not restore all templates');

    // Grid / list view switch & favorites.
    manager().querySelector('[aria-label="列表视图"]').click(); await t.frame();
    t.assert(manager().querySelector('.template-manager-list.is-list'), 'List view did not activate');
    manager().querySelector('[aria-label="网格视图"]').click(); await t.frame();
    t.assert(manager().querySelector('.template-manager-list.is-grid'), 'Grid view did not reactivate');

    const firstRow = rows()[0];
    const favBtn = firstRow.querySelector('.template-card-fav');
    favBtn.click(); await t.frame();
    navButton('我的收藏').click(); await t.frame();
    t.assert(rows().length === 1, 'Favorites filter did not show starred template');
    rows()[0].querySelector('.template-card-fav').click(); await t.frame();
    navButton('全部').click(); await t.frame();

    // Inspector orientation & sample switching does not mutate workspace documents.
    const detailStage = manager().querySelector('.template-detail-canvas');
    button('竖图', manager().querySelector('.template-orient-toggle')).click();
    await orientation(detailStage, true);
    detailStage.focus();
    detailStage.click();
    await t.waitFor(() => manager().querySelector('.template-expanded-preview img')?.naturalWidth, 'Missing expanded preview');
    const expanded = manager().querySelector('.template-expanded-preview img');
    t.assert(expanded.naturalHeight > expanded.naturalWidth && expanded.height > detailStage.clientHeight, 'Expanded preview lost orientation or size');
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await t.frame();
    t.assert(manager() && !manager().querySelector('.template-expanded-preview') && document.activeElement === detailStage, 'Closing the preview lost focus or closed the manager');
    button('横图', manager().querySelector('.template-orient-toggle')).click();
    await orientation(detailStage, false);
    button('自动', manager().querySelector('.template-orient-toggle')).click();

    await orientation(manager().querySelector('.template-manager-list'), false);
    checkGallery();
    manager().querySelector('[aria-label="关闭模板库"]').click(); await t.frame();

    // Switching to portrait photo updates previews automatically.
    host.querySelector('[aria-label="预览 b.jpg"]').click(); await t.frame();
    await orientation(sidebar, true);
    checkSidebarPreview(sidebar);
    // A wide fixed frame beside a portrait would squeeze the star and batch buttons together.
    const wide = [...sidebar.querySelectorAll('.template-entry')].find(entry => entry.textContent.includes('宽幅 16:9'));
    const star = wide.querySelector('.template-fav-action');
    star.focus(); star.click(); await t.frame();
    t.assert(document.activeElement === star && sidebar.querySelector('.template-entry') === wide,
      'Favoriting across rows lost keyboard focus');
    const portrait = wide.nextElementSibling;
    t.assert(portrait.offsetTop > wide.offsetTop && portrait.offsetWidth >= 62,
      'Wide/portrait pair left insufficient space for both actions');
    star.click(); await t.frame();
    button('管理模板库').click(); await t.waitFor(manager, 'Manager did not reopen');
    await orientation(manager().querySelector('.template-manager-list'), true);
    checkGallery();
    // Verify partial apply actions exist in detail inspector without mutating workspace during browsing.
    t.assert(button('仅套用相框', manager()) && button('仅套用水印', manager()), 'Partial apply buttons missing from inspector');
    t.assert(defaultField.value === nextDefault, 'Browsing another photo changed the import default');
    t.assert(JSON.stringify(JSON.parse(localStorage.getItem(sessionKey)).documentsByPath) === docs && localStorage.getItem(templatesKey) === library, 'Browsing modified photo or template documents');
    t.assert(localStorage.getItem(retiredOrgKey) === '{broken', 'Browsing rewrote retired preferences');
    return {
      threePaneStudio: true,
      sidebarSearchAndStyle: true,
      justifiedPreviews: true,
      officialTemplates: officialCount, featuredTag: true,
      sourceAndCategoryFilters: true,
      searchAndViewToggle: true,
      favoritesRoundTrip: true,
      inspectorOrientationPreview: true,
      partialApplyControlsPresent: true,
      automaticPhotoOrientation: true,
      retiredPreferencesIgnored: true,
      documentsUnmodified: true,
    };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    saved.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  }
})();
