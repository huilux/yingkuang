(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const key='yingkuang-session-v2',saved=localStorage.getItem(key);
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;
  design.layers=Array.from({length:2},(_,i)=>({...design.layers[0],id:`precise-${i}`,name:`精确元素${i}`,source:'custom',customValue:`Name ${i}`,fontFamily:'Space Mono',fontSize:i?30:21.375,opacity:.72375,region:'canvas',x:.3+i*.4,y:.6,visible:true,locked:false}));
  design.frame.paddingX=3.125;design.frame.radius=4.375;
  const photos=['precise-a','precise-b'].map(id=>({id,path:`${id}.jpg`,fileName:`${id}.jpg`,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}}));
  localStorage.setItem(key,JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,documentsByPath:Object.fromEntries(photos.map(p=>[p.path,design])),exportSettings:{directory:'/tmp',range:'current',format:'jpeg',quality:85}}));
  let exported;
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:photos.filter(photo=>args.paths.includes(photo.path)),failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
    if(command==='export_images'){exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/tmp',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const input=label=>host.querySelector(`input[aria-label="${label}数值"]`);
  const stored=(i=0)=>JSON.parse(localStorage.getItem(key)).documentsByPath[photos[i].path];
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const select=async(i,shiftKey=false)=>{host.querySelector(`[aria-label="选择图层 精确元素${i}"]`).dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey}));await t.frame();};
  const undo=async()=>{host.querySelector('[aria-label="撤销"]').click();await t.frame();};
  const edit=async(label,value,key='Enter')=>{const field=input(label);t.assert(field,`${label} direct input missing`);field.focus();t.change(field,value);await t.frame();field.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));await t.frame();};
  try{
    const {default:App}=await import(`/src/App.tsx?precise-sliders=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Precision editor missing');host.querySelector('#tab-watermark').click();await t.frame();await select(0);
    t.assert(input('字号')&&input('字号').value==='21.375'&&input('透明度').value==='72.375','Imported fractional style was rounded by the new controls');
    const initial=JSON.stringify(stored());
    for(const label of ['字号','透明度']){input(label).focus();input(label).blur();await t.frame();}
    t.assert(JSON.stringify(stored())===initial&&host.querySelector('[aria-label="撤销"]').disabled,'Untouched style fields changed the template or history');
    await edit('字号',23.46);t.assert(stored().layers[0].fontSize===23.5&&stored().layers[1].fontSize===30,'Precise font edit affected the wrong layer');
    await undo();t.assert(JSON.stringify(stored())===initial&&host.querySelector('[aria-label="撤销"]').disabled,'One precise edit created multiple undo entries');
    host.querySelector('[aria-label="重做"]').click();await t.frame();t.assert(input('字号').value==='23.5','Precise edit did not redo');
    await edit('字号',99,'Escape');t.assert(input('字号').value==='23.5'&&stored().layers[0].fontSize===23.5,'Cancelling a draft changed the document');
    input('字号').focus();t.change(input('字号'),'');await t.frame();input('字号').blur();await t.frame();t.assert(input('字号').value==='23.5','Blank input became zero');
    await edit('字号',999);t.assert(stored().layers[0].fontSize===120,'Explicit font input ignored its limit');await undo();
    await select(1,true);await edit('透明度',66.6);t.assert(stored().layers.every(layer=>Math.abs(layer.opacity-.666)<1e-9),'Precise opacity did not update the whole selection');
    button('锁定所选').click();await t.frame();t.assert(input('字号').matches(':disabled')&&input('透明度').matches(':disabled'),'Locked selection leaves direct style input editable');button('解锁所选').click();await t.frame();
    host.querySelector('#tab-frame').click();await t.frame();
    input('照片圆角').closest('details').open = true;
    await t.frame();
    input('左右基础留白').focus();input('左右基础留白').blur();input('照片圆角').focus();input('照片圆角').blur();await t.frame();
    t.assert(stored().frame.paddingX===3.125&&stored().frame.radius===4.375,'Untouched frame inputs lost imported precision');
    const range=host.querySelector('input[aria-label="左右基础留白"]');
    const label=range.closest('.slider-field').querySelector('.scrub-label');
    const originalCapture=label.setPointerCapture;
    const pointer=(type,x)=>label.dispatchEvent(new PointerEvent(type,{clientX:x,pointerId:43,button:0,isPrimary:true,bubbles:true,cancelable:true}));
    label.setPointerCapture=()=>{}; // Synthetic events do not have a system pointer id.
    try {
      pointer('pointerdown',20);
      for (const x of [26,32,38,40]) {pointer('pointermove',x);await t.frame();}
      pointer('pointerup',40);await t.frame();
      t.near(stored().frame.paddingX,4.125,'Scrubbing lost document precision',.000001);
      await undo();
      t.near(stored().frame.paddingX,3.125,'Scrub gesture created multiple undo records',.000001);
      pointer('pointerdown',20);pointer('pointermove',60);await t.frame();
      range.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();
      t.near(stored().frame.paddingX,3.125,'Escape did not cancel scrubbing',.000001);
      label.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await t.frame();
      t.assert(stored().frame.paddingX!==3.125,'Double-click failed to restore template value');
      await undo();
      t.near(stored().frame.paddingX,3.125,'Template reset cannot be undone',.000001);
    } finally {label.setPointerCapture=originalCapture;}
    await edit('左右基础留白',5.34);await edit('照片圆角',6.27);t.assert(stored().frame.paddingX===5.3&&stored().frame.radius===6.3,'Frame inputs do not retain tenth-unit precision');
    const final=JSON.stringify(stored());
    host.querySelector(`[aria-label="预览 ${photos[1].fileName}"]`).click();await t.frame();
    t.assert(input('左右基础留白').value==='3.125'&&JSON.stringify(stored(1))===initial,'Switching photos copied the previous photo style');
    host.querySelector(`[aria-label="预览 ${photos[0].fileName}"]`).click();await t.frame();
    t.assert(JSON.stringify(stored())===final&&input('左右基础留白').value==='5.3','Returning to the photo lost the precise edits');
    await t.openExport(host, 'current');await t.waitFor(()=>input('JPEG 质量'),'Quality number field missing');await edit('JPEG 质量',85.6);
    t.assert(input('JPEG 质量').value==='86'&&JSON.stringify(stored())===final,'Export quality accepts fractions or changes the background document');
    button('预检并开始导出').click();await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Precise document export missing');
    t.assert(exported.settings.quality===86&&JSON.stringify(exported.items[0].document)===final,'Export snapshot differs from the precise canvas document');
    return {importedPrecisionPreserved:true,oneUndoPerCommit:true,redo:true,cancelAndBlankSafe:true,boundedInput:true,multiSelection:true,lockGuard:true,frameTenths:true,independentPhotos:true,integerQuality:true,exportSnapshotMatches:true};
  }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
