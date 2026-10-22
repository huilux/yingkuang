(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const {emit,TauriEvent}=await import('/node_modules/@tauri-apps/api/event.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const key='yingkuang-session-v2',saved=localStorage.getItem(key);
  const photo={id:'help',path:'help.jpg',fileName:'help.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  localStorage.setItem(key,JSON.stringify({paths:[photo.path],activePath:photo.path,documentsByPath:{[photo.path]:createDefaultDocument()},exportSettings:{directory:'/tmp',range:'current'}}));
  let resolutions=0;
  mockIPC(command=>{
    if(command==='resolve_photo_paths'){resolutions++;return {paths:[],failures:[],ignored:0};}
    if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);let root=createRoot(host);
  const help=()=>host.querySelector('.keyboard-help');
  const press=async(target,key,extra={})=>{const event=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});target.dispatchEvent(event);await t.frame();return event;};
  const open=()=>host.querySelector('[aria-label="快捷键帮助"]');
  try{
    const {default:App}=await import(`/src/App.tsx?keyboard-help=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Help editor missing');host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('.layer-main').click();await t.frame();
    const stored=()=>JSON.stringify(JSON.parse(localStorage.getItem(key)).documentsByPath[photo.path]);
    const original=stored(),selection=host.querySelector('.layer-row.selected')?.textContent;
    open().focus();open().click();await t.frame();
    t.assert(help()&&help().contains(document.activeElement),'Help did not open with a focus boundary');
    const bounds=help().getBoundingClientRect();t.assert(bounds.top>=0&&bounds.bottom<=innerHeight&&bounds.left>=0&&bounds.right<=innerWidth,'Help escapes the viewport');
    const close=host.querySelector('[aria-label="关闭快捷键帮助"]'),back=[...help().querySelectorAll('button')].at(-1);
    back.focus();await press(back,'Tab');t.assert(document.activeElement===close,'Tab escapes help');await press(close,'Tab',{shiftKey:true});t.assert(document.activeElement===back,'Reverse Tab escapes help');
    for(const key of ['Delete','ArrowRight','F11','?'])await press(back,key);
    await press(back,'z',{ctrlKey:true});t.assert(stored()===original&&!host.querySelector('.result-preview-dialog'),'Help keys changed the editor or opened preview');
    await emit(TauriEvent.DRAG_DROP,{paths:['/ignored.jpg'],position:{x:20,y:30}});await t.frame();t.assert(resolutions===0,'Photo drop imported behind shortcut help');
    await press(back,'Escape');t.assert(!help()&&document.activeElement===open(),'Closing help did not restore its trigger');
    const canvas=host.querySelector('.design-canvas');canvas.focus();await press(canvas,'?',{shiftKey:true});t.assert(help(),'Question mark did not open help from the editor');
    await press(document.activeElement,'Escape');t.assert(document.activeElement===canvas,'Help shortcut lost canvas focus');
    t.assert(host.querySelector('.layer-row.selected')?.textContent===selection,'Help changed the layer selection');
    const field=host.querySelector('[aria-label="字号数值"]');field.focus();await press(field,'?',{shiftKey:true});t.assert(!help(),'Typing a question mark in an input opened help');field.blur();
    await t.watermarkPage(host,'排版');const combo=host.querySelector('[role="combobox"][aria-label="所属区域"]');combo.focus();await press(combo,'?',{shiftKey:true});t.assert(!help(),'Help intercepted combobox input');
    canvas.focus();for(const extra of [{ctrlKey:true},{metaKey:true},{altKey:true},{repeat:true},{isComposing:true}]){await press(canvas,'?',extra);t.assert(!help(),'Modified, repeating or composing input opened help');}
    const ctx=await t.context(host),node=ctx.world.findOne('.watermark-layer');await t.centerNode(ctx,node);
    const grab=t.screen(ctx,node,{x:node.findOne('Text').width()/2-3,y:0});
    t.mouse(ctx.content,'mousedown',grab);await t.frame();t.mouse(window,'mousemove',{x:grab.x+24,y:grab.y+12});await t.frame();
    await press(canvas,'?',{shiftKey:true});t.assert(!help(),'Help opened during a canvas drag');await press(canvas,'Escape');t.mouse(window,'mouseup',grab,0);await t.frame();
    [...host.querySelectorAll('button')].find(item=>item.textContent.trim()==='导出当前').click();await t.frame();
    const cancel=host.querySelector('[data-export-close]');await press(cancel,'?',{shiftKey:true});t.assert(!help()&&host.querySelector('.export-dialog'),'Help opened over another dialog');cancel.click();await t.frame();
    t.assert(stored()===original,'Help or cancelling a drag changed the document: '+stored());
    t.assert(host.querySelector('[aria-label="撤销"]').disabled,'Help or cancelling a drag changed history');
    root.unmount();localStorage.setItem(key,JSON.stringify({paths:[]}));root=createRoot(host);root.render(React.createElement(App));
    await t.waitFor(()=>open(),'Empty editor missing');open().focus();await press(open(),'?',{shiftKey:true});t.assert(help()&&!host.querySelector('.photo-row'),'Shortcut help requires an imported photo');
    return {buttonAndShortcut:true,viewportBounded:true,focusTrappedAndRestored:true,noBackgroundEditing:true,inputAndComboboxGuards:true,modifierRepeatAndIMEGuards:true,otherModalAndDragGuards:true,nativeDropBlocked:true,emptyEditor:true,documentSelectionAndHistoryUnchanged:true};
  }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
