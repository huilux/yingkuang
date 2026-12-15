(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {builtInTemplates}=await import('/src/editor-model.ts');
  const {createPhotoProject,parsePhotoProject}=await import('/src/project-files.ts');
  const keys=['yingkuang-session-v2','yingkuang-templates-v3','yingkuang-default-template-v1','yingkuang-recent-projects-v1'];
  const saved=keys.map(key=>[key,localStorage.getItem(key)]);
  const a='/photos/A.jpg',b='/photos/B1.jpg',missing='/missing/B2.jpg',moved='/moved/B2.jpg';
  const photo=path=>({id:path,path,fileName:path.split('/').pop(),width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{iso:'ISO100'}});
  const templates=builtInTemplates(),global=structuredClone(templates[0]);global.name='Global modified';global.layouts.landscape.frame.paddingX=12;
  const makeDocument=(source,prefix)=>{const doc=structuredClone(source);delete doc.distributions;delete doc.alignments;doc.layers=[0,1].map(i=>({...doc.layers[0],id:`${prefix}-${i}`,name:`${prefix}${i}`,source:'custom',customValue:`${prefix} ${i}`,region:'canvas',fontFamily:'Space Mono',x:.3+i*.4,y:.5,groupId:`group-${prefix}`,visible:true}));return doc;};
  const docA=makeDocument(global.layouts.landscape,'A');docA.frame.paddingX=17;docA.layers[0].locked=true;
  const templateB=structuredClone(templates[0]);templateB.name='Project B template';templateB.layouts.landscape=makeDocument(templateB.layouts.landscape,'B');templateB.layouts.landscape.frame.paddingX=7;templateB.layouts.portrait=structuredClone(templateB.layouts.landscape);templateB.layouts.portrait.frame.paddingX=30;
  const settings={directory:'/out',range:'current',format:'jpeg',quality:92,size:'original',longEdge:3000,noUpscale:false,metadata:'none',includeGps:false,suffix:'',suffixMode:'template',collision:'number',pngCompression:'standard'};
  const projectB=createPhotoProject({paths:[b,missing],activePath:b,checkedPaths:[b,missing],documentsByPath:{[b]:templateB.layouts.landscape,[missing]:templateB.layouts.landscape},overridesByPath:{[missing]:{camera:'B restored'}},cropsByPath:{[missing]:{x:.1,y:.2,width:.8,height:.7,rotation:90}},templateIdsByPath:{[b]:templateB.id,[missing]:templateB.id},dimensionsByPath:{[b]:{width:600,height:400},[missing]:{width:600,height:400}},exportSettings:settings,templateReferenceEpoch:0},'B旅行','project-b');
  // Simulate an older project to verify that retired copies cannot reappear.
  projectB.session.templateSnapshots={baseline:templateB};
  projectB.session.templateSnapshotByPath={[b]:'baseline',[missing]:'baseline'};
  const projectSlow=createPhotoProject({paths:['/photos/slow.jpg'],documentsByPath:{'/photos/slow.jpg':templateB.layouts.landscape},templateIdsByPath:{'/photos/slow.jpg':templateB.id}},'Slow','slow');
  const disk=new Map([['/projects/B.yingkuang.json',JSON.stringify(projectB)],['/projects/bad.yingkuang.json','{broken'],['/projects/slow.yingkuang.json',JSON.stringify(projectSlow)]]);
  localStorage.setItem(keys[0],JSON.stringify({paths:[a],activePath:a,checkedPaths:[a],documentsByPath:{[a]:docA},templateIdsByPath:{[a]:global.id},exportSettings:settings}));
  localStorage.setItem(keys[1],JSON.stringify({version:2,overrides:[global],custom:[]}));localStorage.setItem(keys[2],global.id);localStorage.removeItem(keys[3]);
  let openPath=null,savePath='/projects/A.yingkuang.json',failWrite=false,releaseSlow,exported,holdWrite;const writes=[];
  mockIPC((command,args)=>{
    if(command==='plugin:dialog|save')return savePath;
    if(command==='plugin:dialog|open')return openPath;
    if(command==='read_project_file'){if(!disk.has(args.path))throw new Error('Missing project');return disk.get(args.path);}
    if(command==='write_project_file'){if(failWrite)throw new Error('Disk full');parsePhotoProject(args.content);disk.set(args.path,args.content);writes.push(args.path);return holdWrite;}
    if(command==='inspect_images_resilient'){
      if(args.paths[0]==='/photos/slow.jpg')return new Promise(resolve=>{releaseSlow=()=>resolve({items:[photo(args.paths[0])],failures:[]});});
      return {items:args.paths.filter(path=>path!==missing).map(photo),failures:args.paths.filter(path=>path===missing).map(path=>({path,reason:'Moved original'}))};
    }
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
    if(command==='export_images'){exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/out',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);let root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const session=()=>JSON.parse(localStorage.getItem(keys[0]));
  const manager=async()=>{host.querySelector('[aria-label="项目管理"]').click();await t.waitFor(()=>host.querySelector('.project-dialog'),'Project manager missing');};
  const recent=async name=>{await manager();host.querySelector(`[aria-label="打开最近项目 ${name}"]`).click();};
  const keydown=(target,key,options={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));
  try{
    const {default:App}=await import(`/src/App.tsx?projects=${Date.now()}`);const render=()=>root.render(React.createElement(React.StrictMode,null,React.createElement(App)));render();
    await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Project editor not ready');
    const libraryBefore=localStorage.getItem(keys[1]),original=structuredClone(session().documentsByPath[a]);
    await manager();t.change(host.querySelector('[aria-label="项目名称"]'),'A旅行');await t.frame();button('保存项目').click();
    await t.waitFor(()=>disk.has('/projects/A.yingkuang.json')&&!host.querySelector('.project-dialog'),'Project A save failed');
    const quickSave=host.querySelector('[aria-label="保存当前项目文件"]'),quickCount=writes.length;quickSave.click();await t.waitFor(()=>writes.length===quickCount+1&&!host.querySelector('.project-dialog'),'Header quick save failed');
    t.assert(parsePhotoProject(disk.get('/projects/A.yingkuang.json')).name==='A旅行','Header quick save replaced the project name');
    const fileA=parsePhotoProject(disk.get('/projects/A.yingkuang.json'));
    t.assert(JSON.stringify(fileA.session.documentsByPath[a])===JSON.stringify(original),'Saving changed the layout');
    t.assert(!disk.get('/projects/A.yingkuang.json').includes('data:image/'),'Project embedded photo covers');
    const savedA=JSON.parse(disk.get('/projects/A.yingkuang.json')).session;
    t.assert(!('templateSnapshots' in savedA)&&!('templateSnapshotByPath' in savedA),'Project saved retired template copies');
    t.assert(!host.querySelector('.project-template-snapshots')&&!host.textContent.includes('更新项目模板'),'Retired snapshot UI remains after saving');
    t.assert(localStorage.getItem(keys[1])===libraryBefore,'Saving a project changed the template library');
    root.unmount();root=createRoot(host);render();await t.waitFor(()=>host.querySelector('.project-title')?.textContent.includes('A旅行')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Project association did not survive restart');
    await manager();openPath='/projects/B.yingkuang.json';button('打开项目文件').click();
    await t.waitFor(()=>session().projectInfo?.name==='B旅行','Clean project switch failed');
    t.assert(!host.querySelector('#project-switch-title'),'Clean saved project asked to discard edits');
    t.assert(session().documentsByPath[b].frame.paddingX===7,'Project used the modified global template');
    await t.browseTemplates(host);
    t.assert(!host.querySelector('.project-template-snapshots')&&!host.textContent.includes('更新项目模板')&&button('更新原模板'),'Old project restored retired snapshot UI');
    t.assert(session().paths.includes(missing)&&session().documentsByPath[missing],'Missing original records were dropped');
    t.assert(localStorage.getItem(keys[1])===libraryBefore,'Project opening replaced local templates');
    host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('[aria-label="选择图层 B0"]').click();await t.frame();
    let ctx=await t.context(host);ctx.viewport.focus();keydown(ctx.viewport,'ArrowRight');await t.frame();
    const edited=localStorage.getItem(keys[0]);await recent('A旅行');await t.waitFor(()=>host.querySelector('#project-switch-title'),'Unsaved project switched without a decision');
    t.assert(localStorage.getItem(keys[0])===edited,'Open changed work before the save decision');button('取消切换').click();await t.frame();t.assert(localStorage.getItem(keys[0])===edited,'Cancel discarded project edits');
    await recent('A旅行');await t.waitFor(()=>host.querySelector('#project-switch-title'),'Save-before-switch confirmation missing');button('保存后切换').click();
    await t.waitFor(()=>session().projectInfo?.name==='A旅行','Save-before-switch did not open A');
    t.assert(writes.includes('/projects/B.yingkuang.json'),'Current project was not saved before switching');
    const savedB=JSON.parse(disk.get('/projects/B.yingkuang.json')).session;
    t.assert(!('templateSnapshots' in savedB)&&!('templateSnapshotByPath' in savedB),'Resaving retained old template copies');
    t.assert(JSON.stringify(parsePhotoProject(disk.get('/projects/B.yingkuang.json')).session.documentsByPath[b])===JSON.stringify(JSON.parse(edited).documentsByPath[b]),'Saved B lost the edit');
    await recent('B旅行');await t.waitFor(()=>session().projectInfo?.name==='B旅行','Recent project did not reopen');
    const details=host.querySelector('.missing-photos');details.open=true;await t.frame();openPath=moved;
    host.querySelector('[aria-label="重新定位 B2.jpg"]').click();await t.waitFor(()=>host.querySelector('.relink-dialog'),'Project original relink confirmation missing');button('使用此照片恢复').click();
    await t.waitFor(()=>session().paths.includes(moved)&&!host.querySelector('.relink-dialog'),'Project relink failed');
    t.assert(session().templateIdsByPath[moved]===templateB.id&&!session().templateIdsByPath[missing],'Relink lost template association');
    t.assert(!('templateSnapshots' in session())&&!('templateSnapshotByPath' in session()),'Old project snapshots survived migration');
    t.assert(session().cropsByPath[moved].rotation===90&&session().overridesByPath[moved].camera==='B restored','Relink lost crop or text override');
    await t.openExport(host, 'current');await t.waitFor(()=>host.querySelector('.export-dialog'),'Project export missing');button('预检并开始导出').click();await t.waitFor(()=>host.querySelector('.result-dialog'),'Project export result missing');
    t.assert(exported.items[0].path===moved&&exported.items[0].outputSuffix==='-Global modified'&&exported.items[0].crop.rotation===90,'Export ignored current library name or relocated crop');button('关闭').click();await t.frame();
    const beforeBad=localStorage.getItem(keys[0]);await manager();openPath='/projects/bad.yingkuang.json';button('打开项目文件').click();await t.waitFor(()=>host.querySelector('.project-dialog [role="alert"]')?.textContent.includes('打开项目失败'),'Corrupt project error missing');
    t.assert(localStorage.getItem(keys[0])===beforeBad,'Corrupt project erased current work');t.assert(host.querySelector('.workbench').inert,'Project error removed the modal interaction boundary');
    openPath='/projects/slow.yingkuang.json';button('打开项目文件').click();await t.waitFor(()=>releaseSlow,'Slow project did not begin checking');button('停止读取项目').click();releaseSlow();await t.waitFor(()=>host.querySelector('.project-dialog').getAttribute('aria-busy')==='false','Project read did not stop');
    t.assert(localStorage.getItem(keys[0])===beforeBad&&!host.querySelector('#project-switch-title'),'Cancelled project read replaced work');
    const beforeDisk=disk.get('/projects/B.yingkuang.json');failWrite=true;button('保存项目').click();await t.waitFor(()=>host.querySelector('.project-dialog [role="alert"]')?.textContent.includes('Disk full'),'Write error missing');
    t.assert(disk.get('/projects/B.yingkuang.json')===beforeDisk&&localStorage.getItem(keys[0])===beforeBad,'Failed write changed disk or current work');
    failWrite=false;button('保存项目').click();await t.waitFor(()=>!host.querySelector('.project-dialog'),'Project retry save failed');
    t.assert(parsePhotoProject(disk.get('/projects/B.yingkuang.json')).session.paths.includes(moved),'Retry did not save the relocated original');
    await manager();button('新建空白项目').click();await t.frame();t.change(host.querySelector('[aria-label="项目名称"]'),'C新项目');await t.frame();button('创建项目').click();
    await t.waitFor(()=>session().projectInfo?.name==='C新项目'&&host.querySelector('.canvas-empty'),'Empty project was not created');
    t.assert(session().paths.length===0,'New project kept old photos');
    openPath=a;button('导入照片').click();await t.waitFor(()=>session().paths.includes(a)&&host.querySelector('.design-canvas'),'New project photo import failed');
    await recent('A旅行');await t.waitFor(()=>host.querySelector('#project-switch-title'),'Unnamed project switch guard missing');savePath='/projects/C.yingkuang.json';button('保存后切换').click();
    await t.waitFor(()=>session().projectInfo?.name==='A旅行','Saving new C before switch failed');
    t.assert(session().documentsByPath[a].frame.paddingX===17,'Same photo in project A used project C edits');
    await manager();t.assert(host.querySelector('[aria-label="打开最近项目 C新项目"]'),'Save-before-switch lost the newly saved project from Recents');host.querySelector('[aria-label="打开最近项目 C新项目"]').click();
    await t.waitFor(()=>session().projectInfo?.name==='C新项目','Project C did not reopen');
    t.assert(session().documentsByPath[a].frame.paddingX===12,'Project C did not retain its own layout of the same photo');
    const originalC=disk.get('/projects/C.yingkuang.json');await manager();t.change(host.querySelector('[aria-label="项目名称"]'),'D副本');await t.frame();savePath='/projects/D.yingkuang.json';button('另存项目').click();
    await t.waitFor(()=>session().projectInfo?.name==='D副本'&&!host.querySelector('.project-dialog'),'Save As failed');
    t.assert(disk.get('/projects/C.yingkuang.json')===originalC,'Save As overwrote the source project');
    t.assert(parsePhotoProject(disk.get('/projects/D.yingkuang.json')).id!==parsePhotoProject(originalC).id,'Save As reused the source project identity');
    openPath='/projects/A.yingkuang.json';keydown(host.querySelector('.app-shell'),'o',{ctrlKey:true});await t.waitFor(()=>session().projectInfo?.name==='A旅行','Ctrl+O did not open project');
    const savedCount=writes.length,canvas=host.querySelector('.design-canvas');
    let releaseWrite;
    holdWrite=new Promise(resolve=>{releaseWrite=resolve;});
    canvas.focus();
    keydown(canvas,'s',{ctrlKey:true});
    await t.waitFor(()=>writes.length===savedCount+1,'Ctrl+S did not save project');
    await t.frame();
    const dialogDuringSave=host.querySelector('.project-dialog');
    const retainedFocus=document.activeElement===canvas;
    // Keep editing while the native writer owns the earlier snapshot.
    host.querySelector('[aria-label="展开胶片栏"]')?.click();
    await t.frame();
    const savedChecks=JSON.parse(disk.get(writes.at(-1))).session.checkedPaths;
    host.querySelector('.photo-check-button').click();
    await t.waitFor(()=>session().checkedPaths.includes(a)!==savedChecks.includes(a),'Could not change a check during save');
    releaseWrite();
    holdWrite=undefined;
    await t.waitFor(()=>!host.querySelector('[aria-label="保存当前项目文件"]').disabled,'Save did not finish');
    t.assert(!dialogDuringSave && retainedFocus,'Ctrl+S opened project management or took focus during the write');
    t.assert(host.querySelector('.project-save-action .dirty') && session().checkedPaths.includes(a)!==savedChecks.includes(a),
      'An older save reported a newer change as saved');
    t.assert(writes.at(-1)==='/projects/A.yingkuang.json'&&session().documentsByPath[a].layers[0].locked,'Shortcut save lost original groups or locks');
    failWrite=true;
    keydown(canvas,'s',{ctrlKey:true});
    await t.waitFor(()=>host.querySelector('.project-dialog [role="alert"]')?.textContent.includes('Disk full'),'Quick save failure did not offer retry');
    failWrite=false;
    button('保存项目').click();
    await t.waitFor(()=>writes.length===savedCount+2&&!host.querySelector('.project-dialog'),'Quick save retry failed');
    t.assert(!host.querySelector('.project-save-action .dirty') &&
      JSON.parse(disk.get(writes.at(-1))).session.checkedPaths.includes(a)===session().checkedPaths.includes(a),
      'Retry did not save the change made during the first write');
    releaseSlow=undefined;openPath='/projects/slow.yingkuang.json';keydown(host.querySelector('.app-shell'),'o',{ctrlKey:true});await t.waitFor(()=>releaseSlow&&host.querySelector('.project-dialog'),'Shortcut read did not begin');
    t.assert(host.querySelector('.project-dialog').contains(document.activeElement),'Busy project dialog did not focus an available control');
    button('停止读取项目').click();releaseSlow();await t.waitFor(()=>host.querySelector('.project-dialog').getAttribute('aria-busy')==='false','Shortcut read did not cancel');
    t.assert(document.activeElement===host.querySelector('[aria-label="项目名称"]'),'Cancelled project loading did not restore editable focus');
    t.assert(localStorage.getItem(keys[1])===libraryBefore,'Project workflows changed global templates');
    return {saveAndRestart:true,independentPhotoEdits:true,legacyTemplateCopiesRemoved:true,cleanSwitch:true,dirtySwitchCancel:true,saveBeforeSwitch:true,missingOriginalRelink:true,exportNameAndCrop:true,corruptReadPreservesWork:true,cancelRead:true,writeFailurePreservesWork:true,modalBoundary:true,newProject:true,samePhotoIndependentLayouts:true,recentAfterSaveBeforeSwitch:true,saveAsIndependent:true,keyboardSaveAndOpen:true};
  }catch(error){throw new Error(String(error)+' '+host.textContent.slice(-1200));}
  finally{releaseSlow?.();root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
