(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { studioFixture } = await import('/scripts/studio-test-utils.js');
  const { q, all, button, click, press, stored, restart, cleanup } = await studioFixture(18);
  const byLabel = name => q('[aria-label="' + name + '"]');
  const box = selector => q(selector).getBoundingClientRect();
  const prefs = () => JSON.parse(localStorage.getItem('yingkuang-ui-preferences-v1'));
  const option = (layout, group = '.strip-layout-menu') =>
    q(group + ' [data-strip-layout="' + layout + '"]').closest('button');
  const check = layout => {
    const bench = box('.workbench');
    const strip = box('.photo-filmstrip');
    const canvas = box('.editor-panel');
    const inspector = box('.inspector-panel,.collapsed-inspector');
    const extendsLeft = ['full', 'left'].includes(layout);
    const extendsRight = ['full', 'right'].includes(layout);
    t.near(strip.left, extendsLeft ? bench.left : canvas.left, 'Wrong left edge for ' + layout, 1);
    t.near(strip.right, extendsRight ? bench.right : canvas.right, 'Wrong right edge for ' + layout, 1);
    t.near(strip.top, canvas.bottom, 'Canvas overlap', 1);
    t.near(inspector.bottom, extendsRight ? strip.top : bench.bottom, 'Inspector overlap', 1);
    if (q('.watermark-panel'))
      t.near(box('.watermark-panel').bottom, extendsLeft ? strip.top : bench.bottom, 'Library overlap', 1);
    t.assert(box('.strip-command').right <= innerWidth + 1, 'Commands escape viewport');
    if (!q('.filmstrip-body').hidden) {
      const marker = box('.strip-cursor');
      const thumb = box('.photo-row.active img');
      t.assert(marker.left >= strip.left && marker.right <= strip.right + 1, 'Lost current thumbnail');
      t.assert(marker.top < thumb.top && marker.bottom > thumb.bottom, 'Cursor does not enclose image');
    }
  };
  const choose = async layout => {
    await click(byLabel('胶片栏布局'));
    const popup = box('.strip-layout-menu .photo-action-options');
    t.assert(popup.left >= 0 && popup.right <= innerWidth && popup.top >= 0, 'Layout menu clipped');
    await click(option(layout));
    await t.frame();
    check(layout);
    t.assert(!q('.strip-layout-menu').open && prefs().filmstripLayout === layout, 'Quick choice not saved');
  };
  try {
    await click(byLabel('展开左侧面板'));
    await press(q('.photo-open-button'), 'End');
    const original = JSON.stringify(stored().documentsByPath);
    const selected = JSON.stringify(stored().checkedPaths);
    check('canvas');
    for (const layout of ['left', 'right', 'full', 'canvas', 'full']) await choose(layout);
    await click(byLabel('收起胶片栏'));
    check('canvas');
    await click(byLabel('展开胶片栏'));
    await t.frame();
    check('full');
    const current = q('.photo-row.active .photo-open-button');
    const list = q('.photo-list');
    list.scrollLeft = 0;
    await press(q('.design-canvas'), '.');
    await t.waitFor(() => document.activeElement === current && list.scrollLeft > 0, 'Shortcut missed last photo');
    await click(byLabel('收起胶片栏'));
    await press(q('.design-canvas'), '。');
    await t.waitFor(() => !q('.filmstrip-body').hidden && document.activeElement === current, 'Shortcut did not unfold and focus strip');
    check('full');
    await click(byLabel('界面设置'));
    await click(option('right', '.interface-settings-dialog'));
    await t.frame();
    check('right');
    t.assert(prefs().filmstripLayout === 'full', 'Preview leaked into saved preferences');
    await click(button('取消', q('.interface-settings-dialog')));
    check('full');
    await click(byLabel('界面设置'));
    await click(option('left', '.interface-settings-dialog'));
    await click(button('保存界面设置'));
    await restart();
    await t.frame();
    check('left');
    const trigger = byLabel('胶片栏布局');
    await press(trigger, 'ArrowDown');
    await press(document.activeElement, 'ArrowRight');
    t.assert(document.activeElement === option('left'), 'Keyboard cannot move between layouts');
    await press(document.activeElement, 'Escape');
    t.assert(document.activeElement === trigger && !q('.strip-layout-menu').open, 'Escape lost focus');
    await choose('full');
    await press(byLabel('胶片栏高度'), 'Home');
    await t.frame();
    check('full');
    t.assert(!q('.photo-row-copy').getClientRects().length, 'Compact strip should only show photos');
    await press(byLabel('胶片栏高度'), 'End');
    await t.frame();
    check('full');
    const first = all('.photo-row')[0];
    t.assert(first.querySelector('img').getBoundingClientRect().bottom <=
      first.querySelector('.photo-row-copy').getBoundingClientRect().top, 'Caption covers image');
    await click(byLabel('收起属性侧栏'));
    check('full');
    await click(byLabel('展开属性侧栏'));
    await click(q('button.view-switch'));
    check('canvas');
    await click(q('button.view-switch'));
    await t.frame();
    check('full');
    await click(byLabel('专注编辑'));
    check('canvas');
    await click(byLabel('专注编辑'));
    await t.frame();
    check('full');
    t.assert(JSON.stringify(stored().documentsByPath) === original &&
      JSON.stringify(stored().checkedPaths) === selected, 'Layout changed photos or checks');
    return { fourLayouts: true, edges: true, collapse: true, previewCancelAndSave: true, restart: true };
  } finally { cleanup(); }
})()
