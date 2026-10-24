// Replay legal IME key sequences through the real app; no physical IME is required.
(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const keys=['yingkuang-session-v2','yingkuang-recent-projects-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]);
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;
  design.layers=[{...design.layers[0],id:'ime-text',name:'IME',source:'custom',customValue:'IME 2026',fontFamily:'Space Mono',fontSize:22,region:'canvas',x:.5,y:.6,visible:true,locked:false}];
  const photo={id:'ime',path:'ime.jpg',fileName:'ime.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  localStorage.setItem(keys[0],JSON.stringify({paths:[photo.path],activePath:photo.path,documentsByPath:{[photo.path]:design},exportSettings:{directory:'/tmp',range:'current',format:'jpeg',quality:85,suffixMode:'custom',suffix:'-frame'}}));
  let project,exported;
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='plugin:dialog|save')return '/projects/ime.yingkuang.json';
    if(command==='write_project_file'){project=JSON.parse(args.content);return;}
    if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
    if(command==='export_images'){exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/tmp',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const input=label=>host.querySelector(`input[aria-label="${label}"]`);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const session=()=>JSON.parse(localStorage.getItem(keys[0]));
  const press=async(target,key,extra={})=>{const event=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});target.dispatchEvent(event);await t.frame();return event;};
  const start=field=>{field.dispatchEvent(new CompositionEvent('compositionstart',{data:'',bubbles:true}));field.dispatchEvent(new CompositionEvent('compositionupdate',{data:'２',bubbles:true}));};
  const end=field=>field.dispatchEvent(new CompositionEvent('compositionend',{data:'',bubbles:true}));
  const composingKey=async(field,key)=>{const label=field.getAttribute('aria-label')??'text field';const event=await press(field,key,{isComposing:true});t.assert(host.querySelector('.crop-dialog, .export-dialog'),`Composing ${key} in ${label} closed the active dialog`);t.assert(!event.defaultPrevented,`IME ${key} default behavior was cancelled`);t.assert(document.activeElement===field,`IME ${key} moved focus`);};
  try{
    const {default:App}=await import(`/src/App.tsx?ime-regression=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'IME editor missing');
    button('裁切与旋转').click();await t.waitFor(()=>input('水平校正角度'),'Crop controls missing');
    const angle=input('水平校正角度');angle.focus();t.change(angle,12.5);await t.frame();angle.blur();await t.frame();
    angle.focus();t.change(angle,7.5);await t.frame();
    const cropFrame=host.querySelector('.crop-selection').getBoundingClientRect();start(angle);
    await composingKey(angle,'Escape');
    t.assert(host.querySelector('.crop-dialog'),'Composing Escape closed the crop window');
    t.assert(Number(input('水平校正滑块').value)===7.5,'Composing Escape discarded the pending crop preview');
    await composingKey(angle,'Enter');
    t.assert(host.querySelector('.crop-dialog')&&!session().cropsByPath?.[photo.path],'Composing Enter applied the crop');
    const after=host.querySelector('.crop-selection').getBoundingClientRect();for(const key of ['x','y','width','height'])t.near(after[key],cropFrame[key],`IME keys moved crop ${key}`,.1);
    end(angle);await press(angle,'Escape');
    t.assert(host.querySelector('.crop-dialog')&&Number(input('水平校正滑块').value)===12.5,'Ordinary Escape no longer cancels only the numeric draft');
    button('应用调整').click();await t.waitFor(()=>!host.querySelector('.crop-dialog'),'Crop apply did not close');
    t.assert(session().cropsByPath[photo.path].rotation===12.5,'Crop draft was lost after IME cancellation');
    host.querySelector('[aria-label="撤销"]').click();await t.frame();t.assert(!session().cropsByPath?.[photo.path],'Crop undo failed');
    host.querySelector('[aria-label="重做"]').click();await t.frame();t.assert(session().cropsByPath[photo.path].rotation===12.5,'Crop redo failed');
    const canvas=host.querySelector('.design-canvas');canvas.focus();await press(canvas,'s',{ctrlKey:true});await t.waitFor(()=>project&&!host.querySelector('.project-dialog'),'Saving the crop project failed');
    t.assert(project.session.cropsByPath[photo.path].rotation===12.5,'Project save missed the crop after IME editing');
    const documentBefore=JSON.stringify(session().documentsByPath[photo.path]);await t.openExport(host, 'current');await t.waitFor(()=>input('JPEG 质量数值'),'Export controls missing');
    const quality=input('JPEG 质量数值');quality.focus();t.change(quality,91);await t.frame();start(quality);
    await composingKey(quality,'Escape');t.assert(host.querySelector('.export-dialog')&&quality.value==='91'&&input('JPEG 质量').value==='85','IME Escape closed export or committed/discarded the quality draft');
    await composingKey(quality,'Enter');t.assert(host.querySelector('.export-dialog')&&input('JPEG 质量').value==='85','IME Enter committed export quality');end(quality);
    await press(quality,'Escape');t.assert(host.querySelector('.export-dialog')&&quality.value==='85'&&document.activeElement===input('JPEG 质量'),'Ordinary quality cancellation changed focus or closed export');
    // The modal boundary must also protect ordinary text controls, which do not use NumericInput.
    host.querySelector('#export-tab-naming').click();await t.frame();
    const suffix=[...host.querySelectorAll('.export-dialog label')].find(item=>item.textContent.startsWith('文件名后缀')).querySelector('input');suffix.focus();t.change(suffix,'-ime');await t.frame();start(suffix);
    await composingKey(suffix,'Escape');t.assert(host.querySelector('.export-dialog')&&suffix.value==='-ime','Composing Escape in text bypassed the modal guard');end(suffix);
    await press(suffix,'Escape');await t.waitFor(()=>!host.querySelector('.export-dialog'),'Ordinary Escape no longer closes export');
    await t.openExport(host, 'current');await t.waitFor(()=>input('JPEG 质量数值'),'Export did not reopen');input('JPEG 质量数值').focus();t.change(input('JPEG 质量数值'),91);await t.frame();await press(input('JPEG 质量数值'),'Enter');
    t.assert(document.activeElement===input('JPEG 质量')&&input('JPEG 质量').value==='91','Ordinary quality confirmation failed');
    button('预检并开始导出').click();await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Export after IME editing failed');
    t.assert(exported.settings.quality===91&&exported.items[0].crop.rotation===12.5&&JSON.stringify(exported.items[0].document)===documentBefore,'IME handling changed the export snapshot');
    return {composingEscapeKeepsCrop:true,composingEnterDoesNotApply:true,nativeIMEDefaultPreserved:true,cropFrameAndDraftPreserved:true,ordinaryEscapeCancelsDraft:true,cropUndoRedo:true,projectSave:true,exportDraftPreserved:true,plainTextModalGuard:true,ordinaryEscapeClosesDialog:true,ordinaryEnterConfirms:true,exportSnapshotPreserved:true};
  }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
