// Real project open with deterministic inspection delays and generated records.
(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react'));const {default:{createRoot}}=await import(resource('react-dom_client'));
 const {createDefaultDocument}=await import('/src/editor-model.ts');const {createPhotoProject}=await import('/src/project-files.ts');
 const keys=['yingkuang-session-v2','yingkuang-recent-projects-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]);
 const paths=Array.from({length:200},(_,i)=>`/generated/photo-${String(i).padStart(3,'0')}.jpg`),design=createDefaultDocument();delete design.distributions;delete design.alignments;
 design.layers=[{...design.layers[0],id:'perf-text',name:'项目文字',source:'custom',customValue:'Saved text',fontFamily:'Space Mono',region:'canvas',x:.5,y:.5,visible:true}];
 const project=createPhotoProject({paths,activePath:paths.at(-1),checkedPaths:paths,documentsByPath:Object.fromEntries(paths.map(path=>[path,design])),dimensionsByPath:Object.fromEntries(paths.map(path=>[path,{width:600,height:400}])),overridesByPath:{[paths[50]]:{camera:'Retained override'}},cropsByPath:{[paths[50]]:{x:0,y:0,width:1,height:1,rotation:90}},exportSettings:{directory:'/output',range:'all'}},'Large project','large-project');
 localStorage.setItem(keys[0],JSON.stringify({paths:[]}));localStorage.removeItem(keys[1]);
 let pending=0,peak=0,completed=0,written,exported,hold=false,priorityPath=project.session.activePath;const calls=[],gates=[];
 const uploads=new Map();
 let preflight;
 mockIPC(async(command,args)=>{
  if(command==='plugin:dialog|open')return '/projects/large.yingkuang.json';
  if(command==='read_project_file')return JSON.stringify(project);
  if(command==='write_project_file'){written=JSON.parse(args.content);return;}
  if(command==='cached_inspection_indices')return args.paths.flatMap((_,index)=>index>=150?[index]:[]);
  if(command==='inspect_images_resilient'){
   pending++;peak=Math.max(peak,pending);calls.push(...args.paths);
   if(hold && args.paths[0]!==priorityPath)await new Promise(resolve=>gates.push(resolve));
   else await new Promise(resolve=>setTimeout(resolve,4));pending--;completed+=args.paths.length;
   return {items:args.paths.map(path=>({id:path,path,fileName:path.split('/').pop(),width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}})),failures:[]};
  }
  if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};
  if(command==='begin_export_task')uploads.set(args.runId,[]);
  if(command==='stage_export_items'){
    const staged=uploads.get(args.runId);
    t.assert(staged.length===args.offset&&args.items.length<=64,'Project export slices are out of order');
    staged.push(...structuredClone(args.items));
  }
  if(command==='preflight_export'||command==='export_images'){
    const items=uploads.get(args.runId);
    t.assert(!args.request.items.length&&args.itemCount===items.length&&items.length===paths.length,'Incomplete project upload');
    if(command==='preflight_export'){
      preflight=items;
      return {ready:true,total:items.length,errors:[],warnings:[]};
    }
    exported={...args.request,items};
    return {total:200,succeeded:200,failed:0,skipped:0,cancelled:false,outputDirectory:'/output',failures:[],warnings:[]};
  }
 },{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);let root=createRoot(host);const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
 const session=()=>JSON.parse(localStorage.getItem(keys[0]));
 const completeSession=snapshot=>JSON.stringify(snapshot.paths)===JSON.stringify(paths)&&Object.keys(snapshot.documentsByPath??{}).length===paths.length&&paths.every(path=>snapshot.documentsByPath[path]);
 try{
  const {default:App}=await import(`/src/App.tsx?project-performance=${Date.now()}`);root.render(React.createElement(App));
  await t.waitFor(()=>host.querySelector('[aria-label="项目管理"]')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Project manager unavailable');
  host.querySelector('[aria-label="项目管理"]').click();await t.frame();const start=performance.now();button('打开项目文件').click();
  await t.waitFor(()=>session().projectInfo?.id===project.id&&!host.querySelector('.project-dialog'),'Large project did not open',15000);
  const elapsed=performance.now()-start,rows=host.querySelectorAll('.photo-row').length;
  t.assert(peak===2,`Project inspection stayed serial or unbounded: peak=${peak}, elapsed=${elapsed}, rows=${rows}`);
  t.assert(calls[0]===project.session.activePath,'Saved active photo was not prioritized');
  t.assert(completed===paths.length&&calls.length===new Set(calls).size,'Project inspection duplicated or skipped originals');
  t.assert(calls[0]===paths.at(-1)&&calls[1]===paths[150]&&calls[50]===paths[0],'Project did not prioritize the active photo and cached originals');
  t.assert(rows<40,`All ${rows} photo rows were mounted instead of a bounded viewport`);
  t.assert(JSON.stringify(session().paths)===JSON.stringify(paths)&&session().activePath===paths.at(-1),'Parallel loading changed project order or active image');
  t.assert(session().checkedPaths.length===paths.length&&session().overridesByPath[paths[50]].camera==='Retained override'&&session().cropsByPath[paths[50]].rotation===90,'Project data was lost during loading');
  const list=host.querySelector('.photo-list');list.scrollLeft=0;list.dispatchEvent(new Event('scroll'));await t.frame();
  t.assert(host.querySelector('.photo-row-copy strong').getBoundingClientRect().bottom<=list.getBoundingClientRect().top+list.clientHeight,'Virtual photo filename is clipped by the horizontal scrollbar');
  const first=host.querySelector(`[data-photo-id="${paths[0]}"] .photo-open-button`);first.focus();await t.frame();
  const tab=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});first.dispatchEvent(tab);await t.frame();
  t.assert(tab.defaultPrevented&&document.activeElement.closest('[data-photo-id]')?.dataset.photoId===paths[1]&&document.activeElement.classList.contains('photo-check-button'),'Tab skipped an unmounted photo');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));await t.frame();
  t.assert(document.activeElement.closest('[data-photo-id]')?.dataset.photoId===paths[0]&&document.activeElement.classList.contains('photo-open-button'),'Shift+Tab skipped a previous photo');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));await t.frame();
  const last=document.activeElement.closest('.photo-row');
  t.assert(document.activeElement.closest('[data-photo-id]')?.dataset.photoId===paths.at(-1)&&last.getBoundingClientRect().right<=list.getBoundingClientRect().right+1,'End does not fully reveal the last virtual photo');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));await t.frame();
  t.assert(document.activeElement.closest('[data-photo-id]')?.dataset.photoId===paths[0]&&document.activeElement.closest('.photo-row').getBoundingClientRect().left>=list.getBoundingClientRect().left,'Home does not fully reveal the first virtual photo');
  const focused=document.activeElement;list.scrollLeft=150*136;list.dispatchEvent(new Event('scroll'));await t.frame();
  t.assert(host.querySelectorAll('.photo-row').length<40&&focused.isConnected,'Scrolling expanded the full list or discarded its focused control');
  host.querySelector('.photo-filters').open=true;t.change(host.querySelector('[aria-label="搜索照片文件名"]'),'photo-050');await t.frame();
  t.assert(host.querySelectorAll('.photo-row').length===1&&session().paths.length===200,'Filtering discarded non-visible project records');
  button('取消结果').click();await t.frame();t.assert(session().checkedPaths.length===199&&!session().checkedPaths.includes(paths[50]),'Filtered selection changed offscreen photos');
  button('全选结果').click();await t.frame();host.querySelector('.photo-open-button').click();await t.frame();
  t.assert(session().activePath===paths[50],'Activating a filtered row chose another photo');
  button('清除筛选').click();await t.frame();
  host.querySelector('[aria-label="导出照片"]').click();await t.waitFor(()=>host.querySelector('.export-dialog'),'Batch export did not open');button('全部 200').click();await t.frame();button('预检并开始导出').click();
  await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Large project export failed');
  t.assert(exported.items.length===200&&new Set(exported.items.map(item=>item.path)).size===200,'Export omitted offscreen photos');
  t.assert(exported.items.every((item,i)=>item.path===paths[i])&&JSON.stringify(exported.items)===JSON.stringify(preflight),'Cache priority changed the project export order or reviewed content');
  t.assert(exported.items.find(item=>item.path===paths[50]).crop.rotation===90&&exported.items.find(item=>item.path===paths[50]).overrides.camera==='Retained override','Virtualized export lost crop or overrides');button('关闭').click();await t.frame();
  host.querySelector('[aria-label="项目管理"]').click();await t.frame();button('保存项目').click();await t.waitFor(()=>written&&!host.querySelector('.project-dialog'),'Saving the large project failed');
  t.assert(written.session.paths.length===paths.length&&Object.keys(written.session.documentsByPath).length===paths.length,'Saving a virtualized list omitted offscreen documents');
  const source=localStorage.getItem(keys[0]),started=calls.length;hold=true;host.querySelector('[aria-label="项目管理"]').click();await t.frame();button('打开项目文件').click();
  await t.waitFor(()=>gates.length===2,'Bounded background inspections did not begin');button('停止读取项目').click();gates.forEach(release=>release());
  await t.waitFor(()=>host.querySelector('.project-dialog')?.getAttribute('aria-busy')==='false','Cancelling project inspection did not finish');
  t.assert(calls.length-started===3&&localStorage.getItem(keys[0])===source&&!host.querySelector('#project-switch-title'),'Cancelled inspections scheduled more work or replaced the source project');
  // Restart the saved project with background work paused. The active canvas
  // must be editable without persisting a partial project or losing that edit.
  const startup=session(),originalX=startup.documentsByPath[paths[50]].layers[0].x;
  root.unmount();gates.length=0;priorityPath=startup.activePath;root=createRoot(host);root.render(React.createElement(App));
  await t.waitFor(()=>gates.length===2&&host.querySelector('.design-canvas[aria-label^="photo-050.jpg"]'),'Active startup canvas waited for background photos');
  const exportButton=host.querySelector('[aria-label="导出照片"]');
  t.assert(exportButton.disabled&&host.querySelector('[aria-label="拼图"]').disabled,'A partial startup project can start an export');
  host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('.layer-main').click();await t.frame();
  const ctx=await t.context(host),beforeX=ctx.world.findOne('.watermark-layer').x();ctx.viewport.focus();ctx.viewport.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));await t.frame();
  t.assert(ctx.world.findOne('.watermark-layer').x()>beforeX&&localStorage.getItem(keys[0])===source,'Startup editing failed or overwrote the project with a partial restore');
  // The saved source already has all 200 paths. Wait for the edited document
  // AND the complete collection to persist, not just for a React commit.
  hold=false;gates.forEach(release=>release());
  await t.waitFor(()=>{const snapshot=session();return !host.querySelector('[aria-label="项目管理"]').disabled&&completeSession(snapshot)&&snapshot.documentsByPath[paths[50]].layers[0].x>originalX;},'Background restoration did not persist early edits and all documents');
  const editedX=session().documentsByPath[paths[50]].layers[0].x;
  host.querySelector('[aria-label="撤销"]').click();
  await t.waitFor(()=>{const snapshot=session();return completeSession(snapshot)&&snapshot.documentsByPath[paths[50]].layers[0].x===originalX;},'Startup undo did not persist or discarded offscreen documents');
  host.querySelector('[aria-label="重做"]').click();
  await t.waitFor(()=>{const snapshot=session();return completeSession(snapshot)&&snapshot.documentsByPath[paths[50]].layers[0].x===editedX;},'Startup redo did not persist the same early edit');
  t.assert(!exportButton.disabled&&!host.querySelector('[aria-label="拼图"]').disabled,'Export did not become available after restoration');
  exported=undefined;await t.openExport(host,'all');button('预检并开始导出').click();
  await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Export did not start after restoration');
  t.assert(JSON.stringify(exported.items.map(item=>item.path))===JSON.stringify(paths),'Export after restoration omitted or reordered photos');
  return {photos:paths.length,peakInspections:peak,openMs:Math.round(elapsed),mountedRows:rows,activeFirst:true,orderAndEditsPreserved:true,savedOffscreenDocuments:true,keyboardAcrossRows:true,filterSelectionPreserved:true,exportedAllPhotos:true,cancelledWithoutDataLoss:true,startupCanvasAvailableEarly:true,partialSavePrevented:true,earlyEditsAndHistoryPreserved:true};
 }finally{gates.forEach(release=>release());root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
