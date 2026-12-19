(async () => {
  const { assert, context, frame, waitFor } = await import('/scripts/konva-test-utils.js');
  // Earlier native mocks leave an empty internal object; this is a browser
  // fixture. Use the app's exact Vite URL to share its module instance under HMR.
  if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke !== 'function') delete window.__TAURI_INTERNALS__;
  const libraryUrl = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname === '/src/font-library.ts').name;
  const library = await import(libraryUrl);
  const { stage } = await context();
  for (const font of library.builtinFonts) {
    try { await library.ensureFontsLoaded([font.value]); }
    catch (error) { throw new Error(`${font.family} failed to load: ${error}`); }
  }
  assert(library.systemFonts.length === 0, 'Watermark fonts must not depend on system fonts');
  for (const name of ['Inter','JetBrains Mono','Outfit','Antonio','Space Mono','Roboto Condensed']) {
    const runs = library.previewFontRuns(name, '曝光补偿 -1.33 EV');
    assert(runs[0].family==='Noto Sans SC', name+' did not use the bundled Chinese sans');
    assert(!library.missingFontCharacters(name,'摄影师 α7S II 1/60s').length, name+' lost device label coverage');
  }
  for (const name of ['Cinzel','Instrument Serif','Cormorant Garamond']) {
    const runs = library.previewFontRuns(name, '影像档案 2026');
    assert(runs[0].family==='Noto Serif SC', name+' lost Chinese serif fallback');
  }
  for (const name of ['Noto Serif SC','Noto Sans SC','Roboto Condensed']) {
    assert(library.missingFontCharacters(name,'姓名龘').join('')==='龘', 'Unsupported name was silently replaced');
  }
  for(const name of ['Allura','Caveat','Sacramento']){
    const runs=library.previewFontRuns(name,'Summer 摄影');
    assert(runs[0].family===name && runs.at(-1).family==='Long Cang','Mixed handwriting lost its offline faces');
  }
  assert(library.previewFontFamily('Unknown saved family, sans-serif').startsWith('Yingkuang Inter'), 'Missing family did not resolve offline');
  const catalog = (await import('/src/font-catalog.json')).default;
  assert(JSON.stringify(library.builtinFonts.map(font => font.family)) === JSON.stringify(catalog.map(font => font.family)),
    'Offline font families must match the bundled catalog');
  for (const font of library.builtinFonts) assert(document.fonts.check(`400 32px ${library.previewFontFamily(font.value)}`), `${font.family} did not load offline`);
  assert(library.previewFontFamily('monospace').startsWith('Yingkuang Space Mono'), 'Generic monospace must resolve to bundled Space Mono');
  document.querySelector('#tab-watermark').click(); await frame();
  document.querySelector('.layer-visibility[aria-label^="隐藏"]').closest('.layer-row').querySelector('.layer-main').click(); await frame();
  const fontSelect = () => document.querySelector('select[aria-label="字体"]');
  await waitFor(() => fontSelect() && !document.querySelector('.font-import-button').disabled, 'Font picker not ready');
  const select = value => { fontSelect().value = value; fontSelect().dispatchEvent(new Event('change', { bubbles: true })); };
  const initial = fontSelect().value;
  const chosen = library.builtinFonts.find(font => font.family === 'Cormorant Garamond');
  select(chosen.value); await frame();
  await waitFor(() => stage.findOne('.watermark-layer').findOne('Text').fontFamily() === library.previewFontFamily(chosen.value), 'Canvas font did not change');
  document.querySelector('button[aria-label="撤销"]').click(); await frame();
  assert(fontSelect().value === initial, 'Font choice did not undo');
  const input = document.querySelector('input[aria-label="导入字体文件"]');
  const bytes = await (await fetch('/fonts/spacemono/SpaceMono-Regular.ttf')).arrayBuffer();
  const expectedFamily='YingkuangFont'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(value=>value.toString(16).padStart(2,'0')).join('');
  const previousFamilies=new Set(library.fontSnapshot().fonts.map(font=>font.family));
  const expectedCount=previousFamilies.size+(previousFamilies.has(expectedFamily)?0:1);
  const files = new DataTransfer();
  files.items.add(new File([new Uint8Array([0, 1, 0, 0, 1, 2])], 'Broken.TTF'));
  files.items.add(new File([bytes], 'My Caption.TTF'));
  input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(() => !document.querySelector('.font-import-button').disabled, 'Font import did not finish', 10000);
  assert(document.querySelector('.font-feedback[role="alert"]')?.textContent.includes('Broken.TTF'), 'Invalid font needs an actionable error');
  assert(fontSelect().value === initial, 'Import changed the current layer without a font choice');
  assert(library.fontSnapshot().fonts.length === expectedCount && library.fontSnapshot().fonts.some(font=>font.family===expectedFamily) && [...previousFamilies].every(family=>library.fontSnapshot().fonts.some(font=>font.family===family)), 'Good font was lost after an invalid file: ' + JSON.stringify(library.fontSnapshot()) + ' / ' + document.querySelector('.font-feedback')?.textContent);
  const imported = library.fontSnapshot().fonts.find(font=>font.family===expectedFamily);
  select(imported.value); await frame();
  await waitFor(() => stage.findOne('.watermark-layer').findOne('Text').fontFamily() === library.previewFontFamily(imported.value), 'Imported font not applied to canvas');
  const duplicate = new DataTransfer(); duplicate.items.add(new File([bytes], 'Renamed.otf'));
  input.files = duplicate.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(() => !document.querySelector('.font-import-button').disabled, 'Duplicate import did not finish');
  assert(library.fontSnapshot().fonts.length === expectedCount, 'Renamed identical bytes duplicated the font');
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('yingkuang-fonts-v1', 1);
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  const stored = await new Promise((resolve, reject) => {
    const request = db.transaction('fonts').objectStore('fonts').getAll();
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  }); db.close();
  assert(stored.length === expectedCount && stored.find(font=>font.family===expectedFamily)?.data.byteLength === bytes.byteLength, 'Font bytes were not persisted');
  const fresh = await import('/src/font-library.ts?font-restart-regression');
  await fresh.ensureFontsLoaded([imported.value]);
  assert(fresh.fontSnapshot().fonts.some(font => font.value === imported.value), 'A fresh library did not restore the imported font');
  // Restore the initial design so later browser checks start from its baseline.
  select(initial); await frame();
  return { offlineFamilies: library.builtinFonts.length, builtinChoiceUndo: true, importedCanvasFont: true, invalidFileRecovery: true, duplicateDeduplication: true, persistedFontBytes: bytes.byteLength, freshLibraryRestore: true };
})();
