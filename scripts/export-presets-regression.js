(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const keys=['yingkuang-session-v2','yingkuang-export-presets-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]);
  const photo={id:'presets',path:'presets.jpg',fileName:'presets.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  localStorage.removeItem(keys[1]);localStorage.setItem(keys[0],JSON.stringify({paths:[photo.path],activePath:photo.path,documentsByPath:{[photo.path]:createDefaultDocument()},exportSettings:{directory:'/original-output',range:'current',targetKb:500,minQuality:40,size:'exact',width:800,height:1000}}));
  const calls=[],requests=[];let cancelling=false,resolvePending,blockRetry=false,rejectedRetry;
  const summary=(request,patch={})=>({total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:request.settings.directory,failures:[],warnings:[],...patch});
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='preflight_export'){
      calls.push('preflight');
      if(blockRetry)rejectedRetry=structuredClone(args.request);
      return {ready:!blockRetry,total:1,errors:blockRetry?['输出目录不存在']:[],warnings:[]};
    }
    if(command==='export_images'){
      calls.push('export');requests.push(structuredClone(args.request));
      if(cancelling)return new Promise(resolve=>{resolvePending=()=>resolve(summary(args.request,{cancelled:true}));});
      return summary(args.request,requests.length===1?{succeeded:0,failed:1,failures:[{path:photo.path,fileName:photo.fileName,reason:'Temporary disk error'}]}:{});
    }
    if(command==='cancel_export'){resolvePending?.();return;}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);let root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const openExport=async()=>{await t.openExport(host, 'current');await t.waitFor(()=>host.querySelector('.export-dialog'),'Preset dialog missing');};
  try{
    const {default:App}=await import(`/src/App.tsx?export-presets=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Preset editor missing');await openExport();
    const management=button('管理预设'),multiple=host.querySelector('.preset-multiple-toggle');
    const visible=element=>!!element.getClientRects().length;
    t.assert(management.getAttribute('aria-expanded')==='false'&&multiple.getAttribute('aria-expanded')==='false','Optional preset controls dominate the initial form');
    t.assert(!visible(host.querySelector('[aria-label="导出预设名称"]'))&&!visible(host.querySelector('[aria-label="导出规格 社交分享"]')),'Collapsed preset controls remain visible');
    const format=host.querySelector('[role="combobox"][aria-label="格式"]').getBoundingClientRect(),body=host.querySelector('.export-body').getBoundingClientRect();
    t.assert(format.top>=body.top&&format.bottom<=body.bottom,'Basic format is below the initial export viewport');
    const dropdown=host.querySelector('select[aria-label="导出预设"]');dropdown.value='social';dropdown.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();
    t.assert(!host.querySelector('[aria-label="限制 JPEG 文件大小"]').checked&&!JSON.parse(localStorage.getItem(keys[0])).exportSettings.width,'Applying an unlimited preset retained a previous JPEG limit or exact size');
    t.assert(host.querySelector('.directory-picker').textContent==='/original-output','Applying a preset replaced the directory');
    t.assert(host.querySelector('select[aria-label="元数据"]').value==='none','Privacy policy did not apply');
    const longEdge=[...host.querySelectorAll('label')].find(label=>label.textContent.includes('成品长边像素')).querySelector('input');t.assert(longEdge.value==='2400','Preset size did not apply');
    t.assert(host.querySelector('.preset-applied-state').textContent.includes('已应用'),'Preset application has no feedback');
    management.click();await t.frame();t.assert(visible(host.querySelector('[aria-label="导出预设名称"]')),'Preset manager did not expand');
    t.change(host.querySelector('[aria-label="导出预设名称"]'),'小图分享');await t.frame();button('另存导出预设').click();await t.frame();
    let savedPresets=JSON.parse(localStorage.getItem(keys[1])).presets;t.assert(savedPresets.length===3&&savedPresets[2].name==='小图分享','Save preset failed');
    t.assert(savedPresets[2].settings.directory===undefined&&savedPresets[2].settings.range===undefined,'Preset saved the private directory or photo range');
    t.assert(host.querySelector('.preset-feedback').textContent.includes('已保存'),'Saving a preset has no confirmation');
    t.change(host.querySelector('input[aria-label="JPEG 质量"]'),79);await t.frame();
    t.assert(host.querySelector('.preset-applied-state').textContent.includes('已调整'),'Manual preset changes are indistinguishable from the saved preset');
    button('更新导出预设').click();await t.frame();
    t.assert(JSON.parse(localStorage.getItem(keys[1])).presets[2].settings.quality===79,'Preset update failed');
    t.assert(host.querySelector('.preset-applied-state').textContent.includes('已应用')&&host.querySelector('.preset-feedback').textContent.includes('已更新'),'Updated preset status is stale');
    button('删除预设').click();await t.frame();t.assert(JSON.parse(localStorage.getItem(keys[1])).presets.length===2,'Preset delete failed');
    button('取消').click();await t.frame();root.unmount();root=createRoot(host);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.design-canvas'),'Preset restart missing');await openExport();
    host.querySelector('.preset-multiple-toggle').click();await t.frame();
    host.querySelector('[aria-label="导出规格 社交分享"]').click();host.querySelector('[aria-label="导出规格 高清留存"]').click();await t.frame();
    t.assert(host.querySelector('.multi-export-summary').textContent.includes('2 个规格'),'Multiple variant summary missing');
    t.assert(host.querySelector('.multi-export-summary').textContent.includes('2 份成品'),'Product count is wrong');
    host.querySelector('.preset-multiple-toggle').click();await t.frame();
    t.assert(!visible(host.querySelector('[aria-label="导出规格 社交分享"]'))&&host.querySelector('.preset-multiple-toggle').textContent.includes('已选 2'),'Collapsed selection lost its visible count');
    button('预检并开始导出').click();await t.waitFor(()=>button('重试失败项'),'Multi-variant result missing');
    t.assert(JSON.stringify(calls)===JSON.stringify(['preflight','preflight','export','export']),'A variant was written before all preflights passed');
    t.assert(requests[0].settings.longEdge===2400&&requests[1].settings.size==='original','Variants share one configuration');
    t.assert(requests[0].items[0].outputSuffix!==requests[1].items[0].outputSuffix,'Variants have colliding output suffixes');
    t.assert(host.querySelector('.result-list').textContent.includes('社交分享'),'Failure is not identified by variant');
    const originalStats=host.querySelector('.result-stats').textContent;
    blockRetry=true;
    button('重试失败项').click();await t.waitFor(()=>host.querySelector('.result-dialog [role="alert"]')?.textContent.includes('输出目录不存在'),'Failed retry preflight discarded the variant result');
    t.assert(requests.length===2&&JSON.stringify(rejectedRetry)===JSON.stringify(requests[0]),'Blocked retry changed the failed variant request or started export');
    t.assert(host.querySelector('.result-stats').textContent===originalStats,'Failed retry preflight changed the previous job counts');
    blockRetry=false;
    button('重试失败项').click();await t.waitFor(()=>requests.length===3&&host.querySelector('.result-dialog'),'Variant retry missing');
    t.assert(JSON.stringify(requests[2])===JSON.stringify(requests[0]),'Retry changed the failed snapshot or retried the successful variant');
    button('关闭').click();await t.frame();cancelling=true;await openExport();
    t.assert(host.querySelector('.preset-multiple-toggle').getAttribute('aria-expanded')==='true'&&visible(host.querySelector('[aria-label="导出规格 社交分享"]')),'Reopening a multi-variant export concealed active options');
    button('预检并开始导出').click();
    await t.waitFor(()=>resolvePending&&host.querySelector('.progress-dialog'),'Cancelable multi-variant job missing');button('取消后续任务').click();
    await t.waitFor(()=>host.querySelector('.result-dialog'),'Cancel result missing');
    t.assert(requests.length===4,'Cancel started another variant');
    t.assert(host.querySelector('.result-dialog').textContent.includes('未处理 1 张'),'Unopened variant was counted as processed');
    return {compactDefault:true,optionalControlsDisclosed:true,activeVariantCountVisible:true,applyPreservesDirectory:true,optionalFieldsIsolated:true,saveUpdateDelete:true,restart:true,allPreflightBeforeWrite:true,distinctOutputs:true,perVariantRetry:true,cancelStopsNextVariant:true};
  }finally{resolvePending?.();root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
