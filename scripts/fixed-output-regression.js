(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{createDefaultDocument,calculateGeometry}=await import('/src/editor-model.ts');
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),doc=createDefaultDocument(),photos=[{id:'fixed-a',path:'/fixed/a.jpg',fileName:'a.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}},{id:'fixed-b',path:'/fixed/b.jpg',fileName:'b.jpg',width:400,height:600,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}}];
 const {builtInTemplates}=await import('/src/editor-model.ts');
 const {applyTemplateMode}=await import('/src/template-layout.ts');
 const {resolveBrowserLayout}=await import('/src/browser-layout.ts');
 const byId=id=>builtInTemplates().find(tpl=>tpl.id===id);
 const narrowPhoto={...photos[0],id:'fixed-c',path:'/fixed/c.jpg',fileName:'c.jpg',metadata:{capturedAt:'2026:12:17 16:38:52'}};
 photos.push(narrowPhoto);
 const note=applyTemplateMode(byId('solid-white').layouts.landscape,byId('curated-film-polaroid'),narrowPhoto,'layers');
 const documents=Object.fromEntries(photos.map(p=>[p.path,p===narrowPhoto?note:doc]));
 localStorage.setItem(key,JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,checkedPaths:photos.map(p=>p.path),documentsByPath:documents,exportSettings:{directory:'/out',range:'all'}}));let exported;
 mockIPC((command,args)=>{if(command==='inspect_images_resilient')return {items:photos.filter(p=>args.paths.includes(p.path)),failures:[]};if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};if(command==='preflight_export')return {ready:true,total:photos.length,errors:[],warnings:[]};if(command==='export_images'){exported=args.request;return {total:photos.length,succeeded:photos.length,failed:0,skipped:0,cancelled:false,elapsedMs:1,outputDirectory:'/out',failures:[],warnings:[]};}},{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host),session=()=>JSON.parse(localStorage.getItem(key)),button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
 const select=async(label,value)=>{const input=host.querySelector(`select[aria-label="${label}"]`);Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();};
 try{
  const {default:App}=await import(`/src/App.tsx?fixed-output=${Date.now()}`);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Fixed-output editor not ready');host.querySelector('#tab-frame').click();await t.frame();
  await select('固定画布比例','1');const geometry=calculateGeometry(photos[0],session().documentsByPath[photos[0].path]);t.near(geometry.width/geometry.height,1,'Square canvas');const ctx=await t.context(host);t.near(ctx.world.clipWidth()/ctx.world.clipHeight(),1,'Actual canvas ratio',.01);
  host.querySelector('[aria-label="撤销"]').click();await t.frame();t.assert(session().documentsByPath[photos[0].path].frame.canvasRatio===undefined,'Canvas ratio did not undo');host.querySelector('[aria-label="重做"]').click();await t.frame();
  host.querySelector('[aria-label="导出照片"]').click();await t.frame();await select('成品尺寸','exact');const width=host.querySelector('[aria-label="精确成品宽度"]'),height=host.querySelector('[aria-label="精确成品高度"]');t.change(width,800);t.change(height,1000);await t.frame();t.assert(host.querySelector('.export-dialog').textContent.includes('800 × 1000'),'Exact dimensions not in export plan');
  await t.waitFor(()=>host.querySelector('.export-layout-image img')?.naturalWidth,'Export layout preview did not load');const preview=host.querySelector('.export-layout-image img');t.near(preview.naturalWidth/preview.naturalHeight,.8,'Export thumbnail does not match exact output ratio',.01);
  t.change(width,0);await t.frame();t.assert(button('预检并开始导出').disabled,'Invalid exact width allowed export');t.change(width,800);await t.frame();button('预检并开始导出').click();await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Exact batch did not export');
  t.assert(exported.items.length===photos.length&&exported.settings.width===800&&exported.settings.height===1000&&exported.items.every(item=>item.document.frame.canvasRatio===.8),'Frozen export did not use target canvas aspect');t.assert(session().documentsByPath[photos[0].path].frame.canvasRatio===1&&session().documentsByPath[photos[1].path].frame.canvasRatio===undefined,'Export replaced authored canvas ratios');
  const onCanvas=resolveBrowserLayout(note,narrowPhoto);
  const printed=exported.items.find(item=>item.path===narrowPhoto.path).document;
  t.assert(onCanvas.layers[0].fontSize<note.layers[0].fontSize,'Expected a constrained caption in the original frame');
  t.assert(printed.layers[0].fontSize===60&&printed.layers[1].fontSize===20,'Exact output reused fitted sizes instead of the authored caption and date');
  t.assert(session().documentsByPath[narrowPhoto.path].layers[0].fontSize===60,'Export stored its fitted font size');
  return {exactCaptionReflow:true,editorAspect:true,undoRedo:true,exactPlan:true,invalidSizeBlocks:true,bothOrientationsFrozen:true,authorDocumentsPreserved:true};
 }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
