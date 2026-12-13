(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const key='yingkuang-session-v2',saved=localStorage.getItem(key);localStorage.setItem(key,'{"paths":[]}');
 const paths=Array.from({length:20},(_,i)=>`/cancel-${i}.jpg`),gates=[],calls=[];let pending=0,peak=0;
 const photo=path=>({id:path,path,fileName:path,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}});
 mockIPC(async(command,args)=>{
  if(command==='plugin:dialog|open')return paths;
  if(command==='load_editor_photo')return '/demo.jpg';
  if(command==='inspect_images_resilient'){
   const path=args.paths[0];calls.push(path);pending++;peak=Math.max(peak,pending);
   if(path!==paths[0])await new Promise(resolve=>gates.push(resolve));pending--;return {items:[photo(path)],failures:[]};
  }
 },{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
 try{
  const {default:App}=await import(`/src/App.tsx?import-cancel=${Date.now()}`);root.render(React.createElement(App));
  await t.waitFor(()=>host.querySelector('[aria-label="项目管理"]')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Empty workspace not ready');
  [...host.querySelectorAll('button')].find(b=>b.textContent.trim()==='导入照片').click();await t.waitFor(()=>gates.length===2&&host.querySelector('.photo-row'),'Import did not bound parallel inspection or show the first photo');
  const progress=host.querySelector('.import-progress progress');
  t.assert(progress?.value===1&&progress.max===20&&!host.querySelector('.filmstrip-body').hidden,'First import count, preview and filmstrip disagree');
  const exportButton=host.querySelector('[aria-label="导出照片"]');
  t.assert(exportButton.disabled&&host.querySelector('[aria-label="拼图"]').disabled,'An in-progress import can start an export');
  const stop=[...host.querySelectorAll('button')].find(b=>b.textContent.trim()==='停止后续导入');t.assert(stop,'Import stop control missing');stop.click();await t.frame();t.assert(stop.disabled,'Repeated stop was not disabled');
  gates.forEach(resolve=>resolve());await t.waitFor(()=>!host.querySelector('.import-progress'),'Cancelled import did not settle');
  await t.waitFor(()=>JSON.parse(localStorage.getItem(key)).paths.length===1,'Completed photo was not saved after cancellation');
  const snapshot=JSON.parse(localStorage.getItem(key));t.assert(calls.length===3&&peak===2,'Cancellation scheduled extra originals or exceeded two concurrent decodes');
  t.assert(snapshot.paths.length===1&&snapshot.paths[0]===paths[0],'Cancellation discarded completed photos or added late results');
  t.assert(!exportButton.disabled,'The completed photo cannot export after the import stops');
  t.assert(host.querySelector('.status-bar').textContent.includes('已停止导入'),'Cancellation feedback missing');
  return {completedPhotoPreserved:true,pendingResultsIgnored:true,subsequentPhotosNotScheduled:true,peakDecodes:peak};
 }finally{gates.forEach(resolve=>resolve());root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
