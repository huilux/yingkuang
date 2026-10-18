(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,mockWindows,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const key='yingkuang-session-v2',saved=localStorage.getItem(key);
  const images=[0,1].map(i=>{const c=document.createElement('canvas');c.width=i?800:1200;c.height=i?1200:800;const p=c.getContext('2d');p.fillStyle=i?'#336699':'#996633';p.fillRect(0,0,c.width,c.height);return c.toDataURL();});
  const photos=[0,1].map(i=>({id:`nav-${i}`,path:`/nav-${i}.png`,fileName:`nav-${i}.png`,width:i?800:1200,height:i?1200:800,megapixels:.96,thumbnailDataUrl:images[i],metadata:{}}));
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;design.layers=[{...design.layers[0],id:'nav-text',name:'导航文字',source:'custom',customValue:'Preview 123',region:'canvas',x:.5,y:.5}];
  localStorage.setItem(key,JSON.stringify({paths:photos.map(photo=>photo.path),activePath:photos[0].path,documentsByPath:Object.fromEntries(photos.map(photo=>[photo.path,design])),cropsByPath:{[photos[1].path]:{x:.1,y:.1,width:.8,height:.7,rotation:90}},exportSettings:{directory:'/tmp/nav',range:'current'}}));
  let fullscreen=false,exported;
  mockWindows('main');
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:photos.filter(photo=>args.paths.includes(photo.path)),failures:[]};
    if(command==='load_editor_photo')return images[args.path.includes('nav-1')?1:0];
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='plugin:window|is_fullscreen')return fullscreen;
    if(command==='plugin:window|set_fullscreen'){fullscreen=args.value;return;}
    if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
    if(command==='export_images'){exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/tmp/nav',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const button=label=>host.querySelector(`[aria-label="${label}"]`);
  const dialog=()=>host.querySelector('.result-preview-dialog');
  const keydown=(target,key,options={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));
  const keyup=()=>window.dispatchEvent(new KeyboardEvent('keyup',{key:' ',code:'Space',bubbles:true}));
  const filename=()=>dialog()?.querySelector('.result-preview-title span').textContent;
  const original=()=>button('切换原图对比').getAttribute('aria-pressed')==='true';
  try{
    const {default:App}=await import(`/src/App.tsx?preview-nav=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelectorAll('.photo-row').length===2&&host.querySelector('.design-canvas'),'Navigation editor missing');
    host.querySelector('#tab-watermark').click();await t.frame();button('选择图层 导航文字').click();await t.frame();
    const editor=await t.context(host),camera={x:editor.world.x(),y:editor.world.y(),scale:editor.world.scaleX()};
    const before=localStorage.getItem(key),undo=button('撤销').disabled;
    button('打开成品预览').click();await t.waitFor(dialog,'Navigation preview missing');
    let ctx=await t.context(dialog());
    t.assert(button('预览上一张').disabled,'First photo has a previous item');
    keydown(ctx.viewport,'PageDown');await t.waitFor(()=>filename()==='nav-1.png','PageDown did not navigate');ctx=await t.context(dialog());
    t.assert(button('预览下一张').disabled,'Last photo has a next item');
    keydown(ctx.viewport,'PageDown');await t.frame();t.assert(filename()==='nav-1.png','Navigation wrapped at the end');
    button('切换原图对比').click();await t.frame();t.assert(original(),'Original comparison did not open');
    t.assert(ctx.world.find('.watermark-layer').length===0,'Original displays watermarks');
    const background=ctx.stage.findOne('.background-world').getChildren()[0];t.near(background.width()/background.height(),2/3,'Original retained the edited rotation or crop',.001);
    keydown(ctx.viewport,'c');await t.frame();t.assert(!original()&&ctx.world.find('.watermark-layer').length===1,'C did not restore the result');
    ctx.viewport.focus();keydown(ctx.viewport,' ',{code:'Space'});await t.frame();t.assert(original(),'Hold-space did not show original');keyup();await t.frame();t.assert(!original(),'Space release did not restore result');
    keydown(ctx.viewport,' ',{code:'Space'});await t.frame();window.dispatchEvent(new Event('blur'));await t.frame();t.assert(!original(),'Window blur left comparison stuck');
    const input=dialog().querySelector('input');input.focus();keydown(input,'PageUp');keydown(input,'c');await t.frame();t.assert(filename()==='nav-1.png'&&!original(),'Typing field triggered preview shortcuts');
    button('预览上一张').click();await t.waitFor(()=>filename()==='nav-0.png','Previous button did not navigate');
    button('进入全屏预览').click();await t.waitFor(()=>fullscreen&&dialog().classList.contains('is-fullscreen'),'Fullscreen navigation missing');ctx=await t.context(dialog());
    keydown(ctx.viewport,'PageDown');await t.waitFor(()=>filename()==='nav-1.png','Fullscreen PageDown did not navigate');ctx=await t.context(dialog());
    t.assert(fullscreen&&getComputedStyle(dialog().querySelector('header')).display==='none','Navigation exposed fullscreen controls');
    keydown(ctx.viewport,' ',{code:'Space'});await t.frame();t.assert(original()&&fullscreen,'Fullscreen comparison exited fullscreen');keyup();await t.frame();
    keydown(ctx.viewport,'Escape');await t.waitFor(()=>!dialog()&&!fullscreen,'Preview did not restore the window');
    t.assert(localStorage.getItem(key)===before,'Navigation or comparison changed session edits or active photo');
    t.assert(button('撤销').disabled===undo,'Comparison changed edit history');
    t.assert(button('选择图层 导航文字').getAttribute('aria-pressed')==='true','Preview lost the edit selection');
    t.near(editor.world.x(),camera.x,'Editor camera x');t.near(editor.world.y(),camera.y,'Editor camera y');t.near(editor.world.scaleX(),camera.scale,'Editor camera scale',.001);
    [...host.querySelectorAll('button')].find(item=>item.textContent.includes('导出当前')).click();await t.waitFor(()=>host.querySelector('.export-dialog'),'Post-preview export missing');
    [...host.querySelectorAll('.export-dialog button')].find(item=>item.textContent.includes('开始导出')).click();await t.waitFor(()=>exported,'Post-preview export did not run');
    t.assert(exported.items[0].path===photos[0].path&&exported.items[0].document.layers.length===1,'Export used the comparison image instead of the edited active photo');
    return {continuousPreview:true,boundaries:true,originalWithoutCropOrFrame:true,holdAndToggleComparison:true,blurRecovery:true,inputGuards:true,imageOnlyFullscreen:true,editingStatePreserved:true,exportUnchanged:true};
  }finally{keyup();root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
