(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const { mockIPC, clearMocks } = await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource = name => performance.getEntriesByType('resource').find(entry => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource('react'));
  const { default: { createRoot } } = await import(resource('react-dom_client'));
  const { createDefaultDocument, builtInTemplates } = await import('/src/editor-model.ts');
  const { createPhotoProject, parsePhotoProject, projectDigest } = await import('/src/project-files.ts');
  const keys = ['yingkuang-session-v2', 'yingkuang-recent-projects-v1', 'yingkuang-templates-v3', 'yingkuang-default-template-v1'];
  const original = keys.map(key => [key, localStorage.getItem(key)]);
  const fileA = '/projects/A.yingkuang.json', fileB = '/projects/B.yingkuang.json', fileC = '/projects/C.yingkuang.json';
  const missingFile = '/projects/missing.yingkuang.json', newFile = '/projects/resaved.yingkuang.json';
  const path = '/photos/keep.jpg', missing = '/photos/missing.jpg', template = builtInTemplates()[0];
  const design = createDefaultDocument(); delete design.distributions; delete design.alignments;
  design.layers = [{ ...design.layers[0], id: 'keep-caption', name: '保留的文字', source: 'custom', customValue: '保留当前编辑', region: 'canvas', visible: true, locked: false }];
  const initial = {
    paths: [path, missing], activePath: path, checkedPaths: [path, missing],
    documentsByPath: { [path]: design, [missing]: design }, overridesByPath: { [path]: { camera: '手动相机' } },
    cropsByPath: { [path]: { x: .1, y: .1, width: .8, height: .8, rotation: 90 } },
    dimensionsByPath: { [path]: { width: 600, height: 400 }, [missing]: { width: 600, height: 400 } },
    templateIdsByPath: { [path]: template.id, [missing]: template.id },
    templateSnapshots: { baseline: template }, templateSnapshotByPath: { [path]: 'baseline', [missing]: 'baseline' },
    projectInfo: { id: 'project-a', name: '项目 A', path: fileA },
  };
  const disk = new Map([
    [fileA, JSON.stringify(createPhotoProject(initial, '项目 A', 'project-a'))],
    [fileB, JSON.stringify(createPhotoProject({ paths: [] }, '项目 B', 'project-b'))],
    [fileC, JSON.stringify(createPhotoProject({ paths: [] }, '项目 C', 'project-c'))],
  ]);
  localStorage.setItem(keys[0], JSON.stringify(initial));
  localStorage.setItem(keys[1], JSON.stringify([
    { path: fileA, name: '项目 A', openedAt: 4 }, { path: fileB, name: '项目 B', openedAt: 3 },
    { path: fileC, name: '项目 C', openedAt: 2 }, { path: missingFile, name: '失效项目', openedAt: 1 },
  ]));
  let failDelete = false, holdDelete = false, releaseDelete, savePath = null;
  const deletions = [], writes = [], saveChoices = [];
  mockIPC((command, args) => {
    if (command === 'list_fonts') return { fonts: [], errors: [] };
    if (command === 'inspect_images_resilient') return {
      items: args.paths.filter(path => path !== missing).map(path => ({ id: path, path, fileName: path.split('/').pop(), width: 600, height: 400, megapixels: .24, thumbnailDataUrl: '/demo.jpg', metadata: {} })),
      failures: args.paths.filter(path => path === missing).map(path => ({ path, reason: 'Moved' })),
    };
    if (command === 'load_editor_photo') return '/demo.jpg';
    if (command === 'delete_project_file') {
      deletions.push(args);
      if (failDelete) throw new Error('Test access denied');
      const remove = () => ({ deleted: disk.delete(args.path), currentProject: args.currentPath === args.path });
      if (holdDelete) return new Promise(resolve => { releaseDelete = () => resolve(remove()); });
      return remove();
    }
    if (command === 'plugin:dialog|save') { saveChoices.push(args); return savePath; }
    if (command === 'write_project_file') { parsePhotoProject(args.content); writes.push(args.path); disk.set(args.path, args.content); return; }
  }, { shouldMockEvents: true });
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0;z-index:2500'; document.body.append(host);
  let root = createRoot(host);
  const button = text => [...host.querySelectorAll('button')].find(item => item.textContent.trim() === text);
  const session = () => JSON.parse(localStorage.getItem(keys[0]));
  const recent = () => JSON.parse(localStorage.getItem(keys[1]));
  const decision = () => host.querySelector('.project-delete-dialog');
  const manager = async () => { host.querySelector('[aria-label="项目管理"]').click(); await t.waitFor(() => host.querySelector('.project-dialog'), 'Project manager missing'); };
  const menu = async label => {
    const trigger=host.querySelector(`summary[aria-label="${label}"]`);trigger.focus();trigger.click();await t.frame();
    const details=trigger.closest('details');t.assert(details.open,'Project menu did not open');
    const bounds=details.querySelector('.project-menu-options').getBoundingClientRect();
    t.assert(bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight,'Project menu overflows the window');
    return trigger;
  };
  const request = async name => { await menu(`项目操作 ${name}`);host.querySelector(`[aria-label="删除项目文件 ${name}"]`).click(); await t.waitFor(decision, 'Delete confirmation missing'); };
  const requestCurrent = async () => { await menu('当前项目更多操作');host.querySelector('[aria-label="删除当前项目文件"]').click(); await t.waitFor(decision, 'Current project delete confirmation missing'); };
  const finishDelete = async () => { await t.waitFor(() => !decision() && host.querySelector('.project-dialog').getAttribute('aria-busy') === 'false', 'Delete did not finish'); };
  try {
    const { default: App } = await import(`/src/App.tsx?project-delete=${Date.now()}`);
    const render = () => root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
    render(); await t.waitFor(() => host.querySelector('.design-canvas') && !host.querySelector('[aria-label="项目管理"]').disabled, 'Delete fixture not ready');
    host.querySelector('#tab-watermark').click(); await t.frame();
    host.querySelector('[aria-label="选择图层 保留的文字"]').click(); await t.frame();
    const ctx = await t.context(host); ctx.viewport.focus(); ctx.viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); await t.frame();
    const editedX = session().documentsByPath[path].layers[0].x;
    t.assert(editedX !== design.layers[0].x, 'Fixture failed to create an undoable edit');
    const before = await projectDigest(session()), beforeSession = localStorage.getItem(keys[0]);
    await manager();
    const currentRow=host.querySelector('[aria-label="打开最近项目 项目 A"]').closest('.recent-project-row');
    t.assert(currentRow.textContent.includes('当前项目')&&!currentRow.querySelector('.project-delete-action'),'Current project has duplicate delete entries');
    t.assert(button('保存项目').getClientRects().length&&button('另存项目').getClientRects().length&&button('打开项目文件').getClientRects().length,'Frequent project actions are hidden in a menu');
    let trigger=await menu('项目操作 项目 C');
    trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));await t.frame();
    t.assert(document.activeElement===host.querySelector('[aria-label="从最近列表移除 项目 C"]'),'Menu arrow navigation did not focus the first action');
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();
    t.assert(!trigger.closest('details').open&&document.activeElement===trigger&&host.querySelector('.project-dialog'),'Escape did not close only the menu and return focus');
    await menu('项目操作 项目 C');host.querySelector('[aria-label="项目名称"]').focus();await t.frame();
    t.assert(!trigger.closest('details').open,'Focus outside left a stale project menu open');
    await menu('项目操作 项目 C');trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));await t.frame();
    host.querySelector('.project-section-heading h3').dispatchEvent(new Event('pointerdown',{bubbles:true}));await t.frame();
    t.assert(!trigger.closest('details').open&&document.activeElement===trigger,'Clicking empty space left focus in a hidden menu');
    await menu('项目操作 项目 C');await menu('当前项目更多操作');
    t.assert(host.querySelectorAll('.project-menu[open]').length===1,'Project menus are not exclusive');
    host.querySelector('[aria-label="项目名称"]').dispatchEvent(new Event('pointerdown',{bubbles:true}));await t.frame();
    t.assert(!host.querySelector('.project-menu[open]'),'Click outside did not close the project menu');
    await menu('项目操作 项目 C');host.querySelector('[aria-label="从最近列表移除 项目 C"]').click(); await t.frame();
    t.assert(disk.has(fileC) && deletions.length === 0 && !recent().some(item => item.path === fileC), 'Removing a recent entry deleted a disk file');
    await request('项目 B');
    t.assert(deletions.length === 0 && disk.has(fileB), 'File deleted before confirmation');
    t.assert(decision().textContent.includes(fileB) && decision().textContent.includes('原图') && decision().textContent.includes('当前编辑内容'), 'Confirmation does not explain the exact target and retained data');
    t.assert(document.activeElement === button('取消删除'), 'Delete confirmation did not focus Cancel');
    button('取消删除').click(); await t.frame();
    t.assert(!decision() && deletions.length === 0 && localStorage.getItem(keys[0]) === beforeSession, 'Cancel changed the file or current edits');
    t.assert(document.activeElement===host.querySelector('summary[aria-label="项目操作 项目 B"]'),'Cancel did not return focus to the visible project menu trigger');
    await request('项目 B'); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await t.frame();
    t.assert(!decision() && host.querySelector('.project-dialog') && deletions.length === 0, 'Escape deleted the file or closed the project manager');
    await request('项目 B'); failDelete = true; host.querySelector('[aria-label="确认删除项目文件"]').click();
    await t.waitFor(() => decision()?.querySelector('[role="alert"]')?.textContent.includes('Test access denied'), 'Delete failure missing from the confirmation');
    t.assert(disk.has(fileB) && recent().some(item => item.path === fileB) && localStorage.getItem(keys[0]) === beforeSession, 'Failed delete changed disk, recents or current edits');
    failDelete = false; host.querySelector('[aria-label="确认删除项目文件"]').click(); await finishDelete();
    t.assert(!disk.has(fileB) && disk.has(fileA) && disk.has(fileC) && !recent().some(item => item.path === fileB), 'Delete removed the wrong file or retained its recent entry');
    t.assert(await projectDigest(session()) === before && session().projectInfo.path === fileA, 'Deleting another project altered the current project');
    await request('失效项目'); host.querySelector('[aria-label="确认删除项目文件"]').click(); await finishDelete();
    t.assert(!recent().some(item => item.path === missingFile) && host.querySelector('.project-feedback').textContent.includes('已不存在'), 'Missing project did not clear its stale entry');
    t.change(host.querySelector('[aria-label="项目名称"]'), '项目 A 草稿'); await t.frame();
    await menu('项目操作 项目 A');host.querySelector('[aria-label="从最近列表移除 项目 A"]').click();await t.frame();
    t.assert(!recent().some(item=>item.path===fileA)&&disk.has(fileA),'Removing the current recent entry deleted the file');
    await requestCurrent();
    failDelete = true; host.querySelector('[aria-label="确认删除项目文件"]').click();
    await t.waitFor(() => decision()?.querySelector('[role="alert"]')?.textContent.includes('Test access denied'), 'Current delete failure missing');
    t.assert(disk.has(fileA) && session().projectInfo.path === fileA && await projectDigest(session()) === before, 'Failed current delete detached or discarded work');
    failDelete = false;
    holdDelete = true; const calls = deletions.length; host.querySelector('[aria-label="确认删除项目文件"]').click(); await t.waitFor(() => releaseDelete && decision()?.getAttribute('aria-busy') === 'true', 'Delete did not lock the confirmation');
    host.querySelector('[aria-label="确认删除项目文件"]').click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await t.frame();
    t.assert(decision() && button('取消删除').disabled && deletions.length === calls + 1 && disk.has(fileA), 'Busy confirmation accepted duplicate actions or closed early');
    releaseDelete(); releaseDelete = undefined; holdDelete = false; await finishDelete();
    await t.frame();
    t.assert(document.activeElement === host.querySelector('[aria-label="项目名称"]'), '删除当前项目后键盘焦点没有返回名称输入框');
    t.assert(!disk.has(fileA) && disk.has(fileC) && !recent().some(item => item.path === fileA), 'Current project file or recent entry was not deleted');
    t.assert(session().projectInfo.id === 'project-a' && session().projectInfo.path === '' && !session().projectInfo.savedDigest, 'Deleted current project retained a disk association');
    t.assert(host.querySelector('[aria-label="项目名称"]').value === '项目 A 草稿', 'Deleting the file discarded the project name draft');
    t.assert(await projectDigest(session()) === before && session().paths.includes(missing), 'Deleting the current project lost edits, originals or missing-original records');
    t.assert(!host.querySelector('[aria-label="删除当前项目文件"]'), 'Deleted project still offers to delete the same disk file');
    button('返回编辑').click(); await t.frame();
    t.assert(!host.querySelector('[aria-label="撤销"]').disabled, 'Deleting the file cleared undo history');
    host.querySelector('[aria-label="撤销"]').click(); await t.frame();
    t.assert(session().documentsByPath[path].layers[0].x === design.layers[0].x, 'Undo after file deletion failed');
    host.querySelector('[aria-label="重做"]').click(); await t.frame();
    t.assert(await projectDigest(session()) === before, 'Redo after file deletion failed');
    root.unmount(); root = createRoot(host); render();
    await t.waitFor(() => host.querySelector('.design-canvas') && !host.querySelector('[aria-label="项目管理"]').disabled, 'Deleted project did not recover its editing session');
    t.assert(session().projectInfo.path === '' && await projectDigest(session()) === before && writes.length === 0, 'Restart lost edits or recreated the deleted project');
    await manager(); t.change(host.querySelector('[aria-label="项目名称"]'), '项目 A 草稿'); await t.frame();
    button('保存项目').click(); await t.frame(); await t.waitFor(() => host.querySelector('.project-dialog')?.getAttribute('aria-busy') === 'false', 'Cancelled save did not recover');
    t.assert(saveChoices.length === 1 && writes.length === 0 && !disk.has(fileA) && session().projectInfo.path === '', 'Save after deletion reused the deleted path without a chooser');
    savePath = newFile; button('保存项目').click(); await t.waitFor(() => !host.querySelector('.project-dialog') && session().projectInfo.path === newFile, 'Saving retained edits to a new file failed');
    const saved = parsePhotoProject(disk.get(newFile));
    t.assert(writes.length === 1 && writes[0] === newFile && !disk.has(fileA) && saved.session.documentsByPath[path].layers[0].x === editedX && saved.session.documentsByPath[missing], 'Resave lost current or missing-original edits or recreated the deleted file');
    t.assert(session().projectInfo.path === newFile && saved.name === '项目 A 草稿', 'Resave did not attach the new project file');
    const resaved = await projectDigest(session()); disk.delete(newFile);
    await manager(); await requestCurrent();
    host.querySelector('[aria-label="确认删除项目文件"]').click(); await finishDelete();
    t.assert(session().projectInfo.path === '' && await projectDigest(session()) === resaved, 'Missing current file did not detach safely');
    return { cancelAndEscapeSafe: true, cancelFocusedByDefault: true, removeRecentKeepsFile: true, failedDeleteKeepsFileAndState: true, retryDelete: true, unrelatedProjectUnaffected: true, missingRecordsCleaned: true, busyDeleteNotDuplicated: true, currentEditsAndNameDraftPreserved: true, missingOriginalsAndEditsPreserved: true, undoRedoPreserved: true, restartKeepsDetachedSession: true, resaveRequiresNewLocation: true, missingCurrentDetaches: true };
  } catch (error) {
    throw new Error(String(error) + ' ' + host.textContent.slice(-1600));
  } finally {
    releaseDelete?.(); root.unmount(); host.remove(); clearMocks();
    original.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  }
})();
