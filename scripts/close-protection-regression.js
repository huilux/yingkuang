// Real window close requests must cross the same save/operation guard as the button.
(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,mockWindows,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const {emit}=await import('/node_modules/@tauri-apps/api/event.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const {createDefaultDocument}=await import('/src/editor-model.ts');
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),design=createDefaultDocument();
 delete design.distributions;delete design.alignments;
 design.layers=[{...design.layers[0],id:'close-caption',source:'custom',customValue:'Unsaved caption'}];
 const photo={id:'close.jpg',path:'close.jpg',fileName:'close.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
 let destroyed=0,written=0,failWrite=false,savePath='/projects/close.yingkuang.json',finishExport;
 const reports=[];
 for(const scenario of ['discard','save','clean','export','quick-save-failure']){
  let rejectWrite;
  localStorage.setItem(key,JSON.stringify({paths:[photo.path],activePath:photo.path,checkedPaths:[photo.path],documentsByPath:{[photo.path]:design},exportSettings:{directory:'/output',range:'current'}}));
  destroyed=0;written=0;failWrite=false;savePath='/projects/close.yingkuang.json';
  mockWindows('main');mockIPC((command,args)=>{
   if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
   if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};
   if(command==='plugin:window|destroy'){destroyed++;return;}
   if(command==='plugin:dialog|save')return savePath;
   if(command==='write_project_file'){
    if(scenario==='quick-save-failure')return new Promise((_,reject)=>{rejectWrite=reject;});
    if(failWrite)throw Error('Test disk full');written++;return;
   }
   if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
   if(command==='export_images')return new Promise(resolve=>{finishExport=()=>resolve({elapsedMs:1,total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/output',failures:[],warnings:[]});});
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text),dialog=()=>host.querySelector('.close-dialog');
  try{
   const {default:App}=await import(`/src/App.tsx?close-protection=${Date.now()}-${scenario}`);root.render(React.createElement(App));
   await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Close fixture did not restore');
   if(scenario==='quick-save-failure'){
    host.querySelector('.project-save-action').click();
    await t.waitFor(()=>rejectWrite,'Quick save did not begin');
    await emit('tauri://close-requested');await t.waitFor(dialog,'Close guard missing during quick save');
    rejectWrite(Error('Test disk full'));
    await t.waitFor(()=>dialog()?.querySelector('[role="alert"]')?.textContent.includes('Test disk full'),'Quick save failure missing from close guard');
    t.assert(!dialog().closest('[inert]') && dialog().contains(document.activeElement) && !host.querySelector('.project-dialog'),
      'Quick save failure stole focus from the close guard');
    button('返回应用').click();await t.frame();
    t.assert(!dialog()&&!destroyed,'Cannot return to the workspace after a failed save');
   }else if(scenario==='clean'){
    host.querySelector('[aria-label="项目管理"]').click();await t.frame();button('保存项目').click();await t.waitFor(()=>written===1&&!host.querySelector('.project-dialog'),'Initial save failed');
    await emit('tauri://close-requested');await t.waitFor(()=>destroyed===1,'System close did not exit a clean project');
    t.assert(!dialog(),'Clean saved project asked to save again');
   }else if(scenario==='export'){
    await t.openExport(host, 'current');await t.frame();button('预检并开始导出').click();await t.waitFor(()=>finishExport&&host.querySelector('.progress-dialog'),'Export did not begin');
    host.querySelector('[aria-label="关闭窗口"]').click();await t.waitFor(dialog,'Export close guard missing');
    t.assert(dialog().textContent.includes('正在')&&destroyed===0,'Running export was terminated');button('返回应用').click();await t.frame();
    host.querySelector('[aria-label="关闭窗口"]').click();await t.waitFor(dialog,'Second export close guard missing');button('停止后续导出并等待退出').click();await t.frame();t.assert(destroyed===0,'Waiting for export exited early');
    finishExport();await t.waitFor(()=>dialog()?.textContent.includes('保存项目后退出'),'Completed export did not recheck unsaved work');
    t.assert(destroyed===0,'Waiting close skipped unsaved project protection');button('返回应用').click();await t.waitFor(()=>host.querySelector('.result-dialog'),'Export was lost after cancelled close');
   }else{
    host.querySelector('[aria-label="关闭窗口"]').click();await t.frame();
    t.assert(dialog()&&destroyed===0,'Unsaved project close bypassed save protection');
    button('返回应用').click();await t.frame();t.assert(!dialog()&&destroyed===0,'Cancelling close changed work');
    await emit('tauri://close-requested');await t.waitFor(dialog,'System close bypassed the project guard');
    if(scenario==='discard'){button('不保存项目并退出').click();await t.waitFor(()=>destroyed===1,'Explicit exit did not close');}
    else{
     failWrite=true;button('保存项目后退出').click();await t.waitFor(()=>dialog()?.querySelector('[role="alert"]')?.textContent.includes('Test disk full'),'Save failure was not reported in close dialog');
     t.assert(destroyed===0,'Failed save closed the window');failWrite=false;savePath=null;button('保存项目后退出').click();await t.frame();t.assert(destroyed===0&&dialog(),'Cancelled save chooser closed the window');
     savePath='/projects/close.yingkuang.json';button('保存项目后退出').click();await t.waitFor(()=>destroyed===1,'Successful save did not close');t.assert(written===1,'Save before close wrote the project more than once');
    }
   }
   reports.push({scenario,protected:true});
  }finally{finishExport?.();finishExport=undefined;root.unmount();host.remove();clearMocks();}
 }
 saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);return reports;
})();
