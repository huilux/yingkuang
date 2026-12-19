(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const {emit}=await import('/node_modules/@tauri-apps/api/event.js');
 const moduleUrl=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(moduleUrl('react'));
 const {default:{createRoot}}=await import(moduleUrl('react-dom_client'));
 const keys=['yingkuang-session-v2','yingkuang-templates-v3','yingkuang-templates-v1','yingkuang-default-template-v1'];
 const saved=keys.map(key=>[key,localStorage.getItem(key)]);keys.forEach(key=>localStorage.removeItem(key));
 const fileName='a'.repeat(249)+'.JPG';
 const photos=Array.from({length:200},(_,i)=>({id:`p-${i}`,path:`/fixtures/${i}/${fileName}`,fileName,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}}));
 localStorage.setItem(keys[0],JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,checkedPaths:photos.map(p=>p.path),exportSettings:{directory:'/output',range:'selected',suffix:''}}));
 let resolveExport;const exportRequests=[],runIds=[];const openDatabase=indexedDB.open;let retiredOpens=0;indexedDB.open=function(name,...args){if(name==='yingkuang-export-history-v1')retiredOpens++;return openDatabase.call(this,name,...args);};
 const staged=new Map(),checked=[],chunks=[],cancelled=new Set();
 let hold=true,releaseStage,refuseStage;
 mockIPC((command,args)=>{
   if(command==='inspect_images_resilient')return {items:photos.filter(p=>args.paths.includes(p.path)),failures:[]};
   if(command==='load_editor_photo')return '/demo.jpg';
   if(command==='begin_export_task')staged.set(args.runId,[]);
   if(command==='cancel_export')cancelled.add(args.runId);
   if(command==='stage_export_items'){
     const queue=staged.get(args.runId);
     t.assert(queue&&args.offset===queue.length&&args.items.length<=64,'Missing or oversized export slice');
     queue.push(...structuredClone(args.items));chunks.push(args.items.length);
     if(hold)return new Promise(resolve=>{releaseStage=resolve;});
     if(checked.length===1&&!refuseStage)return new Promise((_,reject)=>{refuseStage=reject;});
   }
   if(command==='preflight_export'||command==='export_images'){
     const {runId,request,itemCount}=args;
     const queued=staged.get(runId);
     t.assert(!cancelled.has(runId),'Cancelled upload started native work');
     const items=queued?.length?queued:request.items;
     if(queued?.length)t.assert(itemCount===items.length&&!request.items.length,'Duplicated or truncated staged export');
     const snapshot={...request,items};
     if(command==='preflight_export'){
       checked.push(structuredClone(snapshot));return {ready:true,warnings:[],errors:[]};
     }
     t.assert(JSON.stringify(snapshot)===JSON.stringify(checked.at(-1)),'Export differs from preflight');
     exportRequests.push(snapshot);runIds.push(runId);return new Promise(resolve=>{resolveExport=resolve;});
   }
 },{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:1000';document.body.append(host);
 const root=createRoot(host);const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
 try{
  const {default:App}=await import(`/src/App.tsx?export-feedback=${Date.now()}`);root.render(React.createElement(App));
  await t.waitFor(()=>host.querySelector('.library-heading em')?.textContent==='200'&&!host.querySelector('[aria-label="项目管理"]').disabled,'Batch did not restore',15000);
  host.querySelector('[aria-label="导出照片"]').click();await t.frame();button('预检并开始导出').click();
  await t.waitFor(()=>releaseStage||resolveExport,'No preflight work',10000);
  t.assert(releaseStage&&!resolveExport,'Large request sent in one uninterruptible payload');
  await t.waitFor(()=>host.querySelector('.export-dialog-footer [role=status]')?.innerText.includes('/ 200'),'Missing preparation progress');
  button('停止预检').click();await t.frame();
  hold=false;releaseStage();
  await t.waitFor(()=>!host.querySelector('.export-dialog[aria-busy=true]'),'Preflight did not settle');
  t.assert(chunks.length===1&&cancelled.size===1&&!checked.length&&!exportRequests.length,'Cancellation accepted pending chunks');
  button('预检并开始导出').click();
  await t.waitFor(()=>refuseStage && host.querySelector('.progress-dialog button:enabled'),'Missing export upload',10000);
  button("取消后续任务").click();
  await t.waitFor(()=>cancelled.size===2,'Stop did not reach the reserved upload');
  refuseStage(Error("已停止导出"));
  await t.waitFor(()=>host.querySelector('.result-dialog'),'Cancelled upload did not settle');
  t.assert(host.querySelector('.result-dialog').textContent.includes('未处理 200 张')&&!exportRequests.length,'A cancelled upload was counted as failed exports');
  button('关闭').click();await t.frame();
  host.querySelector('[aria-label="导出照片"]').click();await t.frame();button('预检并开始导出').click();
  await t.waitFor(()=>resolveExport && host.querySelector('.progress-dialog'),'Export did not start',10000);
  t.assert(checked.length===2&&checked.every(r=>r.items.every((item,i)=>item.path===photos[i].path)),'Slices lost input order');
  t.assert(exportRequests[0].items.length===200,'Export omitted offscreen photos');
  t.assert(!host.querySelector('[aria-label="导出任务历史"]'),'Removed history entry is still visible');
  await emit('export-progress',{current:200,completed:200,total:200,fileName,succeeded:200,failed:0,skipped:0,stage:'completed-item',runId:'stale-run'});await t.frame();t.assert(host.querySelector('.progress-stats').textContent.includes('成功 0'),'Stale export progress changed the active task');
  await emit('export-progress',{current:100,completed:99,total:200,fileName,succeeded:80,failed:19,skipped:0,stage:'encoding',runId:runIds[0]});await t.frame();
  const count=host.querySelector('.progress-count strong'),range=document.createRange();range.selectNodeContents(count);
  t.assert(new Set([...range.getClientRects()].map(rect=>Math.round(rect.top))).size===1,'Long filename wraps the progress counter into multiple lines');
  const result={total:200,succeeded:80,failed:110,skipped:0,cancelled:true,outputDirectory:'/output',warnings:Array.from({length:20},(_,i)=>`提示 ${i+1}：${'LONG-WARNING-'.repeat(40)}`),failures:photos.slice(80,190).map(photo=>({path:photo.path,fileName,reason:'无法写入 '+ '/very-long-output-folder'.repeat(20)}))};
  result.warnings.push(...['a','b'].map(name=>`/photos/${name}.png：未能读取元数据（No metadata found!）`));
  result.warnings.push('/photos/c.jpg：未能读取元数据（No EXIF data found!）','/photos/c.jpg：未能读取元数据（No EXIF data found!）',
    '/photos/d.jpg：未能读取元数据（Invalid EXIF data）');
  button("取消后续任务").click();await t.frame();
  resolveExport(result);await t.waitFor(()=>host.querySelector('.result-dialog'),'Result did not appear');
  const dialog=host.querySelector('.result-dialog'),bounds=dialog.getBoundingClientRect();
  t.assert(bounds.top>=23 && bounds.bottom<=innerHeight-23,'Result dialog extends outside the viewport');
  const failureList=host.querySelector('.result-list');t.assert(failureList.scrollWidth<=failureList.clientWidth+1,'Long filenames require horizontal scrolling in failure results');
  const body=host.querySelector('.result-body');t.assert(body.scrollWidth<=body.clientWidth+1,'Long failures or warnings overflow result body');
  const footer=dialog.querySelector('.dialog-footer').getBoundingClientRect();
  t.assert(footer.top>=0 && footer.bottom<=innerHeight,'Result controls are outside the viewport');
  body.scrollTop=body.scrollHeight;await t.frame();
  const metadata=host.querySelector('.metadata-notice');
  t.assert(metadata && !metadata.open && metadata.textContent.includes('3 张原片') && metadata.textContent.includes('/photos/b.png') && metadata.textContent.includes('/photos/c.jpg'),'Missing information was not grouped with checkable paths');
  t.assert(host.querySelector('.warning-list:not(.metadata-notice)').textContent.includes('Invalid EXIF data'),'An EXIF parse error was grouped with absent metadata');
  const last=host.querySelector('.warning-list:not(.metadata-notice) small:last-child').getBoundingClientRect();
  t.assert(last.top>=body.getBoundingClientRect().top && last.bottom<=body.getBoundingClientRect().bottom+1,'Last warning cannot be reached by scrolling results');
  t.assert(host.querySelectorAll('.result-list:not(.warning-list) > div').length===110,'Failure records are missing');
  t.assert(host.querySelector('.result-source-path').textContent.includes(photos[80].path),'Same filenames cannot be distinguished by their original paths');
  body.scrollTop=0;failureList.querySelector('summary').click();await t.frame();
  t.assert(!failureList.open,'Failure group does not collapse');
  const warningHeading=host.querySelector('.warning-list summary').getBoundingClientRect();
  t.assert(warningHeading.top>=body.getBoundingClientRect().top && warningHeading.bottom<=body.getBoundingClientRect().bottom,'Collapsing failures does not expose warning group');
  button('重试失败项').click();await t.waitFor(()=>exportRequests.length===2 && host.querySelector('.progress-dialog'),'Visible retry control did not start retry');
  t.assert(exportRequests[1].items.length===110 && exportRequests[1].items.every(item=>result.failures.some(failure=>failure.path===item.path)),'Retry changed the failed scope');
  await emit('export-progress',{current:200,completed:200,total:200,fileName,succeeded:200,failed:0,skipped:0,stage:'completed-item',runId:runIds[0]});await t.frame();t.assert(host.querySelector('.progress-stats').textContent.includes('成功 0'),'Previous export progress leaked into retry');t.assert(retiredOpens===0,'Export still opens the retired history database');
  resolveExport({...result,total:110,succeeded:110,failed:0,cancelled:false,warnings:[],failures:[]});await t.waitFor(()=>host.querySelector('.result-dialog'),'Retry result missing');
  button('关闭').click();await t.frame();t.assert(!host.querySelector('.result-dialog'),'Result did not close');
  return{chunks:chunks.length,stopDuringTransfer:true,staleProgressIgnored:true,previousRunIgnoredDuringRetry:true,noPersistentExportRecords:true,collapsedGroupsExposeWarnings:true,retryScopePreserved:true,originalPathsVisible:true,counterStaysOneLine:true,resultFitsViewport:true,controlsStayVisible:true,longFailuresWrap:true,allFailures:110,lastWarningReachable:true};
 }finally{releaseStage?.();indexedDB.open=openDatabase;resolveExport?.({total:200,succeeded:0,failed:0,skipped:0,cancelled:true,outputDirectory:'/output',warnings:[],failures:[]});root.unmount();host.remove();clearMocks();saved.forEach(([k,v])=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v));}
})();
