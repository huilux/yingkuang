// Exercise save-before-switch against files that change during the save itself.
(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {builtInTemplates}=await import('/src/editor-model.ts');
  const {createPhotoProject,parsePhotoProject,projectDigest}=await import('/src/project-files.ts');
  const keys=['yingkuang-session-v2','yingkuang-templates-v3','yingkuang-default-template-v1','yingkuang-recent-projects-v1'];
  const originalStorage=keys.map(key=>[key,localStorage.getItem(key)]);
  const a='/photos/switch-a.jpg',b='/photos/switch-b.jpg',fileA='/projects/A.yingkuang.json',fileB='/projects/B.yingkuang.json';
  const templates=builtInTemplates(),template=templates[0];
  const design=structuredClone(template.layouts.landscape);delete design.distributions;delete design.alignments;
  design.layers=[0,1,2].map(i=>({...design.layers[0],id:`switch-${i}`,name:`切换${i}`,source:'custom',customValue:`Saved ${i}`,region:'canvas',x:.2+i*.3,y:.5,visible:true,...(i<2?{groupId:'saved-group',locked:i===1}:{})}));
  const settings={directory:'/out',range:'current',format:'jpeg',quality:92,size:'original',longEdge:3000,noUpscale:false,metadata:'none',includeGps:false,suffix:'',suffixMode:'template',collision:'number',pngCompression:'standard'};
  const crop={x:.1,y:.1,width:.8,height:.7,rotation:90};
  const photo=path=>({id:path,path,fileName:path.split('/').pop(),width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{camera:'Camera'}});
  const projectB=createPhotoProject({paths:[b],activePath:b,checkedPaths:[b],documentsByPath:{[b]:design},overridesByPath:{},cropsByPath:{},dimensionsByPath:{[b]:{width:600,height:400}},templateIdsByPath:{[b]:template.id},exportSettings:settings,templateReferenceEpoch:0},'B','project-b');
  const disk=new Map([[fileB,JSON.stringify(projectB)]]);
  localStorage.setItem(keys[0],JSON.stringify({paths:[a],activePath:a,checkedPaths:[a],documentsByPath:{[a]:design},templateIdsByPath:{[a]:template.id},overridesByPath:{[a]:{camera:'My camera'}},cropsByPath:{[a]:crop},exportSettings:settings}));
  localStorage.removeItem(keys[1]);localStorage.setItem(keys[2],template.id);localStorage.removeItem(keys[3]);
  let openPath,savePath=fileA,failWrite=false,unreadablePath,failReadAfterSave=false,exported;
  let holdSaveChooser=false,finishSaveChooser;
  const writes=[];
  mockIPC((command,args)=>{
    if(command==='plugin:dialog|open')return openPath;
    if(command==='plugin:dialog|save'){
      const chosen=savePath;
      if(holdSaveChooser)return new Promise(resolve=>{finishSaveChooser=()=>resolve(chosen);});
      return chosen;
    }
    if(command==='read_project_file'){
      if(args.path===unreadablePath)throw new Error('Target read failed');
      if(!disk.has(args.path))throw new Error('Missing project');
      return disk.get(args.path);
    }
    if(command==='write_project_file'){
      if(failWrite)throw new Error('Disk full');
      parsePhotoProject(args.content);disk.set(args.path,args.content);writes.push(args.path);
      if(failReadAfterSave){unreadablePath=fileB;failReadAfterSave=false;}
      return;
    }
    if(command==='inspect_images_resilient')return {items:args.paths.map(photo),failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
    if(command==='export_images'){exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/out',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const session=()=>JSON.parse(localStorage.getItem(keys[0]));
  const manager=async()=>{host.querySelector('[aria-label="项目管理"]').click();await t.waitFor(()=>host.querySelector('.project-dialog'),'Project manager missing');};
  const openProject=async path=>{await manager();openPath=path;button('打开项目文件').click();};
  const decision=()=>host.querySelector('#project-switch-title');
  const finishSwitch=async()=>{await t.waitFor(()=>!decision()&&!host.querySelector('.project-dialog'),'Project switch did not finish');await t.frame();};
  const digest=()=>projectDigest(session());
  const diskDigest=path=>projectDigest(parsePhotoProject(disk.get(path)).session);
  const nudge=async key=>{
    host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('[aria-label="选择图层 切换2"]').click();await t.frame();
    const ctx=await t.context(host);ctx.viewport.focus();ctx.viewport.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));await t.frame();
  };
  try{
    const {default:App}=await import(`/src/App.tsx?save-switch=${Date.now()}`);root.render(React.createElement(React.StrictMode,null,React.createElement(App)));
    await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Project editor not ready');
    await manager();t.change(host.querySelector('[aria-label="项目名称"]'),'A');await t.frame();button('保存项目').click();await finishSwitch();
    await nudge('ArrowRight');const edited=await digest(),oldFile=disk.get(fileA);
    await openProject(fileA);await t.waitFor(decision,'Dirty same-file reopen did not ask to save');
    failWrite=true;button('保存后切换').click();await t.waitFor(()=>host.querySelector('[role="alert"]')?.textContent.includes('Disk full'),'Save-before-switch failure missing');
    t.assert(decision()&&await digest()===edited&&disk.get(fileA)===oldFile,'Failed save switched or discarded current work');
    failWrite=false;button('保存后切换').click();await finishSwitch();
    t.assert(await digest()===edited&&await diskDigest(fileA)===edited,'Same-file save-before-switch reloaded a stale project');
    await manager();button('保存项目').click();await finishSwitch();
    t.assert(await diskDigest(fileA)===edited,'Saving after reopen overwrote the latest edits');
    const saved=session();t.assert(saved.cropsByPath[a].rotation===90&&saved.overridesByPath[a].camera==='My camera'&&saved.checkedPaths.includes(a),'Reopen lost crop, text or checked photos');
    t.assert(saved.documentsByPath[a].layers[1].locked&&saved.documentsByPath[a].layers[0].groupId==='saved-group','Reopen lost groups or locks');
    await t.openExport(host, 'current');await t.waitFor(()=>host.querySelector('.export-dialog'),'Export after reopen missing');button('预检并开始导出').click();await t.waitFor(()=>host.querySelector('.result-dialog'),'Export after reopen failed');
    const { inkPairs, ...reopened } = exported.items[0].document;
    t.assert(JSON.stringify(inkPairs)===JSON.stringify([["switch-0","switch-1"],["switch-0","switch-2"],["switch-1","switch-2"]]),"Missing native check after reopening groups");
    t.assert(!("inkPairs" in saved.documentsByPath[a]),"Temporary collision candidates leaked into the saved project");
    t.assert(JSON.stringify(reopened)===JSON.stringify(saved.documentsByPath[a])&&exported.items[0].crop.rotation===90&&exported.items[0].overrides.camera==='My camera','Reopen changed export layout, crop or text');button('关闭').click();await t.frame();
    await nudge('ArrowDown');const beforeOther=await digest();await openProject(fileB);await t.waitFor(decision,'Other-project switch guard missing');button('保存后切换').click();await finishSwitch();
    t.assert(session().projectInfo.name==='B'&&await diskDigest(fileA)===beforeOther,'Normal save-before-switch lost source edits');
    await openProject(fileA);await finishSwitch();t.assert(await digest()===beforeOther,'Reopening source project lost its edits');
    await nudge('ArrowRight');const beforeReadFailure=await digest(),otherFile=disk.get(fileB);
    await openProject(fileB);await t.waitFor(decision,'Read failure fixture did not ask to save');failReadAfterSave=true;button('保存后切换').click();
    await t.waitFor(()=>host.querySelector('.project-dialog [role="alert"]')?.textContent.includes('Target read failed'),'Target reread failure was not reported');
    t.assert(!decision()&&session().projectInfo.name==='A'&&await digest()===beforeReadFailure&&await diskDigest(fileA)===beforeReadFailure&&disk.get(fileB)===otherFile,'Target reread failure discarded current or saved work');
    unreadablePath=undefined;button('返回编辑').click();await t.frame();
    await openProject(fileB);await finishSwitch();
    await manager();button('新建空白项目').click();await t.frame();t.change(host.querySelector('[aria-label="项目名称"]'),'C');await t.frame();button('创建项目').click();await finishSwitch();
    openPath=a;button('导入照片').click();await t.waitFor(()=>session().paths.includes(a)&&host.querySelector('.design-canvas'),'Unsaved project import failed');
    const unsaved=await digest(),unsavedSource=session(),targetBefore=disk.get(fileB);
    await openProject(fileB);await t.waitFor(decision,'Unsaved switch guard missing');savePath=null;holdSaveChooser=true;button('保存后切换').click();
    // Observe the pending native chooser first; a stale aria-busy=false directly
    // after click must not be mistaken for a completed cancellation.
    await t.waitFor(()=>finishSaveChooser&&decision()?.closest('[role="dialog"]').getAttribute('aria-busy')==='true','Save chooser did not enter its pending state');
    t.assert(button('保存后切换').disabled&&await digest()===unsaved,'Pending save chooser changed current work or permits a second save');
    finishSaveChooser();holdSaveChooser=false;finishSaveChooser=undefined;
    await t.waitFor(()=>decision()?.closest('[role="dialog"]').getAttribute('aria-busy')==='false','Cancelled save dialog did not finish');
    t.assert(decision()&&await digest()===unsaved&&disk.get(fileB)===targetBefore,'Cancelling the save chooser discarded work');
    // The user explicitly chooses the pending target as the save destination.
    savePath=fileB;button('保存后切换').click();await finishSwitch();
    t.assert(session().projectInfo.name==='C'&&JSON.stringify(session().documentsByPath)===JSON.stringify(unsavedSource.documentsByPath)&&JSON.stringify(session().checkedPaths)===JSON.stringify(unsavedSource.checkedPaths)&&await digest()===await diskDigest(fileB),'Saving into the pending target reopened its pre-save contents');
    return {sameFileReopenPreservesLatest:true,subsequentSavePreservesLatest:true,saveFailurePreservesWork:true,normalSwitchPreservesSource:true,targetReadFailurePreservesWork:true,cancelSaveChooserPreservesWork:true,saveDestinationEqualsTarget:true,groupsCropTextAndExportPreserved:true};
  }catch(error){throw new Error(String(error)+' '+host.textContent.slice(-1800));}
  finally{root.unmount();host.remove();clearMocks();for(const[key,value]of originalStorage)value===null?localStorage.removeItem(key):localStorage.setItem(key,value);}
})();
