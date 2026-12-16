// The batch action must copy the edited canvas, even when the saved template is stale.
(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const moduleUrl = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(moduleUrl('react'));
  const { default: { createRoot } } = await import(moduleUrl('react-dom_client'));
  const { createDefaultDocument } = await import('/src/editor-model.ts');
  const key = 'yingkuang-session-v2';
  const saved = localStorage.getItem(key);
  const source = t.withBrandFixture(createDefaultDocument());
  source.layers.find(layer => layer.id === 'brand').customValue = 'CURRENT UNSAVED';
  const other = t.withBrandFixture(createDefaultDocument());
  other.layers.find(layer => layer.id === 'brand').customValue = 'SECOND ORIGINAL';
  other.layers.find(layer => layer.id === 'brand').locked = true;
  other.layers.push({...other.layers[0],id:'target-only',name:'额外元素',locked:true});
  const crops={'first.jpg':{x:0,y:0,width:1,height:1,rotation:90},'second.jpg':{x:.1,y:.1,width:.8,height:.8,rotation:-90}};
  const overrides={'first.jpg':{iso:'ISO100'},'second.jpg':{iso:'ISO800'}};
  localStorage.setItem(key, JSON.stringify({
    paths: ['first.jpg', 'second.jpg'],
    activePath: 'first.jpg',
    checkedPaths: ['first.jpg', 'second.jpg'],
    documentsByPath: { 'first.jpg': source, 'second.jpg': other },
    activeTemplate: 'blur-bottom',
    templateIdsByPath:{'first.jpg':'blur-bottom','second.jpg':'solid-white'},
    cropsByPath:crops,overridesByPath:overrides,
  }));
  mockIPC((command, args) => command === 'inspect_images_resilient' ? {
    items: args.paths.map(path => ({
      id: path,
      path,
      fileName: path,
      width: 6000,
      height: 4000,
      megapixels: 24,
      thumbnailDataUrl: '/demo.jpg',
      metadata: {},
    })),
    failures: [],
  } : command==='load_editor_photo'?'/demo.jpg':undefined, { shouldMockEvents: true });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:1000';
  document.body.append(host);
  const root = createRoot(host);
  try {
    const { default: App } = await import(`/src/App.tsx?current-canvas-batch=${Date.now()}`);
    root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    await t.waitFor(() => host.querySelectorAll('.photo-row').length === 2, 'Two photos were not restored');
    const button=text=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()===text);
    t.assert(!button('应用画布'),'The duplicate canvas action is still visible');
    const action = host.querySelector('.library-batch-button');
    t.assert(action, 'Unified batch copy action is missing');
    const selectBrand = () => host.querySelector('[data-layer-id="brand"] .layer-main').click();
    const brandSelected = () => !!host.querySelector('[data-layer-id="brand"].selected');
    host.querySelector('#tab-watermark').click();await t.frame();selectBrand();await t.frame();
    t.assert(brandSelected(),'Source watermark was not selected before copying');
    action.click();
    await t.frame();
    t.assert(button('指定设置').getAttribute('aria-pressed')==='true','Opening copy settings unexpectedly replaces complete layouts by default');
    button('整套画布').click();await t.frame();
    t.assert(!host.querySelector('.batch-sync-fields')&&host.querySelector('.batch-copy-summary').textContent.includes('已锁定'),'Whole-canvas scope is unclear or still shows partial options');
    button('取消').click();await t.frame();
    t.assert(JSON.parse(localStorage.getItem(key)).documentsByPath['second.jpg'].layers.find(layer=>layer.id==='brand').customValue==='SECOND ORIGINAL','Cancel copied a whole canvas');
    action.click();await t.frame();button('整套画布').click();await t.frame();button('复制到 1 张照片').click();await t.frame();
    const sourceSelectionPreserved=brandSelected();
    const session = JSON.parse(localStorage.getItem(key));
    const first = session.documentsByPath['first.jpg'].layers.find(layer => layer.id === 'brand').customValue;
    const second = session.documentsByPath['second.jpg'].layers.find(layer => layer.id === 'brand').customValue;
    t.assert(first === 'CURRENT UNSAVED' && second === 'CURRENT UNSAVED',
      `Batch action copied a saved template instead of the canvas: ${first}, ${second}`);
    t.assert(JSON.stringify(session.documentsByPath['first.jpg'])===JSON.stringify(session.documentsByPath['second.jpg']),'Whole copy left extra/locked target elements or omitted current layout');
    t.assert(session.templateIdsByPath['second.jpg']==='blur-bottom','Whole copy did not use the source template');
    t.assert(JSON.stringify(session.cropsByPath)===JSON.stringify(crops)&&JSON.stringify(session.overridesByPath)===JSON.stringify(overrides),'Whole copy changed individual crops/rotations or manual values');
    const undo = host.querySelector('button[aria-label="撤销"]');
    t.assert(undo && !undo.disabled, 'Batch apply did not create an undo step');
    host.querySelectorAll('.photo-open-button')[1].click();
    await t.frame();
    undo.click();
    await t.frame();
    const undone = JSON.parse(localStorage.getItem(key));
    t.assert(undone.documentsByPath['first.jpg'].layers.find(layer => layer.id === 'brand').customValue === 'CURRENT UNSAVED', 'Undo changed the source document');
    t.assert(undone.documentsByPath['second.jpg'].layers.find(layer => layer.id === 'brand').customValue === 'SECOND ORIGINAL', 'Undo did not restore the second document after switching photos');
    t.assert(undone.templateIdsByPath['second.jpg']==='solid-white'&&undone.documentsByPath['second.jpg'].layers.some(layer=>layer.id==='target-only'&&layer.locked),'Undo lost target template or locked/extra elements');
    host.querySelector('button[aria-label="重做"]').click();
    await t.frame();
    const redone = JSON.parse(localStorage.getItem(key));
    t.assert(redone.documentsByPath['second.jpg'].layers.find(layer => layer.id === 'brand').customValue === 'CURRENT UNSAVED', 'Redo did not restore the batch operation');
    t.assert(redone.templateIdsByPath['second.jpg']==='blur-bottom'&&JSON.stringify(redone.cropsByPath)===JSON.stringify(crops),'Redo lost copied template or individual crops');
    host.querySelector('#tab-template').click();await t.frame();
    t.assert(host.querySelector('.template-photo-state').textContent.includes('已调整'),'Photo changes are not distinguished from saved template');
    const template=host.querySelector('.template-entry');
    template.querySelector('.template-batch-action').click();await t.frame();
    t.assert(host.querySelectorAll('.batch-template-dialog .batch-samples figure').length===2,'Template batch omitted target proofs');
    t.assert(host.querySelector('#batch-template-title').textContent.includes('2 张'),'Template batch scope is not explicit');
    button('取消').click();await t.frame();
    t.assert(JSON.parse(localStorage.getItem(key)).documentsByPath['first.jpg'].layers.some(layer=>layer.customValue==='CURRENT UNSAVED'),'Cancel replaced photo edits');
    template.querySelector('.template-batch-action').click();await t.frame();button('套用到 2 张照片').click();await t.frame();
    t.assert(host.querySelector('.template-photo-state').textContent.includes('当前模板'),'Freshly applied responsive template is incorrectly marked modified');
    const applied=JSON.parse(localStorage.getItem(key));
    t.assert(!applied.documentsByPath['first.jpg'].layers.some(layer=>layer.customValue==='CURRENT UNSAVED'),'Batch template did not replace the source layout');
    t.assert(JSON.stringify(applied.cropsByPath)===JSON.stringify(crops)&&JSON.stringify(applied.overridesByPath)===JSON.stringify(overrides),'Batch template changed crops or manual metadata');
    undo.click();await t.frame();
    t.assert(JSON.parse(localStorage.getItem(key)).documentsByPath['first.jpg'].layers.some(layer=>layer.customValue==='CURRENT UNSAVED'),'Batch template did not undo');
    host.querySelector('[aria-label="取消勾选 second.jpg"]').click();await t.frame();
    host.querySelector('#tab-watermark').click();await t.frame();selectBrand();await t.frame();
    const activeBefore=JSON.stringify(JSON.parse(localStorage.getItem(key)).documentsByPath['second.jpg']);
    t.assert(brandSelected(),'Current watermark was not selected before applying a template elsewhere');
    host.querySelector('#tab-template').click();await t.frame();
    host.querySelector('.template-entry .template-batch-action').click();await t.frame();button('套用到 1 张照片').click();await t.frame();
    host.querySelector('#tab-watermark').click();await t.frame();
    const activeSelectionPreserved=brandSelected();
    const after=JSON.parse(localStorage.getItem(key));
    t.assert(JSON.stringify(after.documentsByPath['second.jpg'])===activeBefore&&!after.documentsByPath['first.jpg'].layers.some(layer=>layer.customValue==='CURRENT UNSAVED'),'Applying to another photo changed the current photo or missed the target');
    t.assert(sourceSelectionPreserved&&activeSelectionPreserved,`Batch operations cleared the current watermark selection: canvas copy=${sourceSelectionPreserved}, template apply=${activeSelectionPreserved}`);
    undo.click();await t.frame();
    t.assert(brandSelected()&&JSON.parse(localStorage.getItem(key)).documentsByPath['first.jpg'].layers.some(layer=>layer.customValue==='CURRENT UNSAVED'),'Undo after applying to another photo lost the selection or edits');
    host.querySelector('button[aria-label="重做"]').click();await t.frame();
    const templateRedone=JSON.parse(localStorage.getItem(key));
    t.assert(brandSelected()&&JSON.stringify(templateRedone.documentsByPath['second.jpg'])===activeBefore&&templateRedone.templateIdsByPath['first.jpg']===after.templateIdsByPath['first.jpg']&&!templateRedone.documentsByPath['first.jpg'].layers.some(layer=>layer.customValue==='CURRENT UNSAVED'),'Redo lost the target template or changed the current photo and its selection');
    const chooseStep = async navigationKey => {
      host.querySelector('[aria-label="编辑历史"]').click();
      await t.frame();
      const current = host.querySelector('.history-list button[aria-current="step"]');
      t.assert(current && host.querySelectorAll('.history-list button').length >= 3, 'Incomplete edit timeline');
      current.dispatchEvent(new KeyboardEvent('keydown',{key:navigationKey,bubbles:true,cancelable:true}));
      await t.frame();
      button('恢复到此步').click();
      await t.frame();
      return JSON.parse(localStorage.getItem(key));
    };
    const start = await chooseStep('Home');
    t.assert(start.documentsByPath['second.jpg'].layers.some(layer=>layer.customValue==='SECOND ORIGINAL'), 'Jump did not recover both batch targets');
    const end = await chooseStep('End');
    t.assert(JSON.stringify(end.documentsByPath)===JSON.stringify(templateRedone.documentsByPath) &&
      JSON.stringify(end.templateIdsByPath)===JSON.stringify(templateRedone.templateIdsByPath), 'Jump forward lost intermediate edits');
    return { historyJump:true, unifiedEntry:true, copiedCurrentCanvas: true, targets: 1, replacesLockedAndExtra:true,cropsAndManualValuesPreserved:true,undoAfterPhotoSwitch: true, redoBatch: true, selectionPreservedWhenEditingOtherPhotos:true };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    if (saved === null) localStorage.removeItem(key); else localStorage.setItem(key, saved);
  }
})();
