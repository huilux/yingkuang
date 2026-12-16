(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{createDefaultDocument}=await import('/src/editor-model.ts');
 const prefsKey='yingkuang-ui-preferences-v1',savedPrefs=localStorage.getItem(prefsKey);localStorage.setItem(prefsKey,JSON.stringify({version:1,textScale:1.3,libraryWidth:264,inspectorWidth:332,libraryVisible:true,inspectorVisible:true}));
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),source=createDefaultDocument();delete source.distributions;delete source.alignments;
 source.layers=[0,1].map(i=>({...source.layers[0],id:`batch-sync-${i}`,name:`同步 ${i}`,source:'custom',customValue:`Source ${i}`,fontSize:30+i,x:.3+i*.4}));
 const target=structuredClone(source);target.layers.forEach((layer,i)=>{layer.customValue=`Independent ${i}`;layer.fontSize=12;});target.frame.paddingX=15;
 const crop={x:.1,y:.1,width:.8,height:.8,rotation:90};
 localStorage.setItem(key,JSON.stringify({paths:['source.jpg','target.jpg'],activePath:'source.jpg',checkedPaths:['source.jpg','target.jpg'],documentsByPath:{'source.jpg':source,'target.jpg':target},cropsByPath:{'target.jpg':crop}}));
 mockIPC((command,args)=>command==='inspect_images_resilient'?{items:args.paths.map(path=>({id:path,path,fileName:path,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}})),failures:[]}:command==='load_editor_photo'?'/demo.jpg':undefined,{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host),session=()=>JSON.parse(localStorage.getItem(key));
 const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text),check=text=>host.querySelector(`.batch-sync-dialog input[aria-label="${text}"]`);
 try{
  const {default:App}=await import(`/src/App.tsx?batch-sync=${Date.now()}`);root.render(React.createElement(App));await t.waitFor(()=>session().paths.length===2&&host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Sync workspace not ready');
  const before=JSON.stringify(session().documentsByPath);const trigger=host.querySelector('.library-batch-button');trigger.focus();trigger.click();await t.waitFor(()=>host.querySelector('.batch-sync-dialog'),'Selective sync dialog missing');t.assert(host.querySelector('.batch-sync-dialog footer').getBoundingClientRect().bottom<=innerHeight,'Large-text synchronization footer is clipped');
  const dialog=host.querySelector('.batch-sync-dialog');
  await t.waitFor(()=>dialog.querySelector('.batch-samples img'),'Missing rendered target preview');
  t.assert(dialog.querySelector('.batch-samples figcaption').textContent.includes('target.jpg') &&
    dialog.querySelector('.batch-review-summary').textContent.includes('将更新 1 张'),'Preview missed the rotated target');
  t.assert(dialog.querySelector('.batch-sync-content').getBoundingClientRect().bottom <= dialog.querySelector('footer').getBoundingClientRect().top + 1, 'Preview overlaps footer');
  t.assert(dialog.querySelector('h2').textContent==='批量复制设置'&&!dialog.querySelector('details').open,'Copy settings title or collapsed advanced options missing');
  t.assert(check('相框外观').checked&&check('四边文字区域').checked&&!check('字体与外观').checked&&!check('文字内容与参数项').checked&&!check('手动填写的参数值').checked,'Copy defaults changed');
  for(const input of dialog.querySelectorAll('input[aria-describedby]'))t.assert(document.getElementById(input.getAttribute('aria-describedby'))?.textContent.trim(),'Copy option has no readable explanation');
  t.assert(check('仅复制选中的水印元素').disabled,'An empty element selection can still restrict copying');
  check('相框外观').click();check('四边文字区域').click();await t.frame();t.assert(dialog.querySelector('.batch-review-summary').textContent.includes('无变化 1 张'),'Stale preview count');t.assert(button('复制到 1 张照片').disabled,'No settings selected still allows copying');
  button('整套画布').click();await t.frame();t.assert(!button('复制到 1 张照片').disabled&&!host.querySelector('.batch-sync-fields'),'Whole mode is blocked by unchecked partial options');
  button('指定设置').click();await t.frame();t.assert(button('复制到 1 张照片').disabled&&!check('相框外观').checked&&!check('四边文字区域').checked,'Mode switching lost partial selections');
  dialog.querySelector('summary').click();await t.frame();check('也修改已锁定的元素').click();await t.frame();t.assert(button('复制到 1 张照片').disabled,'Unlock option alone counts as a copied setting');
  t.assert(document.getElementById(check('手动填写的参数值').getAttribute('aria-describedby')).textContent.includes('清除'),'Manual parameter replacement does not explain clearing target values');
  check('补上缺少的水印元素').click();await t.frame();t.assert(!button('复制到 1 张照片').disabled,'Adding missing elements cannot be applied on its own');
  const cancel=button('取消');cancel.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));cancel.click();await t.frame();t.assert(JSON.stringify(session().documentsByPath)===before,'Cancel changed photo documents');t.assert(document.activeElement===trigger&&trigger.getClientRects().length,'Sync dialog did not return focus to its visible filmstrip trigger');
  host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('[aria-label="选择图层 同步 0"]').click();await t.frame();host.querySelector('.library-batch-button').click();await t.frame();
  for(const label of ['相框外观','四边文字区域','字体与外观','仅复制选中的 1 个水印元素'])check(label).click();await t.frame();button('复制到 1 张照片').click();await t.frame();
  const result=session();t.assert(result.documentsByPath['target.jpg'].layers[0].fontSize===30&&result.documentsByPath['target.jpg'].layers[1].fontSize===12,'Selected style scope was not respected');
  t.assert(result.documentsByPath['target.jpg'].layers[0].customValue==='Independent 0'&&result.documentsByPath['target.jpg'].frame.paddingX===15,'Style sync replaced independent text or frame');t.assert(JSON.stringify(result.cropsByPath['target.jpg'])===JSON.stringify(crop),'Selective sync changed crop');
  host.querySelector('[aria-label="预览 target.jpg"]').click();await t.frame();host.querySelector('[aria-label="撤销"]').click();await t.frame();t.assert(session().documentsByPath['target.jpg'].layers[0].fontSize===12,'Batch undo after photo switch failed');
  host.querySelector('[aria-label="重做"]').click();await t.frame();t.assert(session().documentsByPath['target.jpg'].layers[0].fontSize===30,'Batch redo failed');t.assert(JSON.stringify(session().documentsByPath['source.jpg'])===JSON.stringify(source),'Sync changed its source');
  return {mergedModes:true,modeSwitchPreservesOptions:true,plainLanguageOptions:true,copyDefaultsPreserved:true,advancedCollapsed:true,emptySelectionBlocked:true,cancelSafe:true,filmstripFocusRestored:true,selectedStyleOnly:true,independentContentFrameCropPreserved:true,sourceUnchanged:true,oneStepUndoAfterSwitch:true,redo:true};
 }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);savedPrefs===null?localStorage.removeItem(prefsKey):localStorage.setItem(prefsKey,savedPrefs);}
})();
