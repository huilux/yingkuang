(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const key='yingkuang-session-v2',saved=localStorage.getItem(key);
 const photos=Array.from({length:150},(_,i)=>({id:`metadata-${i}`,path:`/filter/${i}.jpg`,fileName:`photo-${i}.jpg`,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{camera:i%2?'Canon':'Sony',lens:i<10?'35mm':'50mm',iso:`ISO${100+i*10}`,capturedAt:`2026:10:${i%2?'20':'19'} 12:00:00`,focalLength:i<10?'35mm':'50mm'}}));
 localStorage.setItem(key,JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,checkedPaths:[photos[149].path]}));
 mockIPC((command,args)=>{if(command==='inspect_images_resilient')return {items:photos.filter(p=>args.paths.includes(p.path)),failures:[]};if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};},{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host),session=()=>JSON.parse(localStorage.getItem(key));
 const input=async(label,value)=>{t.change(host.querySelector(`[aria-label="${label}"]`),value);await t.frame();};
 const select=async(label,value)=>{const node=host.querySelector(`select[aria-label="${label}"]`);Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();};
 const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
 try{
  const {default:App}=await import(`/src/App.tsx?metadata-filter=${Date.now()}`);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.virtual-photo-list')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Metadata batch did not restore');
  const original=JSON.stringify(session().documentsByPath),order=JSON.stringify(session().paths);host.querySelector('.photo-filters').open=true;await t.frame();
  await input('筛选相机','sony');await input('筛选镜头','35');await input('筛选 ISO 下限','120');await input('筛选 ISO 上限','180');await input('筛选开始日期','2026-10-19');await input('筛选结束日期','2026-10-19');
  t.assert(host.querySelectorAll('.photo-row').length===4,'Combined metadata filters failed');await select('照片列表排序','iso');await select('照片排序方向','desc');
  t.assert(host.querySelector('.photo-open-button').getAttribute('aria-label')==='预览 photo-8.jpg','Numeric sort order incorrect');
  host.querySelector('[aria-label="勾选 photo-8.jpg"]').click();await t.frame();host.querySelector('[aria-label="勾选 photo-2.jpg"]').dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}));await t.frame();
  t.assert(session().checkedPaths.length===5&&session().checkedPaths.includes(photos[149].path),'Shift selection lost hidden selection or range');
  host.querySelector('[aria-label="取消勾选 photo-4.jpg"]').dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}));await t.frame();t.assert(session().checkedPaths.length===2&&session().checkedPaths.includes(photos[2].path),'Shift uncheck range failed');
  t.assert(host.querySelector('.photo-list').clientHeight>=50,'Expanded metadata filters leave no photo strip');
  host.querySelector('[aria-label="导出照片"]').click();await t.frame();t.assert(host.querySelector('.export-filter-notice').textContent.includes('1'),'Hidden selection not disclosed for export');host.querySelector('[data-export-close]').click();await t.frame();
  button('清除筛选').click();await t.frame();t.assert(host.querySelector('.virtual-photo-list')&&host.querySelectorAll('.photo-row').length<40,'Clear filter broke virtualization');t.assert(JSON.stringify(session().paths)===order&&JSON.stringify(session().documentsByPath)===original,'Filtering/sorting changed project order or edits');
  return {combinedMetadataFilters:true,numericSort:true,shiftRangeSelectAndUnselect:true,hiddenSelectionPreserved:true,projectOrderAndEditsPreserved:true,virtualizedAfterReset:true};
 }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
