(async()=>{
 const originalError=console.error,duplicateKeys=[];console.error=(...args)=>{if(String(args[0]).includes('Encountered two children with the same key'))duplicateKeys.push(args);originalError(...args);};
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{createDefaultDocument,resolveLayerText}=await import('/src/editor-model.ts');
 const {layoutWatermarkText}=await import('/src/watermark-text.ts');
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),design=createDefaultDocument();delete design.distributions;delete design.alignments;
 const pattern='{camera}[[ · {lens}]]\n{capturedAt|YYYY-MM-DD} · {iso}';
 design.layers=[{...design.layers[0],id:'smart-caption',name:'智能文字',source:'custom',customValue:pattern,fontFamily:'Space Mono',fontSize:32,region:'canvas',x:.5,y:.5,visible:true,textOptions:{variables:true,maxWidth:40,wrap:true,minFontSize:8}}];
 const photos=[{id:'smart-a.jpg',path:'smart-a.jpg',fileName:'smart-a.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{camera:'Camera A',lens:'Long Lens Model '.repeat(4),iso:'ISO100',capturedAt:'2026:10:19 08:09:10'}},{id:'smart-b.jpg',path:'smart-b.jpg',fileName:'smart-b.jpg',width:400,height:600,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{camera:'Camera B',iso:'ISO12800',capturedAt:'2026:10:20 11:12:13'}}];
 localStorage.setItem(key,JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,checkedPaths:photos.map(p=>p.path),documentsByPath:Object.fromEntries(photos.map(p=>[p.path,design])),exportSettings:{directory:'/out',range:'all'}}));
 let exported,calls=0;
 mockIPC((command,args)=>{
  if(command==='inspect_images_resilient')return {items:photos.filter(p=>args.paths.includes(p.path)),failures:[]};
  if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};
  if(command==='preflight_export')return {ready:true,total:args.request.items.length,errors:[],warnings:[]};
  if(command==='export_images'){exported=args.request;calls++;return {elapsedMs:1,total:args.request.items.length,succeeded:args.request.items.length,failed:0,skipped:0,cancelled:false,outputDirectory:'/out',failures:[],warnings:[]};}
 },{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host),session=()=>JSON.parse(localStorage.getItem(key));
 const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
 const select=async(label,value)=>{const input=host.querySelector(`select[aria-label="${label}"]`);Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();};
 try{
  const {default:App}=await import(`/src/App.tsx?smart-text=${Date.now()}`);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Smart-text project did not restore');
  const ctx=await t.context(host);await document.fonts.ready;await t.frame();const layer=design.layers[0],resolved=resolveLayerText(layer,photos[0]),wrapped=layoutWatermarkText(layer,resolved);
  t.assert(wrapped.width<=400.1&&wrapped.text.split('\n').length>2,'Long caption was not wrapped within its width');
  const node=ctx.world.findOne('#smart-caption').findOne('Text');t.near(node.width(),wrapped.width,'Canvas wrapper width',.2);t.near(node.height(),wrapped.height,'Canvas wrapper height',.2);
  host.querySelector('[aria-label="导出照片"]').click();await t.frame();button('预检并开始导出').click();await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Smart text did not export');
  t.assert(exported.items.length===2,'Export omitted a photo');for(const [i,item] of exported.items.entries()){
   const output=item.document.layers[0];t.assert(!output.textOptions&&output.source==='custom'&&!output.customValue.includes('{camera}'),'Native request retained executable-looking template markers');
   const flattened=output.customValue.replace(/\n/g,'');t.assert(flattened.includes(i?'ISO12800':'ISO100')&&flattened.includes(i?'2026-10-20':'2026-10-19'),`Photo-specific variables/date format were not frozen: ${JSON.stringify(output)}`);
  }
  t.assert(session().documentsByPath[photos[0].path].layers[0].customValue===pattern&&session().documentsByPath[photos[0].path].layers[0].fontSize===32,'Export replaced the author template or font size');button('关闭').click();await t.frame();
  host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('[aria-label="选择图层 智能文字"]').click();await t.frame();host.querySelector('.smart-text-controls').open=true;await t.frame();
  const width=host.querySelector('[aria-label="文字限宽数值"]');width.focus();t.change(width,70);width.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await t.frame();
  [...host.querySelectorAll('.smart-text-controls label')].find(label=>label.textContent==='保持字号，自动换行').querySelector('input').click();await t.frame();
  const shrunk=layoutWatermarkText(session().documentsByPath[photos[0].path].layers[0],resolved);t.assert(shrunk.fontSize<32&&shrunk.width<=700.1,'Unwrapped caption did not shrink');
  const height=host.querySelector('[aria-label="文字限高数值"]');
  height.focus();t.change(height,2.2);height.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await t.frame();
  const fitted=layoutWatermarkText(session().documentsByPath[photos[0].path].layers[0],resolved);
  t.assert(!fitted.overflow&&fitted.height<=22.05&&fitted.fontSize<shrunk.fontSize&&fitted.text===resolved,'Caption height did not fit both lines');
  const slider=host.querySelector('input[type="range"][aria-label="文字限高"]');
  slider.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
  for(const value of [4,5,6]){t.change(slider,value);await t.frame();}
  slider.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));await t.frame();
  const savedHeight=()=>session().documentsByPath[photos[0].path].layers[0].textOptions.maxHeight;
  t.assert(savedHeight()===6,'Height slider did not update the note');
  host.querySelector('[aria-label="撤销"]').click();await t.frame();
  t.assert(savedHeight()===2.2,'One slider drag must undo in a single step');
  host.querySelector('[aria-label="预览 smart-b.jpg"]').click();await t.frame();host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('[aria-label="选择图层 智能文字"]').click();await t.frame();host.querySelector('.smart-text-controls').open=true;
  const caption=host.querySelector('[aria-label="文字内容"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(caption,'{lens}');caption.dispatchEvent(new Event('input',{bubbles:true}));await t.frame();await select('文字参数缺失策略','error');
  host.querySelector('[aria-label="导出照片"]').click();await t.frame();t.assert(host.querySelector('.export-issues')?.textContent.includes('缺少参数')&&calls===1,'Required missing parameter was not blocked');host.querySelector('[data-export-close]').click();await t.frame();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(caption,'Before  After');caption.dispatchEvent(new Event('input',{bubbles:true}));await t.frame();
  caption.focus();caption.setSelectionRange(7,7);await select('插入文字参数','camera');
  t.assert(session().documentsByPath[photos[1].path].layers[0].customValue==='Before {camera} After','Variable was not inserted at the cursor');
  t.assert(host.querySelector('.variable-result').textContent.includes('Before Camera B After'),'Variable result does not follow current photo');
  host.querySelector('[aria-label="撤销"]').click();await t.frame();
  t.assert(session().documentsByPath[photos[1].path].layers[0].customValue==='Before  After','Variable insertion did not undo in one step');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(caption,'x'.repeat(2000));caption.dispatchEvent(new Event('input',{bubbles:true}));await t.frame();
  caption.setSelectionRange(2000,2000);await select('插入文字参数','camera');
  t.assert(host.querySelector('.text-content-editor [role="alert"]')&&session().documentsByPath[photos[1].path].layers[0].customValue.length===2000,'Oversized variable insertion was not safely rejected');
  t.assert(!duplicateKeys.length,'Single-layer text controls reuse duplicate React keys');
  return {variablesAndDatesFrozen:true,optionalMissingOmitted:true,wrapFits:true,shrinkFits:true,heightFits:true,authorTemplateUnchanged:true,requiredMissingBlocks:true,perPhotoMetadata:true};
 }finally{console.error=originalError;root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
