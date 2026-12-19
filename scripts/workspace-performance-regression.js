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
  const projectInfo={id:'perf',path:'/generated/perf.yingkuang.json',name:'Perf',savedDigest:'0'.repeat(64)};
  // A thousand documents plus the bundled catalog can exceed WebKit's
  // inline quota. Exercise the desktop snapshot protocol in that case.
  const {createSessionStore}=await import('/src/session-snapshots.ts');
  const files=new Map();
  const nativeSnapshot=async(command,args)=>{
    if(command==='write_session_snapshot'){
      const bytes=new TextEncoder().encode(args.content);
      const hash=await digest.call(crypto.subtle,'SHA-256',bytes);
      const id=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
      files.set(id,args.content);
      return id;
    }
    if(command==='read_session_snapshot')return files.get(args.id);
    if(command==='release_session_snapshot')files.delete(args.id);
  };
  const snapshot=()=>{
    const value=JSON.parse(localStorage.getItem(key));
    if(value.format!=='yingkuang-session-snapshot-v1')return value;
    return {...JSON.parse(files.get(value.current)),...value.position};
  };
  const initial=JSON.stringify({paths,activePath:paths[0],checkedPaths:paths,projectInfo,documentsByPath:Object.fromEntries(paths.map(path=>[path,design]))});
  const digest=crypto.subtle.digest;
  localStorage.removeItem(key);
  await createSessionStore(key,nativeSnapshot).save(initial);
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:args.paths.map(path=>({id:path,path,fileName:path.split('/').pop(),width:6000,height:4000,megapixels:24,thumbnailDataUrl:'/demo.jpg',metadata:{}})),failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    return nativeSnapshot(command,args);
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);
  const root=createRoot(host),clone=window.structuredClone,write=Storage.prototype.setItem;
  let clones=0,writes=0,commits=0,digests=0;
  try {
    const {default:App}=await import(`/src/App.tsx?workspace-performance=${Date.now()}`);
    root.render(React.createElement(React.Profiler,{id:'workspace',onRender:()=>commits++},React.createElement(App)));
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
    await t.waitFor(()=>snapshot().documentsByPath[paths[0]].frame.blur===original+direction*10,'Gesture final state was not saved');
    host.querySelector('[aria-label="撤销"]').click();await t.frame();
    t.assert(Number(slider.value)===original,'Undo did not restore the complete gesture in the inspector');
    await t.waitFor(()=>snapshot().documentsByPath[paths[0]].frame.blur===original,'Undo was not saved after the coalescing interval');
    const ctx=await t.context(host);
    const background=()=>ctx.stage.findOne('.preview-backdrop')?.image();
    await t.waitFor(background,'Missing frame preview');
    const backdropEdge=Math.max(background().width,background().height);
    const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    await pause(500);
    async function scroll(node,axis) {
      node[axis]=15;
      await t.frame();
      const before=commits;
      for(let i=1;i<=8;i++){node[axis]=15+i*2;await t.frame();}
      t.assert(node[axis]===31,'Scroll fixture did not move');
      return commits-before;
    }
    const stripUpdates=await scroll(host.querySelector('.photo-list'),'scrollLeft');
    host.querySelector('[aria-label="照片总览"]').click();
    await t.frame();
    const grid=host.querySelector('.grid-viewport');
    const gridUpdates=await scroll(grid,'scrollTop');
    crypto.subtle.digest=function(...args){digests++;return digest.apply(this,args);};
    grid.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    await t.waitFor(()=>snapshot().activePath===paths[1],'Navigation was not saved');
    await pause(450);
    const counts={stripUpdates,gridUpdates,backdropEdge,digests};
    t.assert(stripUpdates<4 && gridUpdates<4 && backdropEdge<=560 && digests===0,
      'Extra work during photo navigation: '+JSON.stringify(counts));
    grid.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
    await t.waitFor(()=>digests>0,'Changing the checked set did not check for unsaved changes');
    return {photos:1000,...counts,documentClones:clones,writesDuringGesture,editMs:Math.round(editMs),nativeSnapshots:files.size,finalStateSaved:true,undoGrouped:true};
  }finally{crypto.subtle.digest=digest;window.structuredClone=clone;Storage.prototype.setItem=write;root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
