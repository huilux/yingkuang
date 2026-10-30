(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{createDefaultDocument}=await import('/src/editor-model.ts');
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),good=createDefaultDocument(),bad=createDefaultDocument();
 for(const doc of [good,bad]){delete doc.distributions;delete doc.alignments;}
 const base={...good.layers[0],source:'custom',customValue:'Ready',fontFamily:'Space Mono',region:'canvas',visible:true,locked:false};good.layers=[base];
 bad.layers=[{...base,id:'glyph',name:'缺少字形',customValue:String.fromCodePoint(0x10ffff)},{...base,id:'missing-lens',name:'镜头',source:'lens'},{...base,id:'required',name:'必填参数',customValue:'{iso}',textOptions:{variables:true,missing:'error'}},{...base,id:'missing-font',name:'缺失字体',fontFamily:'YingkuangFont'+'a'.repeat(64)},{...base,id:'overflow',name:'过长文字',customValue:'Long text '.repeat(20),textOptions:{maxWidth:1,minFontSize:80},fontSize:80}];
 const photos=['check-a.jpg','check-b.jpg'].map((path,index)=>({id:path,path,fileName:path,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{camera:'Camera'}}));
 localStorage.setItem(key,JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,checkedPaths:[photos[0].path],documentsByPath:{[photos[0].path]:good,[photos[1].path]:bad}}));
 mockIPC((command,args)=>command==='inspect_images_resilient'?{items:photos.filter(photo=>args.paths.includes(photo.path)),failures:[]}:command==='load_editor_photo'?'/demo.jpg':command==='list_fonts'?{fonts:[],errors:[]}:undefined,{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2600';document.body.append(host);const root=createRoot(host),button=text=>[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===text),session=()=>JSON.parse(localStorage.getItem(key));
 try{
  const {default:App}=await import(`/src/App.tsx?photo-check=${Date.now()}`);root.render(React.createElement(App));await t.waitFor(()=>host.querySelectorAll('.photo-row').length===2,'Check fixture missing');await t.frame();const before=JSON.stringify(session().documentsByPath);
  host.querySelector('[aria-label="检查照片"]').click();await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.startsWith('已检查 2'),'Batch check did not complete');
  t.assert(host.querySelectorAll('.photo-check-row').length>=4,'Check omitted missing parameters, fonts or overflowing text');
  for(const message of ['缺少','缺少自定义字体','缺少字形','超出限宽'])t.assert(host.querySelector('.photo-check-list').textContent.includes(message),`Missing actionable issue: ${message}`);
  t.assert(JSON.stringify(session().documentsByPath)===before,'Checking changed authored documents');
  button('已勾选 1').click();await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.startsWith('已检查 1'),'Selected range did not finish');t.assert(!host.querySelector('.photo-check-row'),'Selected range includes unchecked photo');
  button('全部 2').click();await t.waitFor(()=>host.querySelector('.photo-check-row'),'All issues did not return');
  host.querySelector('[aria-label="定位 check-b.jpg 的镜头"]').click();await t.frame();
  t.assert(!host.querySelector('.photo-issues-dialog')&&host.querySelector('.selected-layer-header h2')?.textContent==='镜头','Issue did not locate the right layer');
  t.assert(session().activePath===photos[1].path&&session().checkedPaths.length===1&&session().checkedPaths[0]===photos[0].path,'Locating changed batch selection');
  const {PhotoIssuesDialog}=await import('/src/PhotoIssuesDialog.tsx'),many={...good,layers:Array.from({length:100},(_,i)=>({...base,id:`missing-${i}`,source:'lens',name:`镜头 ${i}`}))};
  root.render(React.createElement(PhotoIssuesDialog,{photos,documents:Object.fromEntries(photos.map(photo=>[photo.id,many])),checkedIds:photos.map(photo=>photo.id),missing:[],onClose:()=>{},onLocate:()=>{},onRelink:()=>{}}));await t.waitFor(()=>host.querySelector('.photo-check-summary')?.textContent.includes('提示 200'),'Large check did not complete');
  t.assert(host.querySelectorAll('.photo-check-row').length===100,'Large result list did not bound initial rendering');
  const dialog=host.querySelector('.photo-issues-dialog'),body=dialog.querySelector('.compact-dialog-body'),footer=dialog.querySelector('footer');t.assert(body.scrollHeight>body.clientHeight&&footer.getBoundingClientRect().bottom<=innerHeight,'Large issue results hide the actions or cannot scroll');
  [...host.querySelectorAll('button')].find(node=>node.textContent.includes('继续显示')).click();await t.frame();t.assert(host.querySelectorAll('.photo-check-row').length===200,'Remaining issues cannot be inspected');
  return {missingParameters:true,missingFont:true,textOverflow:true,selectedRange:true,documentsUntouched:true,locatesLayer:true,selectionPreserved:true};
 }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
