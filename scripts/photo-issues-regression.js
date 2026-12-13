(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{createDefaultDocument}=await import('/src/editor-model.ts');
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),good=createDefaultDocument(),bad=createDefaultDocument();
 for(const doc of [good,bad]){delete doc.distributions;delete doc.alignments;}
 const base={...good.layers[0],source:'custom',customValue:'Ready',fontFamily:'Space Mono',region:'canvas',visible:true,locked:false};good.layers=[base];
 bad.layers=[{...base,id:'glyph',name:'缺少字形',customValue:String.fromCodePoint(0x10ffff)},{...base,id:'missing-lens',name:'镜头',source:'lens'},{...base,id:'required',name:'必填参数',customValue:'{iso}',textOptions:{variables:true,missing:'error'}},{...base,id:'missing-font',name:'缺失字体',fontFamily:'YingkuangFont'+'a'.repeat(64)},{...base,id:'overflow',name:'过长文字',customValue:'Long text '.repeat(20),textOptions:{maxWidth:1,minFontSize:80},fontSize:80}];
 const photos=['check-a.jpg','check-b.jpg'].map((path,index)=>({id:path,path,fileName:path,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{camera:'Camera'}}));
 const missingPaths=['/checked/check-missing.jpg','/unchecked/check-missing.jpg'];
 const replacement={...photos[0],id:'replacement',path:'/replacement.jpg',fileName:'replacement.jpg'};
 let finishRestore;
 const restoreGate=new Promise(resolve=>{finishRestore=resolve;});
 localStorage.setItem(key,JSON.stringify({paths:[...photos.map(p=>p.path),...missingPaths],activePath:photos[0].path,checkedPaths:[photos[0].path,missingPaths[0]],documentsByPath:{[photos[0].path]:good,[photos[1].path]:bad}}));
 mockIPC(async(command,args)=>{
  if(command==='inspect_images_resilient'){
   if(args.paths.includes(missingPaths[1]))await restoreGate;
   return {items:[...photos,replacement].filter(photo=>args.paths.includes(photo.path)),failures:missingPaths.filter(path=>args.paths.includes(path)).map(path=>({path,reason:'原图不存在'}))};
  }
  if(command==='plugin:dialog|open')return replacement.path;
  if(command==='load_editor_photo')return '/demo.jpg';
  if(command==='list_fonts')return {fonts:[],errors:[]};
 },{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2600';document.body.append(host);const root=createRoot(host),button=text=>[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===text),session=()=>JSON.parse(localStorage.getItem(key));
 try{
  const {default:App}=await import(`/src/App.tsx?photo-check=${Date.now()}`);root.render(React.createElement(App));
  await t.waitFor(()=>host.querySelector('.missing-photos summary')?.textContent.includes('1 张'),'First missing original did not load');
  const check=host.querySelector('[aria-label="检查照片"]');
  t.assert(check.disabled,'Batch check can open with an incomplete restoration and an unavailable relink action');
  finishRestore();
  await t.waitFor(()=>!check.disabled&&host.querySelector('.missing-photos summary')?.textContent.includes('2 张'),'Check fixture missing');
  await t.frame();const before=JSON.stringify(session().documentsByPath);
  check.click();await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.startsWith('已检查 2'),'Batch check did not complete');
  t.assert(host.querySelectorAll('.photo-check-row').length>=4,'Check omitted missing parameters, fonts or overflowing text');
  for(const message of ['缺少','缺少自定义字体','缺少字形','超出限宽'])t.assert(host.querySelector('.photo-check-list').textContent.includes(message),`Missing actionable issue: ${message}`);
  t.assert(host.querySelectorAll('.photo-check-group img').length===1,'One photo was repeated for each missing field');
  t.assert(host.querySelector('.check-problem strong[data-blocking=true]'),'Blocking issues were lost in optional warnings');
  const onlyBlocking=host.querySelector('.photo-check-controls input[type=checkbox]');
  onlyBlocking.click();await t.frame();
  t.assert(!host.querySelector('.check-fields')&&host.querySelector('.check-problem'),'Blocking filter hid errors or retained optional parameters');
  onlyBlocking.click();await t.frame();
  t.assert(host.querySelector('.check-fields [aria-label="定位 check-b.jpg 的镜头"]'),'Clearing the filter did not restore the layer locator');
  t.assert(JSON.stringify(session().documentsByPath)===before,'Checking changed authored documents');
  t.assert(host.querySelectorAll('.photo-check-missing button').length===2,'All scope omitted a missing original');
  for(const path of missingPaths)t.assert(host.querySelector('.photo-check-missing').textContent.includes(path)&&host.querySelector(`[aria-label="定位原图 ${path}"]`),'Same-name originals are indistinguishable');
  t.assert(button('已勾选 2'),'Selected scope omitted a checked missing original from the count');
  button('已勾选 2').click();await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.startsWith('已检查 1'),'Selected range did not finish');t.assert(!host.querySelector('.photo-check-row'),'Selected range includes unchecked photo');
  const missing=host.querySelector('.photo-check-missing');
  t.assert(missing?.textContent.includes(missingPaths[0])&&!missing.textContent.includes(missingPaths[1])&&missing.querySelector('button'),'Selected scope cannot locate the checked missing original');
  missing.querySelector('button').click();await t.waitFor(()=>host.querySelector('.relink-dialog'),'Relink did not open from the checked scope');
  t.assert(host.querySelector('.relink-dialog .relink-path').textContent===missingPaths[0],'Relink opened the wrong same-name original');
  host.querySelector('.relink-dialog [data-modal-initial]').click();await t.frame();
  t.assert(JSON.stringify(session().documentsByPath)===before&&session().checkedPaths.includes(missingPaths[0]),'Cancelling relink changed edits or checked originals');
  check.click();await t.waitFor(()=>button('全部 4')&&host.querySelector('.photo-check-row'),'All issues did not return');
  host.querySelector('[aria-label="定位 check-b.jpg 的镜头"]').click();await t.frame();
  t.assert(!host.querySelector('.photo-issues-dialog')&&host.querySelector('.selected-layer-header h2')?.textContent==='镜头','Issue did not locate the right layer');
  await t.waitFor(()=>document.activeElement===host.querySelector('.metadata-value-field input'),'Issue locator did not focus the editable value');
  t.assert(session().activePath===photos[1].path&&JSON.stringify(session().checkedPaths)===JSON.stringify([photos[0].path,missingPaths[0]]),'Locating changed batch selection');
  const {PhotoIssuesDialog}=await import('/src/PhotoIssuesDialog.tsx'),many={...good,layers:Array.from({length:100},(_,i)=>({...base,id:`missing-${i}`,source:'lens',name:`镜头 ${i}`}))};
  const manyMissing=Array.from({length:200},(_,i)=>({path:`/missing/photo-${i}.jpg`,reason:'原图不存在'}));
  root.render(React.createElement(PhotoIssuesDialog,{sets:{all:photos,selected:photos,hiddenSelected:0},documents:Object.fromEntries(photos.map(photo=>[photo.id,many])),checkedIds:photos.map(photo=>photo.id),missing:manyMissing,savedCheckedPaths:manyMissing.slice(0,150).map(item=>item.path),onClose:()=>{},onLocate:()=>{},onRelink:()=>{}}));await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.includes('提示 200'),'Large check did not complete');
  const missingRows=()=>host.querySelectorAll('.photo-check-missing button[aria-label]');
  t.assert(missingRows().length===100,`All missing originals rendered ${missingRows().length} rows before disclosure`);
  button('已勾选 152').click();await t.frame();
  t.assert(missingRows().length===100,'Checked missing originals did not bound initial rendering');
  button('继续显示缺失原图 · 还有 50 张').click();await t.frame();
  t.assert(missingRows().length===150&&missingRows()[149].getAttribute('aria-label').endsWith('/missing/photo-149.jpg'),'Remaining checked originals are missing or include unchecked originals');
  await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.includes('提示 200'),'Large checked scope did not complete');
  t.assert(host.querySelectorAll('.photo-check-row').length===100,'Large result list did not bound initial rendering');
  t.assert(host.querySelectorAll('.photo-check-group').length===1,'The first 100 fields should share one thumbnail');
  const dialog=host.querySelector('.photo-issues-dialog'),body=dialog.querySelector('.compact-dialog-body'),footer=dialog.querySelector('footer');t.assert(body.scrollHeight>body.clientHeight&&footer.getBoundingClientRect().bottom<=innerHeight,'Large issue results hide the actions or cannot scroll');
  [...host.querySelectorAll('button')].find(node=>node.textContent.includes('继续显示')).click();await t.frame();t.assert(host.querySelectorAll('.photo-check-row').length===200,'Remaining issues cannot be inspected');
  t.assert(host.querySelectorAll('.photo-check-group').length===2,'The second page did not retain a single group per photo');
  return {missingParameters:true,oneThumbnailPerPhoto:true,blockingFilter:true,missingFont:true,textOverflow:true,selectedRange:true,checkedMissingOriginalVisible:true,waitsForRestore:true,pagesMissingOriginals:true,documentsUntouched:true,locatesLayer:true,selectionPreserved:true};
 }finally{finishRestore();root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
