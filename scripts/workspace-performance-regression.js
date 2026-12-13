// A real thousand-photo App must not clone the export range while editing.
(async () => {
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const key='yingkuang-session-v2',saved=localStorage.getItem(key),design=createDefaultDocument();
  delete design.distributions;delete design.alignments;
  design.layers=design.layers.map((layer,i)=>({...layer,source:'custom',customValue:`Caption ${i}`}));
  const paths=Array.from({length:1000},(_,i)=>`/generated/perf-${i}.jpg`);
  localStorage.setItem(key,JSON.stringify({paths,activePath:paths[0],checkedPaths:paths,documentsByPath:Object.fromEntries(paths.map(path=>[path,design]))}));
  mockIPC((command,args)=>command==='inspect_images_resilient'?{items:args.paths.map(path=>({id:path,path,fileName:path.split('/').pop(),width:6000,height:4000,megapixels:24,thumbnailDataUrl:'/demo.jpg',metadata:{}})),failures:[]}:command==='load_editor_photo'?'/demo.jpg':undefined,{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);
  const root=createRoot(host),clone=window.structuredClone,write=Storage.prototype.setItem;
  let clones=0,writes=0;
  try {
    const {default:App}=await import(`/src/App.tsx?workspace-performance=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.library-heading em')?.textContent==='1000'&&!host.querySelector('[aria-label="项目管理"]').disabled,'Thousand-photo workspace did not restore',15000);
    host.querySelector('#tab-frame').click();await t.frame();
    const slider=host.querySelector('[aria-label="模糊程度"]'),original=Number(slider.value),direction=original<Number(slider.max)-10?1:-1;
    window.structuredClone=function(value,...args){if(value?.version===1&&Array.isArray(value.layers))clones++;return clone.call(this,value,...args);};
    Storage.prototype.setItem=function(name,value){if(name===key)writes++;return write.call(this,name,value);};
    slider.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    const started=performance.now();
    for(let step=1;step<=10;step++){t.change(slider,original+direction*step);await t.frame();}
    const editMs=performance.now()-started,writesDuringGesture=writes;
    t.assert(clones<100,`Closed export dialog cloned the entire workspace: ${clones} document clones`);
    t.assert(writesDuringGesture<=1,`Gesture rewrote the complete session ${writesDuringGesture} times`);
    slider.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));await t.frame();
    await t.waitFor(()=>JSON.parse(localStorage.getItem(key)).documentsByPath[paths[0]].frame.blur===original+direction*10,'Gesture final state was not saved');
    host.querySelector('[aria-label="撤销"]').click();await t.frame();
    t.assert(Number(slider.value)===original,'Undo did not restore the complete gesture in the inspector');
    await t.waitFor(()=>JSON.parse(localStorage.getItem(key)).documentsByPath[paths[0]].frame.blur===original,'Undo was not saved after the coalescing interval');
    return {photos:1000,documentClones:clones,writesDuringGesture,editMs:Math.round(editMs),finalStateSaved:true,undoGrouped:true};
  }finally{window.structuredClone=clone;Storage.prototype.setItem=write;root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
