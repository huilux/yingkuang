(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const keys=['yingkuang-session-v2','yingkuang-recent-projects-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]);
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;
  design.layers=[0,1].map(i=>({...design.layers[0],id:`boundary-${i}`,name:`数值${i}`,source:'custom',customValue:`Text ${i}`,fontFamily:'Space Mono',fontSize:i?30:21,opacity:i?.5:.7,region:'canvas',x:.3+i*.4,y:.6,visible:true,locked:false}));
  const photo={id:'boundary',path:'boundary.jpg',fileName:'boundary.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  localStorage.setItem(keys[0],JSON.stringify({paths:[photo.path],activePath:photo.path,documentsByPath:{[photo.path]:design}}));
  let project;
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='plugin:dialog|save')return '/projects/precision.yingkuang.json';
    if(command==='write_project_file'){project=JSON.parse(args.content);return;}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const stored=()=>JSON.parse(localStorage.getItem(keys[0])).documentsByPath[photo.path];
  const input=label=>host.querySelector(`input[aria-label="${label}数值"]`);
  const key=async(name,extra={})=>{const event=new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...extra});document.activeElement.dispatchEvent(event);await t.frame();return event;};
  const edit=async(label,value,finish='Enter')=>{input(label).focus();t.change(input(label),'');await t.frame();t.change(input(label),value);await t.frame();await key(finish);};
  const select=async(i,shiftKey=false)=>{host.querySelector(`[aria-label="选择图层 数值${i}"]`).dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey}));await t.frame();};
  const undo=()=>key('z',{ctrlKey:true});
  try{
    const {default:App}=await import(`/src/App.tsx?precise-boundaries=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Boundary editor missing');host.querySelector('#tab-watermark').click();await t.frame();await select(0);
    await edit('字号',23.46);
    t.assert(document.activeElement===host.querySelector('[aria-label="字号"]'),'Confirming a numeric edit lost editor focus');
    t.assert((await undo()).defaultPrevented&&stored().layers[0].fontSize===21,'Immediate keyboard undo after Enter failed');
    await key('z',{ctrlKey:true,shiftKey:true});t.assert(stored().layers[0].fontSize===23.5,'Immediate redo after numeric confirmation failed');
    await undo();await key('y',{ctrlKey:true});t.assert(stored().layers[0].fontSize===23.5,'Ctrl+Y after numeric confirmation failed');await undo();
    await edit('字号',44,'Escape');t.assert(document.activeElement===host.querySelector('[aria-label="字号"]')&&stored().layers[0].fontSize===21,'Cancelling numeric input lost focus or committed the draft');
    await select(1,true);
    t.assert(input('字号').value===''&&input('字号').placeholder==='多种'&&input('透明度').value==='','Mixed styles are presented as one shared numeric value');
    const initial=JSON.stringify(stored());
    input('字号').focus();input('字号').blur();await t.frame();
    t.assert(JSON.stringify(stored())===initial&&host.querySelector('[aria-label="撤销"]').disabled,'Pristine mixed input changed the selection');
    await edit('字号',21);t.assert(stored().layers.every(layer=>layer.fontSize===21),'Explicit same-value input did not unify mixed font sizes');
    await undo();t.assert(stored().layers[1].fontSize===30&&host.querySelector('[aria-label="撤销"]').disabled,'Unifying mixed values did not undo in one step');
    await key('z',{metaKey:true,shiftKey:true});t.assert(stored().layers.every(layer=>layer.fontSize===21),'Mixed-value redo failed');await undo();
    await edit('透明度',70);t.assert(stored().layers.every(layer=>layer.opacity===.7),'Explicit same-value opacity did not unify the selection');await undo();
    t.assert(stored().layers[0].opacity===.7&&stored().layers[1].opacity===.5,'Opacity undo did not restore each original value');
    await select(0);await edit('字号',24.6);await key('s',{ctrlKey:true});await t.waitFor(()=>project&&!host.querySelector('.project-dialog'),'Project shortcut after confirmation failed');
    t.assert(project.session.documentsByPath[photo.path].layers[0].fontSize===24.6,'Saved project missed the confirmed numeric input');
    input('字号').focus();t.change(input('字号'),25.3);await t.frame();project=undefined;await key('s',{ctrlKey:true});await t.waitFor(()=>project&&!host.querySelector('.project-dialog'),'Save with an active numeric draft failed');
    t.assert(project.session.documentsByPath[photo.path].layers[0].fontSize===25.3,'Save with active draft missed the latest input');
    return {confirmRestoresEditorFocus:true,immediateUndoRedo:true,cancelRestoresFocus:true,pristineMixedSafe:true,sameValueUnifies:true,mixedUndoRedo:true,opacityUnifies:true,saveAfterConfirmation:true,saveActiveDraft:true};
  }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
